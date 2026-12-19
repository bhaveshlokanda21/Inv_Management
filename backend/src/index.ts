import express from "express";
import type { Express } from "express";
import { env } from "./config/env";
import { prisma } from "./db/prisma";

let app: Express;
try {
  // Load app routes dynamically so any module-init error (e.g. missing Prisma client)
  // surfaces cleanly in logs and JSON diagnostics instead of opaque FUNCTION_INVOCATION_FAILED.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createApp } = require("./app") as typeof import("./app");
  app = createApp();
} catch (bootErr) {
  const rawMessage =
    bootErr instanceof Error ? `${bootErr.name}: ${bootErr.message}` : String(bootErr);
  const safeMessage = rawMessage.replace(/postgresql:\/\/[^@\s]+@/gi, "postgresql://***@");
  console.error("FATAL BOOT ERROR:", safeMessage, bootErr instanceof Error ? bootErr.stack : "");
  app = express();
  app.use((_req, res) => {
    res.status(500).json({
      success: false,
      error: {
        code: "BOOT_ERROR",
        message: safeMessage.slice(0, 400),
      },
    });
  });
}

if (!process.env.VERCEL) {
  const server = app.listen(env.port, () => {
    console.log(`AutoSpare Backend API running on http://localhost:${env.port}`);
  });

  async function shutdown(signal: string) {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

export = app;
