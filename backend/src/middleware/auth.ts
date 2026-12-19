import crypto from "crypto";
import { NextFunction, Request, Response } from "express";
import { Role } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../db/prisma";
import { AppError, ForbiddenError, UnauthorizedError } from "../utils/errors";

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      sessionId?: string;
    }
  }
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function hashSessionToken(token: string): string {
  if (env.isProduction && !env.hasSessionSecret) {
    throw new AppError(
      "Server configuration error: SESSION_SECRET is not configured",
      503,
      "CONFIG_ERROR"
    );
  }
  return crypto.createHmac("sha256", env.sessionSecret).update(token).digest("hex");
}

export function getSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: "/",
    maxAge: env.sessionTtlHours * 60 * 60 * 1000,
  };
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const rawToken = req.cookies?.[env.cookieName];
    if (!rawToken || typeof rawToken !== "string") {
      return next(new UnauthorizedError("Authentication required"));
    }

    const tokenHash = hashSessionToken(rawToken);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
          },
        },
      },
    });

    if (!session || session.expiresAt <= new Date() || !session.user.isActive) {
      if (session) {
        await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
      }
      return next(new UnauthorizedError("Session expired or invalid"));
    }

    req.user = {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      role: session.user.role,
    };
    req.sessionId = session.id;
    return next();
  } catch (error) {
    return next(error);
  }
}

export function authorize(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new UnauthorizedError("Authentication required"));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new ForbiddenError("Insufficient permissions for this action"));
    }
    return next();
  };
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function csrfOriginCheck(req: Request, _res: Response, next: NextFunction) {
  if (!MUTATING_METHODS.has(req.method)) {
    return next();
  }

  const origin = req.headers.origin;
  if (origin) {
    if (!env.allowedOrigins.includes(origin)) {
      return next(new ForbiddenError("Cross-origin request blocked by CSRF policy"));
    }
    return next();
  }

  const referer = req.headers.referer;
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (!env.allowedOrigins.includes(refOrigin)) {
        return next(new ForbiddenError("Cross-origin referer blocked by CSRF policy"));
      }
    } catch {
      return next(new ForbiddenError("Invalid referer header"));
    }
  }

  return next();
}
