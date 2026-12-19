import { Router } from "express";
import {
  MovementType,
  PaymentStatus,
  Prisma,
  RecordStatus,
  SaleStatus,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { authenticate } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { logAudit } from "../../services/audit.service";
import {
  getAppPolicy,
  lockOrCreateInventoryRow,
  lockProductRow,
  reconcileProductTotals,
} from "../../services/inventory.service";
import { asyncHandler } from "../../utils/asyncHandler";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors";
import { computeLineAmounts, roundMoney } from "../../utils/money";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination";

const router = Router();
router.use(authenticate);

const saleItemInputSchema = z.object({
  productId: z.string().trim().min(1),
  locationId: z.string().trim().min(1, "Storage location must be selected"),
  quantity: z.coerce.number().int().positive("Quantity must be at least 1"),
  unitPrice: z.coerce.number().min(0).optional(),
  discount: z.coerce.number().min(0).default(0),
  taxPercent: z.coerce.number().min(0).max(100).default(0),
});

const createSaleSchema = z.object({
  customerName: z.string().trim().max(120).nullable().optional(),
  customerPhone: z.string().trim().max(40).nullable().optional(),
  saleDate: z.string().optional(),
  paymentStatus: z.nativeEnum(PaymentStatus).default(PaymentStatus.PAID),
  discountAmount: z.coerce.number().min(0).default(0),
  taxPercent: z.coerce.number().min(0).max(100).default(0),
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z.array(saleItemInputSchema).min(1, "At least one product item is required"),
});

async function generateSalesNumber(tx: Prisma.TransactionClient): Promise<string> {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
  const prefix = `SAL-${ym}-`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
  const latest = await tx.sale.findFirst({
    where: { salesNumber: { startsWith: prefix } },
    orderBy: { salesNumber: "desc" },
    select: { salesNumber: true },
  });
  const lastSeq = latest ? Number(latest.salesNumber.slice(prefix.length)) || 0 : 0;
  return `${prefix}${String(lastSeq + 1).padStart(4, "0")}`;
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const { page, limit, skip } = parsePagination(query, { limit: 20 });

    const search = typeof query.search === "string" ? query.search.trim() : "";
    const paymentStatus = typeof query.paymentStatus === "string" ? query.paymentStatus.trim().toUpperCase() : "";
    const startDate = typeof query.startDate === "string" ? query.startDate.trim() : "";
    const endDate = typeof query.endDate === "string" ? query.endDate.trim() : "";

    const where: Prisma.SaleWhereInput = {
      ...(paymentStatus && Object.values(PaymentStatus).includes(paymentStatus as PaymentStatus)
        ? { paymentStatus: paymentStatus as PaymentStatus }
        : {}),
      ...(search
        ? {
            OR: [
              { salesNumber: { contains: search, mode: "insensitive" } },
              { customerName: { contains: search, mode: "insensitive" } },
              { customerPhone: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(startDate || endDate
        ? {
            saleDate: {
              ...(startDate ? { gte: new Date(startDate) } : {}),
              ...(endDate ? { lte: new Date(`${endDate}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.sale.findMany({
        where,
        skip,
        take: limit,
        orderBy: { saleDate: "desc" },
        include: {
          createdBy: { select: { id: true, name: true } },
          _count: { select: { items: true } },
        },
      }),
      prisma.sale.count({ where }),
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
    const sale = await prisma.sale.findUnique({
      where: { id: req.params.id },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true, brand: true, unit: true } },
            location: { select: { id: true, code: true, path: true } },
          },
        },
        stockMovements: {
          orderBy: { createdAt: "desc" },
          include: {
            sourceLocation: { select: { id: true, code: true, path: true } },
            performedBy: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!sale) throw new NotFoundError("Sale not found");
    return res.json({ success: true, data: sale });
  })
);

router.post(
  "/",
  validateBody(createSaleSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createSaleSchema>;

    const created = await prisma.$transaction(async (tx) => {
      const policy = await getAppPolicy(tx);
      const salesNumber = await generateSalesNumber(tx);

      // Sort line items deterministically by (productId, locationId) when locking to avoid deadlocks
      const sortedKeys = [...body.items]
        .map((item, idx) => ({ ...item, originalIndex: idx }))
        .sort((a, b) =>
          `${a.productId}:${a.locationId}`.localeCompare(`${b.productId}:${b.locationId}`)
        );

      const preparedItems: Array<{
        productId: string;
        locationId: string;
        quantity: number;
        unitPrice: Prisma.Decimal;
        costPriceAtSale: Prisma.Decimal;
        discount: Prisma.Decimal;
        taxPercent: Prisma.Decimal;
        taxAmount: Prisma.Decimal;
        lineTotal: Prisma.Decimal;
        taxable: Prisma.Decimal;
      }> = [];

      const touchedProductIds = new Set<string>();

      for (const item of sortedKeys) {
        const lockedProduct = await lockProductRow(tx, item.productId);
        if (lockedProduct.status === RecordStatus.ARCHIVED) {
          throw new BadRequestError(`Product ${lockedProduct.sku} is archived and cannot be sold`);
        }

        const productRecord = await tx.product.findUniqueOrThrow({
          where: { id: item.productId },
          select: { sellingPrice: true, weightedAvgCost: true },
        });

        const location = await tx.location.findUnique({ where: { id: item.locationId } });
        if (!location || location.status === RecordStatus.ARCHIVED) {
          throw new BadRequestError("Selected storage location is invalid or archived");
        }

        const inv = await lockOrCreateInventoryRow(tx, item.productId, item.locationId);
        const available = inv.quantity - inv.reservedQuantity;

        if (available < item.quantity && !policy.allowNegativeStock) {
          throw new ConflictError(
            `Insufficient stock for ${lockedProduct.sku} (${lockedProduct.name}) at ${location.code}. Available: ${available}, Requested: ${item.quantity}`
          );
        }

        await tx.inventory.update({
          where: { id: inv.id },
          data: { quantity: inv.quantity - item.quantity },
        });

        touchedProductIds.add(item.productId);

        const effectiveUnitPrice =
          item.unitPrice !== undefined ? roundMoney(item.unitPrice) : productRecord.sellingPrice;

        const calc = computeLineAmounts({
          quantity: item.quantity,
          unitPrice: effectiveUnitPrice,
          discount: item.discount,
          taxPercent: item.taxPercent,
        });

        preparedItems.push({
          productId: item.productId,
          locationId: item.locationId,
          quantity: item.quantity,
          unitPrice: effectiveUnitPrice,
          costPriceAtSale: productRecord.weightedAvgCost,
          discount: calc.discount,
          taxPercent: roundMoney(item.taxPercent),
          taxAmount: calc.taxAmount,
          lineTotal: calc.lineTotal,
          taxable: calc.taxable,
        });
      }

      for (const productId of touchedProductIds) {
        await reconcileProductTotals(tx, productId);
      }

      const subtotal = preparedItems.reduce(
        (sum, i) => sum.add(i.taxable),
        new Prisma.Decimal(0)
      );
      const itemTaxTotal = preparedItems.reduce(
        (sum, i) => sum.add(i.taxAmount),
        new Prisma.Decimal(0)
      );
      const discountDec = roundMoney(body.discountAmount);
      const netSubtotal = Prisma.Decimal.max(new Prisma.Decimal(0), subtotal.sub(discountDec));
      const taxAmount = itemTaxTotal.gt(0)
        ? roundMoney(itemTaxTotal)
        : roundMoney(netSubtotal.mul(body.taxPercent).div(100));
      const totalAmount = roundMoney(netSubtotal.add(taxAmount));

      const sale = await tx.sale.create({
        data: {
          salesNumber,
          customerName: body.customerName || null,
          customerPhone: body.customerPhone || null,
          saleDate: body.saleDate ? new Date(body.saleDate) : new Date(),
          status: SaleStatus.COMPLETED,
          paymentStatus: body.paymentStatus,
          subtotal: roundMoney(subtotal),
          discountAmount: discountDec,
          taxPercent: roundMoney(body.taxPercent),
          taxAmount,
          totalAmount,
          notes: body.notes || null,
          createdById: req.user!.id,
          items: {
            create: preparedItems.map((i) => ({
              productId: i.productId,
              locationId: i.locationId,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              costPriceAtSale: i.costPriceAtSale,
              discount: i.discount,
              taxPercent: i.taxPercent,
              taxAmount: i.taxAmount,
              lineTotal: i.lineTotal,
            })),
          },
        },
        include: {
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, totalQuantity: true } },
              location: { select: { id: true, code: true, path: true } },
            },
          },
        },
      });

      for (const item of preparedItems) {
        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            movementType: MovementType.SALE_OUT,
            quantity: item.quantity,
            quantityDelta: -item.quantity,
            unitCost: item.costPriceAtSale,
            sourceLocationId: item.locationId,
            referenceType: "SALE",
            referenceId: sale.id,
            referenceNumber: sale.salesNumber,
            saleId: sale.id,
            notes: `Sale ${sale.salesNumber}`,
            performedById: req.user!.id,
          },
        });
      }

      return sale;
    });

    await logAudit({
      userId: req.user!.id,
      action: "SALE_COMPLETED",
      entityType: "Sale",
      entityId: created.id,
      details: { salesNumber: created.salesNumber, totalAmount: created.totalAmount.toString() },
      ipAddress: req.ip,
    });

    return res.status(201).json({ success: true, data: created });
  })
);

export default router;
