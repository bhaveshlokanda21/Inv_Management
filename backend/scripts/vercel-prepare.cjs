const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

if (!process.env.VERCEL && !process.env.CI) {
  process.exit(0);
}

const backendDir = path.resolve(__dirname, "..");
const rootDir = path.resolve(backendDir, "..");
const schemaPath = path.join(rootDir, "database", "prisma", "schema.prisma");

if (fs.existsSync(schemaPath)) {
  execSync(`npx prisma generate --schema="${schemaPath}"`, {
    cwd: backendDir,
    stdio: "inherit",
  });
}

// In npm workspace monorepos, Prisma Client is hoisted to root node_modules/.prisma.
// Copy .prisma and @prisma/client into backend/node_modules when missing so Vercel
// Root Directory = backend always traces and bundles the Linux query engine binary.
const rootPrismaDot = path.join(rootDir, "node_modules", ".prisma");
const localPrismaDot = path.join(backendDir, "node_modules", ".prisma");
if (fs.existsSync(rootPrismaDot)) {
  fs.mkdirSync(path.dirname(localPrismaDot), { recursive: true });
  fs.cpSync(rootPrismaDot, localPrismaDot, { recursive: true, force: true, dereference: true });
}

const rootPrismaClient = path.join(rootDir, "node_modules", "@prisma", "client");
const localPrismaClient = path.join(backendDir, "node_modules", "@prisma", "client");
if (fs.existsSync(rootPrismaClient)) {
  fs.mkdirSync(path.dirname(localPrismaClient), { recursive: true });
  fs.cpSync(rootPrismaClient, localPrismaClient, { recursive: true, force: true, dereference: true });
}
