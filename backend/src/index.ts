import express from "express";
import type { Express } from "express";

let app: Express;
try {
  // Load app dynamically so any module-init failure (e.g. @prisma/client bundling)
  // returns a sanitized JSON diagnostic instead of opaque FUNCTION_INVOCATION_FAILED.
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
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { env } = require("./config/env") as typeof import("./config/env");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { prisma } = require("./db/prisma") as typeof import("./db/prisma");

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

export default app;
