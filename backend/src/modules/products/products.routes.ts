import { Router } from "express";
import {
  AdjustmentReason,
  MovementType,
  Prisma,
  RecordStatus,
  Role,
} from "@prisma/client";
import { parse as parseCsv } from "csv-parse/sync";
import { stringify as stringifyCsv } from "csv-stringify/sync";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { authenticate, authorize } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { logAudit } from "../../services/audit.service";
import { asyncHandler } from "../../utils/asyncHandler";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors";
import { roundCost, roundMoney } from "../../utils/money";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination";

const router = Router();
router.use(authenticate);

function emptyToNull(val?: string | null): string | null {
  if (val === undefined || val === null) return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const productBodySchema = z.object({
  sku: z.string().trim().min(1, "SKU is required").max(64),
  name: z.string().trim().min(2, "Product name is required").max(160),
  description: z.string().trim().max(1000).nullable().optional(),
  categoryId: z.string().trim().min(1, "Category is required"),
  brand: z.string().trim().min(1, "Brand is required").max(80),
  vehicleMake: z.string().trim().max(80).nullable().optional(),
  vehicleModel: z.string().trim().max(120).nullable().optional(),
  vehicleYear: z.string().trim().max(60).nullable().optional(),
  partNumber: z.string().trim().max(80).nullable().optional(),
  barcode: z.string().trim().max(80).nullable().optional(),
  purchasePrice: z.coerce.number().min(0, "Purchase price cannot be negative"),
  sellingPrice: z.coerce.number().min(0, "Selling price cannot be negative"),
  minStockThreshold: z.coerce.number().int().min(0).default(5),
  unit: z.string().trim().min(1).max(20).default("PCS"),
  imageUrl: z.string().trim().max(500).nullable().optional(),
  initialStock: z
    .object({
      locationId: z.string().trim().min(1),
      quantity: z.coerce.number().int().positive(),
    })
    .optional(),
});

const updateProductSchema = productBodySchema.omit({ initialStock: true }).partial();

function buildProductWhere(query: Record<string, unknown>): Prisma.ProductWhereInput {
  const search = typeof query.search === "string" ? query.search.trim() : "";
  const categoryId = typeof query.categoryId === "string" ? query.categoryId.trim() : "";
  const brand = typeof query.brand === "string" ? query.brand.trim() : "";
  const statusParam = typeof query.status === "string" ? query.status.trim().toUpperCase() : "ACTIVE";
  const stockStatus = typeof query.stockStatus === "string" ? query.stockStatus.trim().toLowerCase() : "";

  const conditions: Prisma.ProductWhereInput[] = [];

  if (statusParam === "ACTIVE" || statusParam === "ARCHIVED") {
    conditions.push({ status: statusParam as RecordStatus });
  }

  if (categoryId) {
    conditions.push({ categoryId });
  }

  if (brand) {
    conditions.push({ brand: { equals: brand, mode: "insensitive" } });
  }

  if (search) {
    conditions.push({
      OR: [
        { name: { contains: search, mode: "insensitive" } },
        { sku: { contains: search, mode: "insensitive" } },
        { partNumber: { contains: search, mode: "insensitive" } },
        { barcode: { contains: search, mode: "insensitive" } },
        { brand: { contains: search, mode: "insensitive" } },
        { vehicleMake: { contains: search, mode: "insensitive" } },
        { vehicleModel: { contains: search, mode: "insensitive" } },
        { vehicleYear: { contains: search, mode: "insensitive" } },
      ],
    });
  }

  if (stockStatus === "out_of_stock") {
    conditions.push({ totalQuantity: { lte: 0 } });
  } else if (stockStatus === "low_stock") {
    // Filtered after query or via raw condition; Prisma doesn't compare two columns directly in where,
    // so we handle low_stock using Prisma.sql or filter when stockStatus === "low_stock"
  } else if (stockStatus === "in_stock") {
    conditions.push({ totalQuantity: { gt: 0 } });
  }

  return conditions.length > 0 ? { AND: conditions } : {};
}

router.get(
  "/brands",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.product.findMany({
      where: { status: RecordStatus.ACTIVE },
      select: { brand: true },
      distinct: ["brand"],
      orderBy: { brand: "asc" },
    });
    return res.json({ success: true, data: rows.map((r) => r.brand) });
  })
);

router.get(
  "/search",
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const limit = Math.min(Number(req.query.limit || 15), 50);

    if (!q) {
      return res.json({ success: true, data: [] });
    }

    const products = await prisma.product.findMany({
      where: {
        status: RecordStatus.ACTIVE,
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { sku: { contains: q, mode: "insensitive" } },
          { partNumber: { contains: q, mode: "insensitive" } },
          { barcode: { contains: q, mode: "insensitive" } },
          { brand: { contains: q, mode: "insensitive" } },
          { vehicleMake: { contains: q, mode: "insensitive" } },
          { vehicleModel: { contains: q, mode: "insensitive" } },
        ],
      },
      take: limit,
      include: {
        category: { select: { id: true, name: true } },
        inventories: {
          where: { quantity: { gt: 0 } },
          include: {
            location: { select: { id: true, code: true, path: true, name: true } },
          },
          orderBy: { quantity: "desc" },
        },
      },
      orderBy: { name: "asc" },
    });

    const formatted = products.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      brand: p.brand,
      partNumber: p.partNumber,
      barcode: p.barcode,
      vehicleMake: p.vehicleMake,
      vehicleModel: p.vehicleModel,
      vehicleYear: p.vehicleYear,
      category: p.category,
      totalQuantity: p.totalQuantity,
      minStockThreshold: p.minStockThreshold,
      sellingPrice: p.sellingPrice,
      purchasePrice: p.purchasePrice,
      unit: p.unit,
      locations: p.inventories.map((inv) => ({
        locationId: inv.locationId,
        code: inv.location.code,
        path: inv.location.path,
        quantity: inv.quantity,
      })),
    }));

    return res.json({ success: true, data: formatted });
  })
);

router.get(
  "/export",
  asyncHandler(async (req, res) => {
    const where = buildProductWhere(req.query as Record<string, unknown>);
    const products = await prisma.product.findMany({
      where,
      include: {
        category: { select: { name: true } },
        inventories: {
          where: { quantity: { gt: 0 } },
          include: { location: { select: { code: true } } },
        },
      },
      orderBy: { sku: "asc" },
    });

    const rows = products.map((p) => ({
      SKU: p.sku,
      Name: p.name,
      Category: p.category.name,
      Brand: p.brand,
      PartNumber: p.partNumber || "",
      Barcode: p.barcode || "",
      VehicleMake: p.vehicleMake || "",
      VehicleModel: p.vehicleModel || "",
      VehicleYear: p.vehicleYear || "",
      PurchasePrice: p.purchasePrice.toString(),
      WeightedAvgCost: p.weightedAvgCost.toString(),
      SellingPrice: p.sellingPrice.toString(),
      TotalQuantity: p.totalQuantity,
      MinStockThreshold: p.minStockThreshold,
      Unit: p.unit,
      Locations: p.inventories.map((i) => `${i.location.code}(${i.quantity})`).join("; "),
      Status: p.status,
    }));

    const csv = stringifyCsv(rows, { header: true });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="products-export.csv"');
    return res.send(csv);
  })
);

const importCsvSchema = z.object({
  csvContent: z.string().min(1, "CSV content is required"),
});

const csvRowSchema = z.object({
  sku: z.string().trim().min(1),
  name: z.string().trim().min(2),
  category: z.string().trim().min(1),
  brand: z.string().trim().min(1),
  partNumber: z.string().trim().optional(),
  barcode: z.string().trim().optional(),
  vehicleMake: z.string().trim().optional(),
  vehicleModel: z.string().trim().optional(),
  vehicleYear: z.string().trim().optional(),
  purchasePrice: z.coerce.number().min(0),
  sellingPrice: z.coerce.number().min(0),
  minStockThreshold: z.coerce.number().int().min(0).default(5),
  unit: z.string().trim().min(1).default("PCS"),
  description: z.string().trim().optional(),
});

router.post(
  "/import",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(importCsvSchema),
  asyncHandler(async (req, res) => {
    const { csvContent } = req.body as z.infer<typeof importCsvSchema>;
    let rawRecords: Record<string, string>[];
    try {
      rawRecords = parseCsv(csvContent, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
      });
    } catch {
      throw new BadRequestError("Invalid CSV formatting");
    }

    if (rawRecords.length === 0) {
      throw new BadRequestError("CSV contains no data rows");
    }
    if (rawRecords.length > 1000) {
      throw new BadRequestError("Maximum 1000 rows per import batch");
    }

    const allCategories = await prisma.category.findMany();
    const catByName = new Map(allCategories.map((c) => [c.name.toLowerCase(), c.id]));

    const parsedRows: Array<z.infer<typeof csvRowSchema> & { categoryId: string; rowIndex: number }> = [];
    const errors: Array<{ row: number; message: string }> = [];

    rawRecords.forEach((raw, idx) => {
      const normalized = {
        sku: raw.sku || raw.SKU || "",
        name: raw.name || raw.Name || "",
        category: raw.category || raw.Category || "",
        brand: raw.brand || raw.Brand || "",
        partNumber: raw.partNumber || raw.PartNumber || "",
        barcode: raw.barcode || raw.Barcode || "",
        vehicleMake: raw.vehicleMake || raw.VehicleMake || "",
        vehicleModel: raw.vehicleModel || raw.VehicleModel || "",
        vehicleYear: raw.vehicleYear || raw.VehicleYear || "",
        purchasePrice: raw.purchasePrice ?? raw.PurchasePrice ?? 0,
        sellingPrice: raw.sellingPrice ?? raw.SellingPrice ?? 0,
        minStockThreshold: raw.minStockThreshold ?? raw.MinStockThreshold ?? 5,
        unit: raw.unit || raw.Unit || "PCS",
        description: raw.description || raw.Description || "",
      };

      const check = csvRowSchema.safeParse(normalized);
      if (!check.success) {
        errors.push({ row: idx + 2, message: check.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", ") });
        return;
      }

      const categoryId = catByName.get(check.data.category.toLowerCase());
      if (!categoryId) {
        errors.push({ row: idx + 2, message: `Unknown category '${check.data.category}'` });
        return;
      }

      parsedRows.push({ ...check.data, categoryId, rowIndex: idx + 2 });
    });

    if (errors.length > 0) {
      throw new BadRequestError("CSV validation failed", { errors });
    }

    const result = await prisma.$transaction(async (tx) => {
      let created = 0;
      let updated = 0;

      for (const r of parsedRows) {
        const sku = r.sku.toUpperCase();
        const existing = await tx.product.findUnique({ where: { sku } });
        if (existing) {
          await tx.product.update({
            where: { id: existing.id },
            data: {
              name: r.name,
              description: emptyToNull(r.description),
              categoryId: r.categoryId,
              brand: r.brand,
              vehicleMake: emptyToNull(r.vehicleMake),
              vehicleModel: emptyToNull(r.vehicleModel),
              vehicleYear: emptyToNull(r.vehicleYear),
              partNumber: emptyToNull(r.partNumber),
              barcode: emptyToNull(r.barcode),
              purchasePrice: roundMoney(r.purchasePrice),
              sellingPrice: roundMoney(r.sellingPrice),
              minStockThreshold: r.minStockThreshold,
              unit: r.unit.toUpperCase(),
            },
          });
          updated++;
        } else {
          await tx.product.create({
            data: {
              sku,
              name: r.name,
              description: emptyToNull(r.description),
              categoryId: r.categoryId,
              brand: r.brand,
              vehicleMake: emptyToNull(r.vehicleMake),
              vehicleModel: emptyToNull(r.vehicleModel),
              vehicleYear: emptyToNull(r.vehicleYear),
              partNumber: emptyToNull(r.partNumber),
              barcode: emptyToNull(r.barcode),
              purchasePrice: roundMoney(r.purchasePrice),
              weightedAvgCost: roundCost(r.purchasePrice),
              sellingPrice: roundMoney(r.sellingPrice),
              minStockThreshold: r.minStockThreshold,
              unit: r.unit.toUpperCase(),
              totalQuantity: 0,
            },
          });
          created++;
        }
      }

      return { created, updated, total: parsedRows.length };
    });

    await logAudit({
      userId: req.user!.id,
      action: "PRODUCTS_CSV_IMPORTED",
      entityType: "Product",
      details: result,
      ipAddress: req.ip,
    });

    return res.status(201).json({ success: true, data: result });
  })
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const { page, limit, skip, sortBy, sortOrder } = parsePagination(query, {
      limit: 20,
      sortBy: "createdAt",
      sortOrder: "desc",
    });

    const where = buildProductWhere(query);
    const stockStatus = typeof query.stockStatus === "string" ? query.stockStatus.trim().toLowerCase() : "";

    const allowedSortFields = new Set([
      "name",
      "sku",
      "brand",
      "sellingPrice",
      "purchasePrice",
      "totalQuantity",
      "createdAt",
      "updatedAt",
    ]);
    const orderField = sortBy && allowedSortFields.has(sortBy) ? sortBy : "createdAt";

    if (stockStatus === "low_stock" || stockStatus === "in_stock") {
      // Because low_stock compares totalQuantity <= minStockThreshold (column-to-column)
      const allMatched = await prisma.product.findMany({
        where,
        include: {
          category: { select: { id: true, name: true } },
          inventories: {
            where: { quantity: { gt: 0 } },
            include: { location: { select: { id: true, code: true, path: true } } },
          },
        },
        orderBy: { [orderField]: sortOrder },
      });

      const filtered = allMatched.filter((p) => {
        if (stockStatus === "low_stock") {
          return p.totalQuantity > 0 && p.totalQuantity <= p.minStockThreshold;
        }
        return p.totalQuantity > p.minStockThreshold;
      });

      const paged = filtered.slice(skip, skip + limit);
      return res.json({
        success: true,
        data: paged,
        meta: buildPaginationMeta(filtered.length, page, limit),
      });
    }

    const [items, total] = await Promise.all([
      prisma.product.findMany({
        where,
        skip,
        take: limit,
        include: {
          category: { select: { id: true, name: true } },
          inventories: {
            where: { quantity: { gt: 0 } },
            include: { location: { select: { id: true, code: true, path: true } } },
          },
        },
        orderBy: { [orderField]: sortOrder },
      }),
      prisma.product.count({ where }),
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
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: {
        category: { select: { id: true, name: true, parent: { select: { id: true, name: true } } } },
        inventories: {
          include: {
            location: { select: { id: true, name: true, code: true, path: true, type: true } },
          },
          orderBy: { quantity: "desc" },
        },
        stockMovements: {
          take: 25,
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

    return res.json({ success: true, data: product });
  })
);

router.post(
  "/",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(productBodySchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof productBodySchema>;
    const sku = body.sku.toUpperCase();

    const category = await prisma.category.findUnique({ where: { id: body.categoryId } });
    if (!category || category.status === RecordStatus.ARCHIVED) {
      throw new BadRequestError("Valid active category is required");
    }

    if (body.initialStock) {
      const loc = await prisma.location.findUnique({ where: { id: body.initialStock.locationId } });
      if (!loc || loc.status === RecordStatus.ARCHIVED) {
        throw new BadRequestError("Valid active storage location is required for opening stock");
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const initialQty = body.initialStock?.quantity ?? 0;
      const product = await tx.product.create({
        data: {
          sku,
          name: body.name,
          description: emptyToNull(body.description),
          categoryId: body.categoryId,
          brand: body.brand,
          vehicleMake: emptyToNull(body.vehicleMake),
          vehicleModel: emptyToNull(body.vehicleModel),
          vehicleYear: emptyToNull(body.vehicleYear),
          partNumber: emptyToNull(body.partNumber),
          barcode: emptyToNull(body.barcode),
          purchasePrice: roundMoney(body.purchasePrice),
          weightedAvgCost: roundCost(body.purchasePrice),
          sellingPrice: roundMoney(body.sellingPrice),
          minStockThreshold: body.minStockThreshold,
          unit: body.unit.toUpperCase(),
          imageUrl: emptyToNull(body.imageUrl),
          totalQuantity: initialQty,
        },
        include: { category: { select: { id: true, name: true } } },
      });

      if (body.initialStock && initialQty > 0) {
        await tx.inventory.create({
          data: {
            productId: product.id,
            locationId: body.initialStock.locationId,
            quantity: initialQty,
            reservedQuantity: 0,
          },
        });
        await tx.stockMovement.create({
          data: {
            productId: product.id,
            movementType: MovementType.ADJUSTMENT,
            quantity: initialQty,
            quantityDelta: initialQty,
            unitCost: roundCost(body.purchasePrice),
            destinationLocationId: body.initialStock.locationId,
            referenceType: "OPENING_STOCK",
            referenceNumber: `OPEN-${product.sku}`,
            adjustmentReason: AdjustmentReason.OPENING_STOCK,
            notes: "Initial stock upon product creation",
            performedById: req.user!.id,
          },
        });
      }

      return product;
    });

    await logAudit({
      userId: req.user!.id,
      action: "PRODUCT_CREATED",
      entityType: "Product",
      entityId: created.id,
      details: { sku: created.sku, name: created.name },
      ipAddress: req.ip,
    });

    return res.status(201).json({ success: true, data: created });
  })
);

router.put(
  "/:id",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(updateProductSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const body = req.body as z.infer<typeof updateProductSchema>;

    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError("Product not found");

    if (body.categoryId) {
      const cat = await prisma.category.findUnique({ where: { id: body.categoryId } });
      if (!cat) throw new BadRequestError("Category not found");
    }

    const updated = await prisma.product.update({
      where: { id },
      data: {
        sku: body.sku ? body.sku.toUpperCase() : undefined,
        name: body.name,
        description: body.description !== undefined ? emptyToNull(body.description) : undefined,
        categoryId: body.categoryId,
        brand: body.brand,
        vehicleMake: body.vehicleMake !== undefined ? emptyToNull(body.vehicleMake) : undefined,
        vehicleModel: body.vehicleModel !== undefined ? emptyToNull(body.vehicleModel) : undefined,
        vehicleYear: body.vehicleYear !== undefined ? emptyToNull(body.vehicleYear) : undefined,
        partNumber: body.partNumber !== undefined ? emptyToNull(body.partNumber) : undefined,
        barcode: body.barcode !== undefined ? emptyToNull(body.barcode) : undefined,
        purchasePrice: body.purchasePrice !== undefined ? roundMoney(body.purchasePrice) : undefined,
        sellingPrice: body.sellingPrice !== undefined ? roundMoney(body.sellingPrice) : undefined,
        minStockThreshold: body.minStockThreshold,
        unit: body.unit ? body.unit.toUpperCase() : undefined,
        imageUrl: body.imageUrl !== undefined ? emptyToNull(body.imageUrl) : undefined,
      },
      include: { category: { select: { id: true, name: true } } },
    });

    await logAudit({
      userId: req.user!.id,
      action: "PRODUCT_UPDATED",
      entityType: "Product",
      entityId: updated.id,
      details: { sku: updated.sku },
      ipAddress: req.ip,
    });

    return res.json({ success: true, data: updated });
  })
);

router.patch(
  "/:id/archive",
  authorize(Role.ADMIN, Role.MANAGER),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError("Product not found");

    const nextStatus = existing.status === RecordStatus.ACTIVE ? RecordStatus.ARCHIVED : RecordStatus.ACTIVE;

    if (nextStatus === RecordStatus.ARCHIVED && existing.totalQuantity > 0) {
      // Allowed or warn? Let's allow archiving only if user intends, or keep soft-archive safe; actually let's allow archiving with 0 stock or prevent archiving if reserved > 0.
      if (existing.reservedQuantity > 0) {
        throw new ConflictError("Cannot archive product with reserved stock");
      }
    }

    const updated = await prisma.product.update({
      where: { id },
      data: { status: nextStatus },
    });

    await logAudit({
      userId: req.user!.id,
      action: nextStatus === RecordStatus.ARCHIVED ? "PRODUCT_ARCHIVED" : "PRODUCT_RESTORED",
      entityType: "Product",
      entityId: updated.id,
      details: { sku: updated.sku },
      ipAddress: req.ip,
    });

    return res.json({ success: true, data: updated });
  })
);

export default router;
