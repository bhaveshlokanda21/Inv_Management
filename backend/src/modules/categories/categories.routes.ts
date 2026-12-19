import { Router } from "express";
import { RecordStatus, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { authenticate, authorize } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { logAudit } from "../../services/audit.service";
import { asyncHandler } from "../../utils/asyncHandler";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors";

const router = Router();
router.use(authenticate);

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const categorySchema = z.object({
  name: z.string().trim().min(2, "Category name is required").max(80),
  description: z.string().trim().max(500).nullable().optional(),
  parentId: z.string().trim().nullable().optional(),
});

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const includeArchived = req.query.includeArchived === "true";
    const categories = await prisma.category.findMany({
      where: includeArchived ? {} : { status: RecordStatus.ACTIVE },
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { products: true, children: true } },
      },
      orderBy: [{ parentId: "asc" }, { name: "asc" }],
    });

    return res.json({ success: true, data: categories });
  })
);

router.get(
  "/:id/products",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const category = await prisma.category.findUnique({ where: { id } });
    if (!category) throw new NotFoundError("Category not found");

    const childIds = (
      await prisma.category.findMany({
        where: { parentId: id },
        select: { id: true },
      })
    ).map((c) => c.id);

    const products = await prisma.product.findMany({
      where: {
        categoryId: { in: [id, ...childIds] },
        status: RecordStatus.ACTIVE,
      },
      include: {
        category: { select: { id: true, name: true } },
      },
      orderBy: { name: "asc" },
    });

    return res.json({ success: true, data: { category, products } });
  })
);

router.post(
  "/",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(categorySchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof categorySchema>;
    const parentId = body.parentId || null;

    if (parentId) {
      const parent = await prisma.category.findUnique({ where: { id: parentId } });
      if (!parent) throw new NotFoundError("Parent category not found");
    }

    const baseSlug = slugify(body.name);
    let slug = baseSlug;
    let suffix = 1;
    while (await prisma.category.findUnique({ where: { slug } })) {
      slug = `${baseSlug}-${suffix++}`;
    }

    const created = await prisma.category.create({
      data: {
        name: body.name,
        slug,
        description: body.description ?? null,
        parentId,
      },
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { products: true, children: true } },
      },
    });

    await logAudit({
      userId: req.user!.id,
      action: "CATEGORY_CREATED",
      entityType: "Category",
      entityId: created.id,
      details: { name: created.name, parentId },
      ipAddress: req.ip,
    });

    return res.status(201).json({ success: true, data: created });
  })
);

router.put(
  "/:id",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(categorySchema.partial()),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const body = req.body as Partial<z.infer<typeof categorySchema>>;

    const existing = await prisma.category.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError("Category not found");

    if (body.parentId !== undefined) {
      if (body.parentId === id) {
        throw new BadRequestError("A category cannot be its own parent");
      }
      if (body.parentId) {
        let cursor: string | null = body.parentId;
        while (cursor) {
          if (cursor === id) {
            throw new BadRequestError("Circular category hierarchy is not allowed");
          }
          const parentRow: { parentId: string | null } | null = await prisma.category.findUnique({
            where: { id: cursor },
            select: { parentId: true },
          });
          cursor = parentRow?.parentId ?? null;
        }
      }
    }

    const updated = await prisma.category.update({
      where: { id },
      data: {
        name: body.name,
        description: body.description,
        parentId: body.parentId === undefined ? undefined : body.parentId || null,
      },
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { products: true, children: true } },
      },
    });

    await logAudit({
      userId: req.user!.id,
      action: "CATEGORY_UPDATED",
      entityType: "Category",
      entityId: updated.id,
      details: body,
      ipAddress: req.ip,
    });

    return res.json({ success: true, data: updated });
  })
);

router.patch(
  "/:id/archive",
  authorize(Role.ADMIN),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const existing = await prisma.category.findUnique({
      where: { id },
      include: { _count: { select: { products: true, children: true } } },
    });
    if (!existing) throw new NotFoundError("Category not found");

    const nextStatus = existing.status === RecordStatus.ACTIVE ? RecordStatus.ARCHIVED : RecordStatus.ACTIVE;

    if (nextStatus === RecordStatus.ARCHIVED) {
      const activeProducts = await prisma.product.count({
        where: { categoryId: id, status: RecordStatus.ACTIVE },
      });
      if (activeProducts > 0) {
        throw new ConflictError("Cannot archive category with active products. Reassign or archive products first.");
      }
    }

    const updated = await prisma.category.update({
      where: { id },
      data: { status: nextStatus },
    });

    await logAudit({
      userId: req.user!.id,
      action: nextStatus === RecordStatus.ARCHIVED ? "CATEGORY_ARCHIVED" : "CATEGORY_RESTORED",
      entityType: "Category",
      entityId: updated.id,
      ipAddress: req.ip,
    });

    return res.json({ success: true, data: updated });
  })
);

export default router;
