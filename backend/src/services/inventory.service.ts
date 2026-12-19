import crypto from "crypto";
import {
  AdjustmentReason,
  MovementType,
  Prisma,
  RecordStatus,
} from "@prisma/client";
import { prisma } from "../db/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/errors";
import { roundCost, toDecimal } from "../utils/money";

export async function getAppPolicy(tx: Prisma.TransactionClient) {
  return tx.appSetting.upsert({
    where: { id: "default" },
    update: {},
    create: { id: "default" },
  });
}

export async function lockProductRow(tx: Prisma.TransactionClient, productId: string) {
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      sku: string;
      name: string;
      status: RecordStatus;
      totalQuantity: number;
      reservedQuantity: number;
      weightedAvgCost: Prisma.Decimal;
    }>
  >`
    SELECT id, sku, name, status, "totalQuantity", "reservedQuantity", "weightedAvgCost"
    FROM "Product"
    WHERE id = ${productId}
    FOR UPDATE
  `;
  if (rows.length === 0) {
    throw new NotFoundError("Product not found");
  }
  return rows[0];
}

export async function lockOrCreateInventoryRow(
  tx: Prisma.TransactionClient,
  productId: string,
  locationId: string
) {
  const generatedId = `inv_${crypto.randomBytes(10).toString("hex")}`;
  await tx.$executeRaw`
    INSERT INTO "Inventory" (id, "productId", "locationId", quantity, "reservedQuantity", "updatedAt")
    VALUES (${generatedId}, ${productId}, ${locationId}, 0, 0, NOW())
    ON CONFLICT ("productId", "locationId") DO NOTHING
  `;

  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      productId: string;
      locationId: string;
      quantity: number;
      reservedQuantity: number;
    }>
  >`
    SELECT id, "productId", "locationId", quantity, "reservedQuantity"
    FROM "Inventory"
    WHERE "productId" = ${productId} AND "locationId" = ${locationId}
    FOR UPDATE
  `;

  return rows[0];
}

export async function reconcileProductTotals(tx: Prisma.TransactionClient, productId: string) {
  const agg = await tx.inventory.aggregate({
    where: { productId },
    _sum: { quantity: true, reservedQuantity: true },
  });

  const totalQuantity = agg._sum.quantity ?? 0;
  const reservedQuantity = agg._sum.reservedQuantity ?? 0;

  return tx.product.update({
    where: { id: productId },
    data: { totalQuantity, reservedQuantity },
  });
}

export function computeWeightedAvgCost(
  currentQty: number,
  currentAvgCost: Prisma.Decimal,
  incomingQty: number,
  incomingUnitCost: Prisma.Decimal
): Prisma.Decimal {
  const safeCurrentQty = Math.max(0, currentQty);
  const nextTotal = safeCurrentQty + incomingQty;
  if (nextTotal <= 0) {
    return roundCost(incomingUnitCost);
  }
  const existingValue = toDecimal(currentAvgCost).mul(safeCurrentQty);
  const incomingValue = toDecimal(incomingUnitCost).mul(incomingQty);
  return roundCost(existingValue.add(incomingValue).div(nextTotal));
}

export async function adjustStock(params: {
  productId: string;
  locationId: string;
  quantityDelta: number;
  reason: AdjustmentReason;
  notes?: string;
  performedById: string;
}) {
  if (params.quantityDelta === 0) {
    throw new BadRequestError("Adjustment quantity delta cannot be zero");
  }

  return prisma.$transaction(async (tx) => {
    const policy = await getAppPolicy(tx);
    const product = await lockProductRow(tx, params.productId);
    if (product.status === RecordStatus.ARCHIVED) {
      throw new BadRequestError("Cannot adjust inventory for an archived product");
    }

    const location = await tx.location.findUnique({ where: { id: params.locationId } });
    if (!location || location.status === RecordStatus.ARCHIVED) {
      throw new BadRequestError("Valid active storage location is required");
    }

    const inv = await lockOrCreateInventoryRow(tx, params.productId, params.locationId);
    const nextQty = inv.quantity + params.quantityDelta;

    if (nextQty < inv.reservedQuantity && !policy.allowNegativeStock) {
      throw new ConflictError(
        `Insufficient available stock at ${location.code}. Current: ${inv.quantity}, Reserved: ${inv.reservedQuantity}, Requested delta: ${params.quantityDelta}`
      );
    }
    if (nextQty < 0 && !policy.allowNegativeStock) {
      throw new ConflictError(
        `Stock cannot become negative at ${location.code} (current: ${inv.quantity})`
      );
    }

    await tx.inventory.update({
      where: { id: inv.id },
      data: { quantity: nextQty },
    });

    const updatedProduct = await reconcileProductTotals(tx, params.productId);

    const movement = await tx.stockMovement.create({
      data: {
        productId: params.productId,
        movementType: MovementType.ADJUSTMENT,
        quantity: Math.abs(params.quantityDelta),
        quantityDelta: params.quantityDelta,
        unitCost: product.weightedAvgCost,
        sourceLocationId: params.quantityDelta < 0 ? params.locationId : null,
        destinationLocationId: params.quantityDelta > 0 ? params.locationId : null,
        referenceType: "ADJUSTMENT",
        referenceNumber: `ADJ-${Date.now()}`,
        adjustmentReason: params.reason,
        notes: params.notes || null,
        performedById: params.performedById,
      },
      include: {
        product: { select: { id: true, sku: true, name: true } },
        sourceLocation: { select: { id: true, code: true, path: true } },
        destinationLocation: { select: { id: true, code: true, path: true } },
        performedBy: { select: { id: true, name: true } },
      },
    });

    return { movement, product: updatedProduct };
  });
}

export async function transferStock(params: {
  productId: string;
  sourceLocationId: string;
  destinationLocationId: string;
  quantity: number;
  notes?: string;
  performedById: string;
}) {
  if (params.sourceLocationId === params.destinationLocationId) {
    throw new BadRequestError("Source and destination locations must be different");
  }
  if (params.quantity <= 0) {
    throw new BadRequestError("Transfer quantity must be greater than zero");
  }

  return prisma.$transaction(async (tx) => {
    const product = await lockProductRow(tx, params.productId);
    if (product.status === RecordStatus.ARCHIVED) {
      throw new BadRequestError("Cannot transfer stock for an archived product");
    }

    const [sourceLoc, destLoc] = await Promise.all([
      tx.location.findUnique({ where: { id: params.sourceLocationId } }),
      tx.location.findUnique({ where: { id: params.destinationLocationId } }),
    ]);

    if (!sourceLoc || sourceLoc.status === RecordStatus.ARCHIVED) {
      throw new BadRequestError("Source location is invalid or archived");
    }
    if (!destLoc || destLoc.status === RecordStatus.ARCHIVED) {
      throw new BadRequestError("Destination location is invalid or archived");
    }

    // Lock in deterministic locationId order to prevent deadlocks
    const orderedIds = [params.sourceLocationId, params.destinationLocationId].sort();
    const firstLock = await lockOrCreateInventoryRow(tx, params.productId, orderedIds[0]);
    const secondLock = await lockOrCreateInventoryRow(tx, params.productId, orderedIds[1]);

    const sourceInv = firstLock.locationId === params.sourceLocationId ? firstLock : secondLock;
    const destInv = firstLock.locationId === params.destinationLocationId ? firstLock : secondLock;

    const availableAtSource = sourceInv.quantity - sourceInv.reservedQuantity;
    if (availableAtSource < params.quantity) {
      throw new ConflictError(
        `Insufficient available stock at ${sourceLoc.code}. Available: ${availableAtSource}, Requested: ${params.quantity}`
      );
    }

    await tx.inventory.update({
      where: { id: sourceInv.id },
      data: { quantity: sourceInv.quantity - params.quantity },
    });

    await tx.inventory.update({
      where: { id: destInv.id },
      data: { quantity: destInv.quantity + params.quantity },
    });

    const updatedProduct = await reconcileProductTotals(tx, params.productId);

    const movement = await tx.stockMovement.create({
      data: {
        productId: params.productId,
        movementType: MovementType.TRANSFER,
        quantity: params.quantity,
        quantityDelta: 0,
        unitCost: product.weightedAvgCost,
        sourceLocationId: params.sourceLocationId,
        destinationLocationId: params.destinationLocationId,
        referenceType: "TRANSFER",
        referenceNumber: `TRF-${Date.now()}`,
        notes: params.notes || null,
        performedById: params.performedById,
      },
      include: {
        product: { select: { id: true, sku: true, name: true } },
        sourceLocation: { select: { id: true, code: true, path: true } },
        destinationLocation: { select: { id: true, code: true, path: true } },
        performedBy: { select: { id: true, name: true } },
      },
    });

    return { movement, product: updatedProduct };
  });
}
