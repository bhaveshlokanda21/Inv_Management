import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env";
import { prisma } from "./db/prisma";
import { csrfOriginCheck } from "./middleware/auth";
import { errorHandler } from "./middleware/errorHandler";
import authRouter from "./modules/auth/auth.routes";
import categoriesRouter from "./modules/categories/categories.routes";
import dashboardRouter from "./modules/dashboard/dashboard.routes";
import inventoryRouter from "./modules/inventory/inventory.routes";
import locationsRouter from "./modules/locations/locations.routes";
import productsRouter from "./modules/products/products.routes";
import purchasesRouter from "./modules/purchases/purchases.routes";
import reportsRouter from "./modules/reports/reports.routes";
import salesRouter from "./modules/sales/sales.routes";
import suppliersRouter from "./modules/suppliers/suppliers.routes";
import { auditLogsRouter, settingsRouter, usersRouter } from "./modules/users/users.routes";
import { NotFoundError } from "./utils/errors";

export function createApp() {
  const app = express();

  app.set("trust proxy", 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );
  app.use(
    cors({
      origin: env.allowedOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "5mb" }));
  app.use(cookieParser());
  app.use(csrfOriginCheck);

  app.get("/", (_req, res) => {
    return res.json({
      success: true,
      data: {
        service: "AutoSpare Inventory API",
        health: "/api/health",
        configured: env.missingProdEnv.length === 0,
      },
    });
  });

  app.get("/api/health", async (_req, res) => {
    if (env.missingProdEnv.length > 0) {
      return res.status(503).json({
        success: false,
        error: {
          code: "CONFIG_ERROR",
          message: `Missing required production environment variable(s): ${env.missingProdEnv.join(", ")}`,
        },
      });
    }
    try {
      await prisma.$queryRaw`SELECT 1`;
      return res.json({ success: true, data: { status: "ok", database: "connected" } });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : "Database connection failed";
      const safeMsg = rawMsg.replace(/postgresql:\/\/[^@\s]+@/gi, "postgresql://***@");
      console.error("Health check database error:", safeMsg);
      return res.status(503).json({
        success: false,
        error: {
          code: "DB_UNAVAILABLE",
          message: safeMsg.slice(0, 300),
        },
      });
    }
  });

  app.use("/api/auth", authRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/settings", settingsRouter);
  app.use("/api/audit-logs", auditLogsRouter);
  app.use("/api/categories", categoriesRouter);
  app.use("/api/locations", locationsRouter);
  app.use("/api/products", productsRouter);
  app.use("/api/inventory", inventoryRouter);
  app.use("/api/suppliers", suppliersRouter);
  app.use("/api/purchases", purchasesRouter);
  app.use("/api/sales", salesRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/reports", reportsRouter);

  app.use("/api/*", (req, _res, next) => {
    next(new NotFoundError(`Endpoint ${req.method} ${req.originalUrl} not found`));
  });

  app.use(errorHandler);

  return app;
}
