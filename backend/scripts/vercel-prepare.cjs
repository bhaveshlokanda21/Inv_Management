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
// Copy .prisma and @prisma/client into backend/node_modules so Vercel Root Directory = backend
// bundles the Linux query engine binary cleanly.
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

const shouldBundle = process.argv.includes("--bundle");
if (shouldBundle) {
  // Typecheck and bundle backend/src/index.ts into a self-contained CJS bundle (dist/index.js),
  // leaving only @prisma/client external so hoisted workspace dependencies never fail on Vercel.
  execSync("npx tsc --noEmit", { cwd: backendDir, stdio: "inherit" });
  const esbuild = require("esbuild");
  esbuild.buildSync({
    entryPoints: [path.join(backendDir, "src", "index.ts")],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    outfile: path.join(backendDir, "dist", "index.js"),
    external: ["@prisma/client", ".prisma/client"],
    sourcemap: true,
  });

  // Satisfy Vercel static-build output directory check when framework is set to null.
  const publicDir = path.join(backendDir, "public");
  fs.mkdirSync(publicDir, { recursive: true });
  fs.writeFileSync(
    path.join(publicDir, "robots.txt"),
    "User-agent: *\nDisallow: /\n",
    "utf8"
  );
}
