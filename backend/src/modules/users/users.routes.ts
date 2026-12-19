import { Router } from "express";
import bcrypt from "bcryptjs";
import { Role, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { authenticate, authorize } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { logAudit } from "../../services/audit.service";
import { asyncHandler } from "../../utils/asyncHandler";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination";

export const usersRouter = Router();
export const settingsRouter = Router();
export const auditLogsRouter = Router();

const createUserSchema = z.object({
  name: z.string().trim().min(2, "Name is required"),
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: z.nativeEnum(Role),
  isActive: z.boolean().optional().default(true),
});

const updateUserSchema = z.object({
  name: z.string().trim().min(2).optional(),
  role: z.nativeEnum(Role).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).optional(),
});

usersRouter.use(authenticate, authorize(Role.ADMIN));

usersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const where: Prisma.UserWhereInput = search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { email: { contains: search, mode: "insensitive" } },
          ],
        }
      : {};

    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "desc" },
    });

    return res.json({ success: true, data: users });
  })
);

usersRouter.post(
  "/",
  validateBody(createUserSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createUserSchema>;
    const normalizedEmail = body.email.toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      throw new ConflictError("A user with this email already exists");
    }

    const passwordHash = await bcrypt.hash(body.password, 10);
    const created = await prisma.user.create({
      data: {
        name: body.name,
        email: normalizedEmail,
        passwordHash,
        role: body.role,
        isActive: body.isActive,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    await logAudit({
      userId: req.user!.id,
      action: "USER_CREATED",
      entityType: "User",
      entityId: created.id,
      details: { email: created.email, role: created.role },
      ipAddress: req.ip,
    });

    return res.status(201).json({ success: true, data: created });
  })
);

usersRouter.put(
  "/:id",
  validateBody(updateUserSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const body = req.body as z.infer<typeof updateUserSchema>;

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      throw new NotFoundError("User not found");
    }

    if (
      target.role === Role.ADMIN &&
      ((body.role && body.role !== Role.ADMIN) || body.isActive === false)
    ) {
      const otherActiveAdmins = await prisma.user.count({
        where: {
          id: { not: id },
          role: Role.ADMIN,
          isActive: true,
        },
      });
      if (otherActiveAdmins === 0) {
        throw new BadRequestError("Cannot demote or deactivate the last active administrator");
      }
    }

    const updateData: Prisma.UserUpdateInput = {};
    if (body.name !== undefined) updateData.name = body.name;
    if (body.role !== undefined) updateData.role = body.role;
    if (body.isActive !== undefined) updateData.isActive = body.isActive;
    if (body.password) {
      updateData.passwordHash = await bcrypt.hash(body.password, 10);
    }

    const updated = await prisma.user.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (body.isActive === false) {
      await prisma.session.deleteMany({ where: { userId: id } });
    }

    await logAudit({
      userId: req.user!.id,
      action: "USER_UPDATED",
      entityType: "User",
      entityId: updated.id,
      details: { role: updated.role, isActive: updated.isActive, passwordReset: Boolean(body.password) },
      ipAddress: req.ip,
    });

    return res.json({ success: true, data: updated });
  })
);

const updateSettingsSchema = z.object({
  shopName: z.string().trim().min(2).optional(),
  shopAddress: z.string().trim().min(2).optional(),
  shopPhone: z.string().trim().min(3).optional(),
  shopEmail: z.string().trim().email().optional(),
  gstin: z.string().trim().nullable().optional(),
  currencyCode: z.string().trim().min(2).max(5).optional(),
  currencySymbol: z.string().trim().min(1).max(5).optional(),
  defaultTaxPercent: z.coerce.number().min(0).max(100).optional(),
  allowNegativeStock: z.boolean().optional(),
  enableReservations: z.boolean().optional(),
});

settingsRouter.get(
  "/",
  authenticate,
  asyncHandler(async (_req, res) => {
    const setting = await prisma.appSetting.upsert({
      where: { id: "default" },
      update: {},
      create: { id: "default" },
    });
    return res.json({ success: true, data: setting });
  })
);

settingsRouter.put(
  "/",
  authenticate,
  authorize(Role.ADMIN),
  validateBody(updateSettingsSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof updateSettingsSchema>;
    const updated = await prisma.appSetting.upsert({
      where: { id: "default" },
      update: {
        ...body,
        defaultTaxPercent:
          body.defaultTaxPercent !== undefined
            ? new Prisma.Decimal(body.defaultTaxPercent.toFixed(2))
            : undefined,
      },
      create: {
        id: "default",
        shopName: body.shopName ?? "Auto Spare Parts Shop",
      },
    });

    await logAudit({
      userId: req.user!.id,
      action: "SETTINGS_UPDATED",
      entityType: "AppSetting",
      entityId: "default",
      details: body,
      ipAddress: req.ip,
    });

    return res.json({ success: true, data: updated });
  })
);

auditLogsRouter.get(
  "/",
  authenticate,
  authorize(Role.ADMIN),
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>, { limit: 25 });
    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          user: { select: { id: true, name: true, email: true, role: true } },
        },
      }),
      prisma.auditLog.count(),
    ]);

    return res.json({
      success: true,
      data: items,
      meta: buildPaginationMeta(total, page, limit),
    });
  })
);
