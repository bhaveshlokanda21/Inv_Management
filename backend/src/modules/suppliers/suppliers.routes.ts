import { Router } from "express";
import { Prisma, RecordStatus, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { authenticate, authorize } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { logAudit } from "../../services/audit.service";
import { asyncHandler } from "../../utils/asyncHandler";
import { NotFoundError } from "../../utils/errors";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination";

const router = Router();
router.use(authenticate);

const supplierSchema = z.object({
  name: z.string().trim().min(2, "Supplier name is required").max(160),
  contactPerson: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().min(5, "Phone number is required").max(40),
  email: z.string().trim().email().nullable().optional().or(z.literal("")),
  address: z.string().trim().max(400).nullable().optional(),
  gstin: z.string().trim().max(30).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const { page, limit, skip } = parsePagination(query, { limit: 20 });
    const search = typeof query.search === "string" ? query.search.trim() : "";
    const statusParam = typeof query.status === "string" ? query.status.trim().toUpperCase() : "ACTIVE";

    const where: Prisma.SupplierWhereInput = {
      ...(statusParam === "ACTIVE" || statusParam === "ARCHIVED"
        ? { status: statusParam as RecordStatus }
        : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { contactPerson: { contains: search, mode: "insensitive" } },
              { phone: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
              { gstin: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.supplier.findMany({
        where,
        skip,
        take: limit,
        include: {
          _count: { select: { purchases: true } },
        },
        orderBy: { name: "asc" },
      }),
      prisma.supplier.count({ where }),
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
    const supplier = await prisma.supplier.findUnique({
      where: { id: req.params.id },
      include: {
        purchases: {
          orderBy: { purchaseDate: "desc" },
          take: 25,
          include: {
            items: {
              include: {
                product: { select: { id: true, sku: true, name: true, brand: true, unit: true } },
              },
            },
          },
        },
      },
    });

    if (!supplier) {
      throw new NotFoundError("Supplier not found");
    }

    // Distinct products supplied across all purchases
    const productMap = new Map<
      string,
      { id: string; sku: string; name: string; brand: string; totalOrdered: number; lastUnitPrice: string }
    >();
    for (const p of supplier.purchases) {
      for (const item of p.items) {
        const existing = productMap.get(item.productId);
        if (existing) {
          existing.totalOrdered += item.quantityOrdered;
        } else {
          productMap.set(item.productId, {
            id: item.product.id,
            sku: item.product.sku,
            name: item.product.name,
            brand: item.product.brand,
            totalOrdered: item.quantityOrdered,
            lastUnitPrice: item.unitPrice.toString(),
          });
        }
      }
    }

    return res.json({
      success: true,
      data: {
        ...supplier,
        productsSupplied: Array.from(productMap.values()),
      },
    });
  })
);

router.post(
  "/",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(supplierSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof supplierSchema>;
    const created = await prisma.supplier.create({
      data: {
        name: body.name,
        contactPerson: body.contactPerson || null,
        phone: body.phone,
        email: body.email ? body.email : null,
        address: body.address || null,
        gstin: body.gstin || null,
        notes: body.notes || null,
      },
    });

    await logAudit({
      userId: req.user!.id,
      action: "SUPPLIER_CREATED",
      entityType: "Supplier",
      entityId: created.id,
      details: { name: created.name },
      ipAddress: req.ip,
    });

    return res.status(201).json({ success: true, data: created });
  })
);

router.put(
  "/:id",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(supplierSchema.partial()),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const body = req.body as Partial<z.infer<typeof supplierSchema>>;

    const existing = await prisma.supplier.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError("Supplier not found");

    const updated = await prisma.supplier.update({
      where: { id },
      data: {
        name: body.name,
        contactPerson: body.contactPerson === undefined ? undefined : body.contactPerson || null,
        phone: body.phone,
        email: body.email === undefined ? undefined : body.email || null,
        address: body.address === undefined ? undefined : body.address || null,
        gstin: body.gstin === undefined ? undefined : body.gstin || null,
        notes: body.notes === undefined ? undefined : body.notes || null,
      },
    });

    await logAudit({
      userId: req.user!.id,
      action: "SUPPLIER_UPDATED",
      entityType: "Supplier",
      entityId: updated.id,
      details: { name: updated.name },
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
    const existing = await prisma.supplier.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError("Supplier not found");

    const nextStatus = existing.status === RecordStatus.ACTIVE ? RecordStatus.ARCHIVED : RecordStatus.ACTIVE;
    const updated = await prisma.supplier.update({
      where: { id },
      data: { status: nextStatus },
    });

    await logAudit({
      userId: req.user!.id,
      action: nextStatus === RecordStatus.ARCHIVED ? "SUPPLIER_ARCHIVED" : "SUPPLIER_RESTORED",
      entityType: "Supplier",
      entityId: updated.id,
      ipAddress: req.ip,
    });

    return res.json({ success: true, data: updated });
  })
);

export default router;
