import { Router } from "express";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { env } from "../../config/env";
import { prisma } from "../../db/prisma";
import {
  authenticate,
  generateSessionToken,
  getSessionCookieOptions,
  hashSessionToken,
} from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { logAudit } from "../../services/audit.service";
import { asyncHandler } from "../../utils/asyncHandler";
import { AppError, BadRequestError, UnauthorizedError } from "../../utils/errors";

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.nodeEnv === "test" ? 1000 : 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "RATE_LIMITED",
      message: "Too many login attempts. Please try again in 15 minutes.",
    },
  },
});

const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(1, "Password is required"),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

router.post(
  "/login",
  loginLimiter,
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    if (env.isProduction && !env.hasSessionSecret) {
      throw new AppError(
        "Server configuration error: SESSION_SECRET is not configured",
        503,
        "CONFIG_ERROR"
      );
    }
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const normalizedEmail = email.toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + env.sessionTtlHours * 60 * 60 * 1000);

    await prisma.session.create({
      data: {
        tokenHash,
        userId: user.id,
        expiresAt,
        ipAddress: req.ip,
        userAgent: req.get("user-agent") || null,
      },
    });

    await logAudit({
      userId: user.id,
      action: "USER_LOGIN",
      entityType: "User",
      entityId: user.id,
      ipAddress: req.ip,
    });

    res.cookie(env.cookieName, rawToken, getSessionCookieOptions());

    return res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        },
      },
    });
  })
);

router.post(
  "/logout",
  authenticate,
  asyncHandler(async (req, res) => {
    if (req.sessionId) {
      await prisma.session.delete({ where: { id: req.sessionId } }).catch(() => undefined);
    }

    await logAudit({
      userId: req.user?.id,
      action: "USER_LOGOUT",
      entityType: "User",
      entityId: req.user?.id,
      ipAddress: req.ip,
    });

    const { maxAge: _maxAge, ...clearOpts } = getSessionCookieOptions();
    res.clearCookie(env.cookieName, clearOpts);

    return res.json({ success: true, data: { message: "Logged out successfully" } });
  })
);

router.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    return res.json({
      success: true,
      data: {
        user: req.user,
      },
    });
  })
);

router.post(
  "/change-password",
  authenticate,
  validateBody(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body as z.infer<typeof changePasswordSchema>;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });

    const ok = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!ok) {
      throw new BadRequestError("Current password is incorrect");
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    await logAudit({
      userId: user.id,
      action: "PASSWORD_CHANGED",
      entityType: "User",
      entityId: user.id,
      ipAddress: req.ip,
    });

    return res.json({ success: true, data: { message: "Password updated successfully" } });
  })
);

export default router;
