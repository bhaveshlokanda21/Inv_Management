import { createApp } from "./app";
import { env } from "./config/env";
import { prisma } from "./db/prisma";

const app = createApp();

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

export default app;

// Ensure CommonJS require() compatibility on Vercel when compiled with tsc
if (typeof module !== "undefined" && module.exports) {
  module.exports = app;
  module.exports.default = app;
}
