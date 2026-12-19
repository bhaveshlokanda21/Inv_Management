import { Router } from "express";
import {
  MovementType,
  PaymentStatus,
  Prisma,
  PurchaseStatus,
  RecordStatus,
  Role,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { authenticate, authorize } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { logAudit } from "../../services/audit.service";
import {
  computeWeightedAvgCost,
  lockOrCreateInventoryRow,
  lockProductRow,
  reconcileProductTotals,
} from "../../services/inventory.service";
import { asyncHandler } from "../../utils/asyncHandler";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors";
import { computeLineAmounts, roundMoney, toDecimal } from "../../utils/money";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination";

const router = Router();
router.use(authenticate);

const purchaseItemInputSchema = z.object({
  productId: z.string().trim().min(1),
  quantityOrdered: z.coerce.number().int().positive("Quantity must be at least 1"),
  unitPrice: z.coerce.number().min(0, "Unit price cannot be negative"),
  discount: z.coerce.number().min(0).default(0),
  taxPercent: z.coerce.number().min(0).max(100).default(0),
  defaultLocationId: z.string().trim().nullable().optional(),
});

const createPurchaseSchema = z.object({
  supplierId: z.string().trim().min(1, "Supplier is required"),
  purchaseDate: z.string().optional(),
  invoiceNumber: z.string().trim().max(80).nullable().optional(),
  status: z.enum(["DRAFT", "PENDING"]).default("PENDING"),
  paymentStatus: z.nativeEnum(PaymentStatus).default(PaymentStatus.UNPAID),
  discountAmount: z.coerce.number().min(0).default(0),
  taxPercent: z.coerce.number().min(0).max(100).default(0),
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z.array(purchaseItemInputSchema).min(1, "At least one product item is required"),
});

const receivePurchaseSchema = z.object({
  invoiceNumber: z.string().trim().max(80).nullable().optional(),
  paymentStatus: z.nativeEnum(PaymentStatus).optional(),
  notes: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        purchaseItemId: z.string().trim().min(1),
        quantityToReceive: z.coerce.number().int().positive(),
        locationId: z.string().trim().min(1, "Storage location is required"),
      })
    )
    .min(1, "Specify at least one item to receive"),
});

async function generatePurchaseNumber(tx: Prisma.TransactionClient): Promise<string> {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
  const prefix = `PO-${ym}-`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
  const latest = await tx.purchase.findFirst({
    where: { purchaseNumber: { startsWith: prefix } },
    orderBy: { purchaseNumber: "desc" },
    select: { purchaseNumber: true },
  });
  const lastSeq = latest ? Number(latest.purchaseNumber.slice(prefix.length)) || 0 : 0;
  return `${prefix}${String(lastSeq + 1).padStart(4, "0")}`;
}

function computePurchaseTotals(
  items: z.infer<typeof purchaseItemInputSchema>[],
  orderDiscount: number,
  orderTaxPercent: number
) {
  let subtotal = new Prisma.Decimal(0);
  let itemTaxTotal = new Prisma.Decimal(0);

  const computedItems = items.map((item) => {
    const calc = computeLineAmounts({
      quantity: item.quantityOrdered,
      unitPrice: item.unitPrice,
      discount: item.discount,
      taxPercent: item.taxPercent,
    });
    subtotal = subtotal.add(calc.taxable);
    itemTaxTotal = itemTaxTotal.add(calc.taxAmount);
    return {
      ...item,
      taxAmount: calc.taxAmount,
      lineTotal: calc.lineTotal,
    };
  });

  const discountDec = roundMoney(orderDiscount);
  const netSubtotal = Prisma.Decimal.max(new Prisma.Decimal(0), subtotal.sub(discountDec));
  // If line items carry tax, use sum of line taxes; otherwise apply order-level taxPercent
  const taxAmount = itemTaxTotal.gt(0)
    ? roundMoney(itemTaxTotal)
    : roundMoney(netSubtotal.mul(orderTaxPercent).div(100));
  const totalAmount = roundMoney(netSubtotal.add(taxAmount));

  return {
    subtotal: roundMoney(subtotal),
    discountAmount: discountDec,
    taxPercent: roundMoney(orderTaxPercent),
    taxAmount,
    totalAmount,
    computedItems,
  };
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const { page, limit, skip } = parsePagination(query, { limit: 20 });

    const search = typeof query.search === "string" ? query.search.trim() : "";
    const status = typeof query.status === "string" ? query.status.trim().toUpperCase() : "";
    const supplierId = typeof query.supplierId === "string" ? query.supplierId.trim() : "";
    const startDate = typeof query.startDate === "string" ? query.startDate.trim() : "";
    const endDate = typeof query.endDate === "string" ? query.endDate.trim() : "";

    const where: Prisma.PurchaseWhereInput = {
      ...(supplierId ? { supplierId } : {}),
      ...(status && Object.values(PurchaseStatus).includes(status as PurchaseStatus)
        ? { status: status as PurchaseStatus }
        : {}),
      ...(search
        ? {
            OR: [
              { purchaseNumber: { contains: search, mode: "insensitive" } },
              { invoiceNumber: { contains: search, mode: "insensitive" } },
              { supplier: { name: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
      ...(startDate || endDate
        ? {
            purchaseDate: {
              ...(startDate ? { gte: new Date(startDate) } : {}),
              ...(endDate ? { lte: new Date(`${endDate}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.purchase.findMany({
        where,
        skip,
        take: limit,
        orderBy: { purchaseDate: "desc" },
        include: {
          supplier: { select: { id: true, name: true, phone: true } },
          createdBy: { select: { id: true, name: true } },
          _count: { select: { items: true } },
        },
      }),
      prisma.purchase.count({ where }),
    ]);

    return res.json({
      success: true,
      data: items,
      meta: buildPaginationMeta(total, page, limit),
    });
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const purchase = await prisma.purchase.findUnique({
      where: { id: req.params.id },
      include: {
        supplier: true,
        createdBy: { select: { id: true, name: true, email: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true, brand: true, unit: true } },
            defaultLocation: { select: { id: true, code: true, path: true } },
          },
        },
        stockMovements: {
          orderBy: { createdAt: "desc" },
          include: {
            product: { select: { id: true, sku: true, name: true } },
            destinationLocation: { select: { id: true, code: true, path: true } },
            performedBy: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!purchase) throw new NotFoundError("Purchase not found");
    return res.json({ success: true, data: purchase });
  })
);

router.post(
  "/",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(createPurchaseSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createPurchaseSchema>;

    const supplier = await prisma.supplier.findUnique({ where: { id: body.supplierId } });
    if (!supplier || supplier.status === RecordStatus.ARCHIVED) {
      throw new BadRequestError("Valid active supplier is required");
    }

    const totals = computePurchaseTotals(body.items, body.discountAmount, body.taxPercent);

    const created = await prisma.$transaction(async (tx) => {
      const purchaseNumber = await generatePurchaseNumber(tx);
      return tx.purchase.create({
        data: {
          purchaseNumber,
          supplierId: body.supplierId,
          purchaseDate: body.purchaseDate ? new Date(body.purchaseDate) : new Date(),
          invoiceNumber: body.invoiceNumber || null,
          status: body.status as PurchaseStatus,
          paymentStatus: body.paymentStatus,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxPercent: totals.taxPercent,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          notes: body.notes || null,
          createdById: req.user!.id,
          items: {
            create: totals.computedItems.map((i) => ({
              productId: i.productId,
              quantityOrdered: i.quantityOrdered,
              quantityReceived: 0,
              unitPrice: roundMoney(i.unitPrice),
              discount: roundMoney(i.discount),
              taxPercent: roundMoney(i.taxPercent),
              taxAmount: i.taxAmount,
              lineTotal: i.lineTotal,
              defaultLocationId: i.defaultLocationId || null,
            })),
          },
        },
        include: {
          supplier: { select: { id: true, name: true } },
          items: { include: { product: { select: { id: true, sku: true, name: true } } } },
        },
      });
    });

    await logAudit({
      userId: req.user!.id,
      action: "PURCHASE_CREATED",
      entityType: "Purchase",
      entityId: created.id,
      details: { purchaseNumber: created.purchaseNumber, status: created.status },
      ipAddress: req.ip,
    });

    return res.status(201).json({ success: true, data: created });
  })
);

router.put(
  "/:id",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(createPurchaseSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const body = req.body as z.infer<typeof createPurchaseSchema>;

    const existing = await prisma.purchase.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError("Purchase not found");

    if (existing.status !== PurchaseStatus.DRAFT && existing.status !== PurchaseStatus.PENDING) {
      throw new ConflictError("Only DRAFT or PENDING purchases can be edited");
    }

    const totals = computePurchaseTotals(body.items, body.discountAmount, body.taxPercent);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.purchaseItem.deleteMany({ where: { purchaseId: id } });
      return tx.purchase.update({
        where: { id },
        data: {
          supplierId: body.supplierId,
          purchaseDate: body.purchaseDate ? new Date(body.purchaseDate) : existing.purchaseDate,
          invoiceNumber: body.invoiceNumber || null,
          status: body.status as PurchaseStatus,
          paymentStatus: body.paymentStatus,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxPercent: totals.taxPercent,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          notes: body.notes || null,
          items: {
            create: totals.computedItems.map((i) => ({
              productId: i.productId,
              quantityOrdered: i.quantityOrdered,
              quantityReceived: 0,
              unitPrice: roundMoney(i.unitPrice),
              discount: roundMoney(i.discount),
              taxPercent: roundMoney(i.taxPercent),
              taxAmount: i.taxAmount,
              lineTotal: i.lineTotal,
              defaultLocationId: i.defaultLocationId || null,
            })),
          },
        },
        include: {
          supplier: { select: { id: true, name: true } },
          items: true,
        },
      });
    });

    return res.json({ success: true, data: updated });
  })
);

router.post(
  "/:id/receive",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(receivePurchaseSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const body = req.body as z.infer<typeof receivePurchaseSchema>;

    const result = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; status: PurchaseStatus; purchaseNumber: string }>>`
        SELECT id, status, "purchaseNumber"
        FROM "Purchase"
        WHERE id = ${id}
        FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundError("Purchase not found");

      const purchase = await tx.purchase.findUniqueOrThrow({
        where: { id },
        include: { items: true },
      });

      if (
        purchase.status === PurchaseStatus.RECEIVED ||
        purchase.status === PurchaseStatus.CANCELLED
      ) {
        throw new ConflictError(`Cannot receive stock for a ${purchase.status} purchase`);
      }

      const itemById = new Map(purchase.items.map((item) => [item.id, item]));

      for (const rec of body.items) {
        const line = itemById.get(rec.purchaseItemId);
        if (!line) {
          throw new BadRequestError(`Purchase item ${rec.purchaseItemId} does not belong to this purchase`);
        }

        const remaining = line.quantityOrdered - line.quantityReceived;
        if (rec.quantityToReceive > remaining) {
          throw new BadRequestError(
            `Cannot receive ${rec.quantityToReceive} units; only ${remaining} remaining for item ${line.id}`
          );
        }

        const location = await tx.location.findUnique({ where: { id: rec.locationId } });
        if (!location || location.status === RecordStatus.ARCHIVED) {
          throw new BadRequestError(`Invalid or archived destination location: ${rec.locationId}`);
        }

        const product = await lockProductRow(tx, line.productId);
        const inv = await lockOrCreateInventoryRow(tx, line.productId, rec.locationId);

        // Compute effective net unit cost (unitPrice - per-unit discount)
        const perUnitDiscount = toDecimal(line.discount).div(line.quantityOrdered);
        const effectiveUnitCost = Prisma.Decimal.max(
          new Prisma.Decimal(0),
          toDecimal(line.unitPrice).sub(perUnitDiscount)
        );
        const nextWeightedAvg = computeWeightedAvgCost(
          product.totalQuantity,
          product.weightedAvgCost,
          rec.quantityToReceive,
          effectiveUnitCost
        );

        await tx.inventory.update({
          where: { id: inv.id },
          data: { quantity: inv.quantity + rec.quantityToReceive },
        });

        await tx.purchaseItem.update({
          where: { id: line.id },
          data: {
            quantityReceived: line.quantityReceived + rec.quantityToReceive,
            defaultLocationId: line.defaultLocationId ?? rec.locationId,
          },
        });

        await tx.product.update({
          where: { id: line.productId },
          data: {
            purchasePrice: line.unitPrice,
            weightedAvgCost: nextWeightedAvg,
          },
        });

        await reconcileProductTotals(tx, line.productId);

        await tx.stockMovement.create({
          data: {
            productId: line.productId,
            movementType: MovementType.PURCHASE_IN,
            quantity: rec.quantityToReceive,
            quantityDelta: rec.quantityToReceive,
            unitCost: effectiveUnitCost,
            destinationLocationId: rec.locationId,
            referenceType: "PURCHASE",
            referenceId: purchase.id,
            referenceNumber: purchase.purchaseNumber,
            purchaseId: purchase.id,
            notes: body.notes || `Received against ${purchase.purchaseNumber}`,
            performedById: req.user!.id,
          },
        });

        line.quantityReceived += rec.quantityToReceive;
      }

      const allFullyReceived = purchase.items.every(
        (item) => item.quantityReceived >= item.quantityOrdered
      );
      const nextStatus = allFullyReceived ? PurchaseStatus.RECEIVED : PurchaseStatus.PARTIAL;

      return tx.purchase.update({
        where: { id },
        data: {
          status: nextStatus,
          receivedAt: allFullyReceived ? new Date() : purchase.receivedAt,
          invoiceNumber: body.invoiceNumber !== undefined ? body.invoiceNumber : purchase.invoiceNumber,
          paymentStatus: body.paymentStatus ?? purchase.paymentStatus,
        },
        include: {
          supplier: { select: { id: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, totalQuantity: true } },
            },
          },
        },
      });
    });

    await logAudit({
      userId: req.user!.id,
      action: "PURCHASE_RECEIVED",
      entityType: "Purchase",
      entityId: result.id,
      details: { purchaseNumber: result.purchaseNumber, status: result.status },
      ipAddress: req.ip,
    });

    return res.json({ success: true, data: result });
  })
);

router.patch(
  "/:id/payment",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(z.object({ paymentStatus: z.nativeEnum(PaymentStatus) })),
  asyncHandler(async (req, res) => {
    const updated = await prisma.purchase.update({
      where: { id: req.params.id },
      data: { paymentStatus: req.body.paymentStatus },
    });
    return res.json({ success: true, data: updated });
  })
);

router.patch(
  "/:id/cancel",
  authorize(Role.ADMIN, Role.MANAGER),
  asyncHandler(async (req, res) => {
    const existing = await prisma.purchase.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new NotFoundError("Purchase not found");
    if (existing.status !== PurchaseStatus.DRAFT && existing.status !== PurchaseStatus.PENDING) {
      throw new ConflictError("Only DRAFT or PENDING purchases can be cancelled");
    }
    const updated = await prisma.purchase.update({
      where: { id: req.params.id },
      data: { status: PurchaseStatus.CANCELLED },
    });
    return res.json({ success: true, data: updated });
  })
);

export default router;
