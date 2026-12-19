import dotenv from "dotenv";
import path from "path";

// Load root .env.local (Neon) and .env first if present, then backend .env
dotenv.config({ path: path.resolve(process.cwd(), "../.env.local") });
dotenv.config({ path: path.resolve(process.cwd(), "../.env") });
dotenv.config();

const isProduction = process.env.NODE_ENV === "production";
const isVercel = process.env.VERCEL === "1" || process.env.VERCEL === "true";

const hasSessionSecret = Boolean(process.env.SESSION_SECRET?.trim());
const missingProdEnv: string[] = [];
if (isProduction) {
  if (!hasSessionSecret) missingProdEnv.push("SESSION_SECRET");
  if (!process.env.DATABASE_URL?.trim()) missingProdEnv.push("DATABASE_URL");
}

if (missingProdEnv.length > 0) {
  console.error(
    `[CONFIG ERROR] Missing required production environment variable(s): ${missingProdEnv.join(", ")}`
  );
}

type SameSiteMode = "lax" | "strict" | "none";
const defaultSameSite: SameSiteMode = isVercel ? "none" : "lax";
const rawSameSite = (process.env.COOKIE_SAME_SITE || defaultSameSite).toLowerCase();
const cookieSameSite: SameSiteMode =
  rawSameSite === "none" || rawSameSite === "strict" || rawSameSite === "lax"
    ? rawSameSite
    : defaultSameSite;

const cookieSecure =
  process.env.COOKIE_SECURE === "true" ||
  cookieSameSite === "none" ||
  (isVercel && process.env.COOKIE_SECURE !== "false");

const defaultCorsOrigin = isVercel
  ? "https://inventory-management-frontend-orcin.vercel.app"
  : "http://localhost:3000,http://127.0.0.1:3000";

const corsOrigin =
  process.env.CORS_ORIGIN ||
  process.env.FRONTEND_URL ||
  defaultCorsOrigin;

const allowedOrigins = corsOrigin
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  isProduction,
  isVercel,
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || "",
  corsOrigin,
  allowedOrigins,
  hasSessionSecret,
  missingProdEnv,
  sessionSecret: isProduction
    ? process.env.SESSION_SECRET?.trim() || ""
    : process.env.SESSION_SECRET || "dev-only-session-secret-change-in-production",
  cookieName: process.env.COOKIE_NAME || "autospare_session",
  cookieSecure,
  cookieSameSite,
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 24),
};
