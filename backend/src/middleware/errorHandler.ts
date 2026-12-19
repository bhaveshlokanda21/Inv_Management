import { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { env } from "../config/env";
import { AppError } from "../utils/errors";

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        details: err.flatten().fieldErrors,
      },
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      const target = (err.meta?.target as string[] | undefined)?.join(", ") || "field";
      return res.status(409).json({
        success: false,
        error: {
          code: "UNIQUE_CONSTRAINT",
          message: `A record with this ${target} already exists`,
          details: err.meta,
        },
      });
    }
    if (err.code === "P2025") {
      return res.status(404).json({
        success: false,
        error: {
          code: "NOT_FOUND",
          message: "Requested record does not exist",
        },
      });
    }
    if (err.code === "P2003") {
      return res.status(409).json({
        success: false,
        error: {
          code: "FOREIGN_KEY_CONSTRAINT",
          message: "Operation violates a related record constraint",
        },
      });
    }
  }

  console.error("Unhandled API Error:", err);

  return res.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_ERROR",
      message: env.isProduction ? "An unexpected server error occurred" : (err as Error)?.message || "Internal error",
    },
  });
}
