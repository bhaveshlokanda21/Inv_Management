import dotenv from "dotenv";
import path from "path";

// Load root .env.local (Neon) and .env first if present, then backend .env
dotenv.config({ path: path.resolve(process.cwd(), "../.env.local") });
dotenv.config({ path: path.resolve(process.cwd(), "../.env") });
dotenv.config();

const isProduction = process.env.NODE_ENV === "production";

if (isProduction && !process.env.SESSION_SECRET) {
  throw new Error("SESSION_SECRET must be set in production");
}

type SameSiteMode = "lax" | "strict" | "none";
const rawSameSite = (process.env.COOKIE_SAME_SITE || "lax").toLowerCase();
const cookieSameSite: SameSiteMode =
  rawSameSite === "none" || rawSameSite === "strict" || rawSameSite === "lax"
    ? rawSameSite
    : "lax";

const cookieSecure =
  process.env.COOKIE_SECURE === "true" || cookieSameSite === "none";

const corsOrigin =
  process.env.CORS_ORIGIN || "http://localhost:3000,http://127.0.0.1:3000";
const allowedOrigins = corsOrigin
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  isProduction,
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || "",
  corsOrigin,
  allowedOrigins,
  sessionSecret: process.env.SESSION_SECRET || "dev-only-session-secret-change-in-production",
  cookieName: process.env.COOKIE_NAME || "autospare_session",
  cookieSecure,
  cookieSameSite,
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 24),
};
