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

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  isProduction,
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || "",
  corsOrigin: process.env.CORS_ORIGIN || "http://localhost:3000",
  sessionSecret: process.env.SESSION_SECRET || "dev-only-session-secret-change-in-production",
  cookieName: process.env.COOKIE_NAME || "autospare_session",
  cookieSecure: process.env.COOKIE_SECURE === "true",
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 24),
};
