import { Router } from "express";
import { Location, LocationType, Prisma, RecordStatus, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { authenticate, authorize } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { logAudit } from "../../services/audit.service";
import { asyncHandler } from "../../utils/asyncHandler";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors";

const router = Router();
router.use(authenticate);

const TYPE_RANK: Record<LocationType, number> = {
  WAREHOUSE: 1,
  ZONE: 2,
  ROW: 3,
  RACK: 4,
  SHELF: 5,
  DRAWER: 6,
};

function sanitizeSegmentCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

const createLocationSchema = z.object({
  name: z.string().trim().min(1, "Location name is required").max(80),
  segmentCode: z.string().trim().min(1, "Location code segment is required").max(30),
  type: z.nativeEnum(LocationType),
  parentId: z.string().trim().nullable().optional(),
  description: z.string().trim().max(300).nullable().optional(),
  capacity: z.coerce.number().int().positive().nullable().optional(),
});

const updateLocationSchema = createLocationSchema.partial();

async function assertValidHierarchy(
  type: LocationType,
  parentId: string | null,
  currentId?: string
): Promise<Location | null> {
  if (!parentId) {
    if (type !== LocationType.WAREHOUSE) {
      throw new BadRequestError("Only WAREHOUSE locations can be created at the root level");
    }
    return null;
  }

  if (type === LocationType.WAREHOUSE) {
    throw new BadRequestError("A WAREHOUSE cannot have a parent location");
  }

  if (currentId && parentId === currentId) {
    throw new BadRequestError("A location cannot be its own parent");
  }

  const parent = await prisma.location.findUnique({ where: { id: parentId } });
  if (!parent) {
    throw new NotFoundError("Parent location not found");
  }
  if (parent.status === RecordStatus.ARCHIVED) {
    throw new BadRequestError("Cannot attach a location under an archived parent");
  }

  if (TYPE_RANK[type] <= TYPE_RANK[parent.type]) {
    throw new BadRequestError(
      `Invalid hierarchy: ${type} cannot be placed under ${parent.type}`
    );
  }

  if (currentId) {
    let cursor: string | null = parent.parentId;
    while (cursor) {
      if (cursor === currentId) {
        throw new BadRequestError("Circular location hierarchy detected");
      }
      const ancestor: { parentId: string | null } | null = await prisma.location.findUnique({
        where: { id: cursor },
        select: { parentId: true },
      });
      cursor = ancestor?.parentId ?? null;
    }
  }

  return parent;
}

async function rebuildSubtreePaths(
  tx: Prisma.TransactionClient,
  nodeId: string,
  parentCode: string | null,
  parentPath: string | null,
  warehouseId: string
) {
  const node = await tx.location.findUniqueOrThrow({ where: { id: nodeId } });
  const code = parentCode ? `${parentCode}-${node.segmentCode}` : node.segmentCode;
  const locPath = parentPath ? `${parentPath} → ${node.name}` : node.name;

  await tx.location.update({
    where: { id: nodeId },
    data: { code, path: locPath, warehouseId },
  });

  const children = await tx.location.findMany({ where: { parentId: nodeId } });
  for (const child of children) {
    await rebuildSubtreePaths(tx, child.id, code, locPath, warehouseId);
  }
}

async function collectDescendantIds(rootId: string): Promise<string[]> {
  const all = await prisma.location.findMany({
    select: { id: true, parentId: true },
  });
  const byParent = new Map<string, string[]>();
  for (const loc of all) {
    if (loc.parentId) {
      const list = byParent.get(loc.parentId) || [];
      list.push(loc.id);
      byParent.set(loc.parentId, list);
    }
  }

  const result: string[] = [];
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    result.push(id);
    const children = byParent.get(id) || [];
    stack.push(...children);
  }
  return result;
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const includeArchived = req.query.includeArchived === "true";
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const warehouseId = typeof req.query.warehouseId === "string" ? req.query.warehouseId.trim() : "";
    const view = req.query.view === "tree" ? "tree" : "flat";

    const where: Prisma.LocationWhereInput = {
      ...(includeArchived ? {} : { status: RecordStatus.ACTIVE }),
      ...(warehouseId ? { warehouseId } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { code: { contains: search, mode: "insensitive" } },
              { path: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const locations = await prisma.location.findMany({
      where,
      include: {
        _count: {
          select: {
            inventories: { where: { quantity: { gt: 0 } } },
            children: true,
          },
        },
      },
      orderBy: [{ code: "asc" }],
    });

    const stockSums = await prisma.inventory.groupBy({
      by: ["locationId"],
      _sum: { quantity: true },
    });
    const sumMap = new Map(stockSums.map((s) => [s.locationId, s._sum.quantity || 0]));

    const enriched = locations.map((loc) => ({
      ...loc,
      totalUnits: sumMap.get(loc.id) || 0,
      productCount: loc._count.inventories,
      childCount: loc._count.children,
    }));

    if (view === "tree" && !search) {
      type TreeNode = (typeof enriched)[number] & { children: TreeNode[] };
      const map = new Map<string, TreeNode>();
      const roots: TreeNode[] = [];
      for (const item of enriched) {
        map.set(item.id, { ...item, children: [] });
      }
      for (const node of map.values()) {
        if (node.parentId && map.has(node.parentId)) {
          map.get(node.parentId)!.children.push(node);
        } else {
          roots.push(node);
        }
      }
      return res.json({ success: true, data: roots });
    }

    return res.json({ success: true, data: enriched });
  })
);

router.get(
  "/:id/inventory",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const includeDescendants = req.query.includeDescendants !== "false";

    const location = await prisma.location.findUnique({ where: { id } });
    if (!location) throw new NotFoundError("Location not found");

    const locationIds = includeDescendants ? await collectDescendantIds(id) : [id];

    const inventories = await prisma.inventory.findMany({
      where: {
        locationId: { in: locationIds },
        quantity: { not: 0 },
      },
      include: {
        location: { select: { id: true, name: true, code: true, path: true, type: true } },
        product: {
          select: {
            id: true,
            sku: true,
            name: true,
            brand: true,
            partNumber: true,
            sellingPrice: true,
            minStockThreshold: true,
            totalQuantity: true,
            unit: true,
            category: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: [{ location: { code: "asc" } }, { product: { name: "asc" } }],
    });

    return res.json({
      success: true,
      data: {
        location,
        items: inventories,
      },
    });
  })
);

router.post(
  "/",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(createLocationSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createLocationSchema>;
    const parentId = body.parentId || null;
    const segmentCode = sanitizeSegmentCode(body.segmentCode);

    if (!segmentCode) {
      throw new BadRequestError("Segment code must contain alphanumeric characters");
    }

    const parent = await assertValidHierarchy(body.type, parentId);
    const code = parent ? `${parent.code}-${segmentCode}` : segmentCode;
    const locPath = parent ? `${parent.path} → ${body.name}` : body.name;

    const existingCode = await prisma.location.findUnique({ where: { code } });
    if (existingCode) {
      throw new ConflictError(`Location code '${code}' already exists`);
    }

    const created = await prisma.$transaction(async (tx) => {
      const loc = await tx.location.create({
        data: {
          name: body.name,
          segmentCode,
          code,
          type: body.type,
          parentId,
          warehouseId: parent ? parent.warehouseId ?? parent.id : null,
          path: locPath,
          description: body.description ?? null,
          capacity: body.capacity ?? null,
        },
      });

      if (!parent && body.type === LocationType.WAREHOUSE) {
        return tx.location.update({
          where: { id: loc.id },
          data: { warehouseId: loc.id },
        });
      }
      return loc;
    });

    await logAudit({
      userId: req.user!.id,
      action: "LOCATION_CREATED",
      entityType: "Location",
      entityId: created.id,
      details: { code: created.code, type: created.type, path: created.path },
      ipAddress: req.ip,
    });

    return res.status(201).json({ success: true, data: created });
  })
);

router.put(
  "/:id",
  authorize(Role.ADMIN, Role.MANAGER),
  validateBody(updateLocationSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const body = req.body as z.infer<typeof updateLocationSchema>;

    const existing = await prisma.location.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError("Location not found");

    const nextType = body.type ?? existing.type;
    const nextParentId = body.parentId === undefined ? existing.parentId : body.parentId || null;
    const nextSegmentCode = body.segmentCode ? sanitizeSegmentCode(body.segmentCode) : existing.segmentCode;

    if (!nextSegmentCode) {
      throw new BadRequestError("Segment code must contain alphanumeric characters");
    }

    // Also ensure child ranks remain valid if type changes
    if (body.type && body.type !== existing.type) {
      const children = await prisma.location.findMany({ where: { parentId: id } });
      for (const child of children) {
        if (TYPE_RANK[child.type] <= TYPE_RANK[nextType]) {
          throw new BadRequestError(
            `Cannot change type to ${nextType} because child '${child.name}' is ${child.type}`
          );
        }
      }
    }

    const parent = await assertValidHierarchy(nextType, nextParentId, id);
    const warehouseId = parent ? parent.warehouseId ?? parent.id : id;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.location.update({
        where: { id },
        data: {
          name: body.name ?? existing.name,
          segmentCode: nextSegmentCode,
          type: nextType,
          parentId: nextParentId,
          description: body.description === undefined ? existing.description : body.description,
          capacity: body.capacity === undefined ? existing.capacity : body.capacity,
        },
      });

      await rebuildSubtreePaths(
        tx,
        id,
        parent ? parent.code : null,
        parent ? parent.path : null,
        warehouseId
      );

      return tx.location.findUniqueOrThrow({ where: { id } });
    });

    await logAudit({
      userId: req.user!.id,
      action: "LOCATION_UPDATED",
      entityType: "Location",
      entityId: updated.id,
      details: { code: updated.code, path: updated.path },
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
    const existing = await prisma.location.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError("Location not found");

    const nextStatus = existing.status === RecordStatus.ACTIVE ? RecordStatus.ARCHIVED : RecordStatus.ACTIVE;

    if (nextStatus === RecordStatus.ARCHIVED) {
      const ids = await collectDescendantIds(id);
      const stockCount = await prisma.inventory.aggregate({
        where: { locationId: { in: ids }, quantity: { gt: 0 } },
        _sum: { quantity: true },
      });
      if ((stockCount._sum.quantity || 0) > 0) {
        throw new ConflictError(
          "Cannot archive a location (or its parent) while it contains inventory. Transfer stock out first."
        );
      }
    }

    const updated = await prisma.location.update({
      where: { id },
      data: { status: nextStatus },
    });

    await logAudit({
      userId: req.user!.id,
      action: nextStatus === RecordStatus.ARCHIVED ? "LOCATION_ARCHIVED" : "LOCATION_RESTORED",
      entityType: "Location",
      entityId: updated.id,
      ipAddress: req.ip,
    });

    return res.json({ success: true, data: updated });
  })
);

export default router;
