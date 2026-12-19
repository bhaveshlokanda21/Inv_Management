import { Router } from "express";
import { AdjustmentReason, MovementType, Prisma, RecordStatus, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { authenticate, authorize } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { logAudit } from "../../services/audit.service";
import { adjustStock, transferStock } from "../../services/inventory.service";
import { asyncHandler } from "../../utils/asyncHandler";
import { NotFoundError } from "../../utils/errors";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination";

const router = Router();
router.use(authenticate);

const adjustmentSchema = z.object({
  productId: z.string().trim().min(1),
  locationId: z.string().trim().min(1),
  quantityDelta: z.coerce.number().int().refine((v) => v !== 0, "Quantity delta cannot be zero"),
  reason: z.nativeEnum(AdjustmentReason),
  notes: z.string().trim().max(500).optional(),
});

const transferSchema = z.object({
  productId: z.string().trim().min(1),
  sourceLocationId: z.string().trim().min(1),
  destinationLocationId: z.string().trim().min(1),
  quantity: z.coerce.number().int().positive("Transfer quantity must be greater than zero"),
  notes: z.string().trim().max(500).optional(),
});

function getStockStatus(totalQty: number, threshold: number) {
  if (totalQty <= 0) return "OUT_OF_STOCK";
  if (totalQty <= threshold) return "LOW_STOCK";
  return "IN_STOCK";
}

router.get(
  "/movements",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const { page, limit, skip } = parsePagination(query, { limit: 25 });

    const productId = typeof query.productId === "string" ? query.productId.trim() : "";
    const sku = typeof query.sku === "string" ? query.sku.trim() : "";
    const movementType = typeof query.movementType === "string" ? query.movementType.trim() : "";
    const userId = typeof query.userId === "string" ? query.userId.trim() : "";
    const locationId = typeof query.locationId === "string" ? query.locationId.trim() : "";
    const startDate = typeof query.startDate === "string" ? query.startDate.trim() : "";
    const endDate = typeof query.endDate === "string" ? query.endDate.trim() : "";

    const where: Prisma.StockMovementWhereInput = {
      ...(productId ? { productId } : {}),
      ...(sku ? { product: { sku: { contains: sku, mode: "insensitive" } } } : {}),
      ...(movementType && Object.values(MovementType).includes(movementType as MovementType)
        ? { movementType: movementType as MovementType }
        : {}),
      ...(userId ? { performedById: userId } : {}),
      ...(locationId
        ? {
            OR: [
              { sourceLocationId: locationId },
              { destinationLocationId: locationId },
            ],
          }
        : {}),
      ...(startDate || endDate
        ? {
            createdAt: {
              ...(startDate ? { gte: new Date(startDate) } : {}),
              ...(endDate ? { lte: new Date(`${endDate}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.stockMovement.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          product: { select: { id: true, sku: true, name: true, unit: true } },
          sourceLocation: { select: { id: true, code: true, path: true } },
          destinationLocation: { select: { id: true, code: true, path: true } },
          performedBy: { select: { id: true, name: true, role: true } },
        },
      }),
      prisma.stockMovement.count({ where }),
    ]);

    return res.json({
      success: true,
      data: items,
      meta: buildPaginationMeta(total, page, limit),
    });
  })
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const { page, limit, skip } = parsePagination(query, { limit: 20 });

    const search = typeof query.search === "string" ? query.search.trim() : "";
    const categoryId = typeof query.categoryId === "string" ? query.categoryId.trim() : "";
    const locationId = typeof query.locationId === "string" ? query.locationId.trim() : "";
    const stockStatus = typeof query.stockStatus === "string" ? query.stockStatus.trim().toUpperCase() : "";

    const where: Prisma.ProductWhereInput = {
      status: RecordStatus.ACTIVE,
      ...(categoryId ? { categoryId } : {}),
      ...(locationId
        ? {
            inventories: {
              some: {
                locationId,
                quantity: { gt: 0 },
              },
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { sku: { contains: search, mode: "insensitive" } },
              { partNumber: { contains: search, mode: "insensitive" } },
              { barcode: { contains: search, mode: "insensitive" } },
              { brand: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const allProducts = await prisma.product.findMany({
      where,
      include: {
        category: { select: { id: true, name: true } },
        inventories: {
          where: { quantity: { not: 0 } },
          include: {
            location: { select: { id: true, name: true, code: true, path: true, type: true } },
          },
          orderBy: { quantity: "desc" },
        },
      },
      orderBy: { name: "asc" },
    });

    const mapped = allProducts
      .map((p) => {
        const availableQuantity = p.totalQuantity - p.reservedQuantity;
        const computedStatus = getStockStatus(p.totalQuantity, p.minStockThreshold);
        return {
          ...p,
          availableQuantity,
          stockStatus: computedStatus,
        };
      })
      .filter((p) => !stockStatus || p.stockStatus === stockStatus);

    const paged = mapped.slice(skip, skip + limit);
    return res.json({
      success: true,
      data: paged,
      meta: buildPaginationMeta(mapped.length, page, limit),
    });
  })
);

router.get(
  "/:productId",
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findUnique({
      where: { id: req.params.productId },
      include: {
        category: { select: { id: true, name: true } },
        inventories: {
          include: {
            location: { select: { id: true, name: true, code: true, path: true, type: true } },
          },
          orderBy: { quantity: "desc" },
        },
        stockMovements: {
          take: 50,
          orderBy: { createdAt: "desc" },
          include: {
            sourceLocation: { select: { id: true, code: true, path: true } },
            destinationLocation: { select: { id: true, code: true, path: true } },
            performedBy: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundError("Product not found");
    }

    return res.json({
      success: true,
      data: {
        ...product,
        availableQuantity: product.totalQuantity - product.reservedQuantity,
        stockStatus: getStockStatus(product.totalQuantity, product.minStockThreshold),
      },
    });
  })
);

router.post(
  "/adjustments",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(adjustmentSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof adjustmentSchema>;
    const result = await adjustStock({
      ...body,
      performedById: req.user!.id,
    });

    await logAudit({
      userId: req.user!.id,
      action: "INVENTORY_ADJUSTED",
      entityType: "Inventory",
      entityId: result.movement.id,
      details: {
        productId: body.productId,
        locationId: body.locationId,
        quantityDelta: body.quantityDelta,
        reason: body.reason,
      },
      ipAddress: req.ip,
    });

    return res.status(201).json({ success: true, data: result });
  })
);

router.post(
  "/transfers",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(transferSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof transferSchema>;
    const result = await transferStock({
      ...body,
      performedById: req.user!.id,
    });

    await logAudit({
      userId: req.user!.id,
      action: "INVENTORY_TRANSFERRED",
      entityType: "StockMovement",
      entityId: result.movement.id,
      details: {
        productId: body.productId,
        sourceLocationId: body.sourceLocationId,
        destinationLocationId: body.destinationLocationId,
        quantity: body.quantity,
      },
      ipAddress: req.ip,
    });

    return res.status(201).json({ success: true, data: result });
  })
);

export default router;
