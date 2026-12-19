# AutoSpare Backend — Vercel Deployment Guide

This guide explains how to deploy the standalone Express.js + Prisma backend (`backend/`) on **Vercel** with **Neon PostgreSQL**.

## 1. Vercel Project Settings

When importing this repository into Vercel as a standalone backend project:

- **Framework Preset**: `Express`
- **Root Directory**: `backend`
  - Keep **Include source files outside of the Root Directory** **enabled** (Vercel default) so `prisma generate` can read `../database/prisma/schema.prisma`.
- **Install Command**: Default (`npm install`)
- **Build Command**: `npm run vercel-build` (runs `prisma generate --schema=../database/prisma/schema.prisma && tsc`; `postinstall` also runs `prisma generate` automatically on Vercel/CI)
- **Output Directory**: Leave **blank** (Vercel's Express preset bundles `src/index.ts` directly)
- **`vercel.json`**: Not needed (the Express preset routes all requests to `src/index.ts` via `export default app`)

## 2. Environment Variables (`backend/.env.vercel.example`)

Import `backend/.env.vercel.example` (or your filled git-ignored `backend/.env.vercel.local`) in **Vercel Dashboard → Project Settings → Environment Variables**, and replace every placeholder:

| Variable | Required | Description & Where to Obtain |
| --- | --- | --- |
| `NODE_ENV` | Yes | Already set to `production` (Vercel also sets this automatically). |
| `DATABASE_URL` | Yes | **Pooled** Neon PostgreSQL connection string (hostname contains `-pooler`). Obtain from **Neon Console → Connection Details → Pooled connection**. Used at runtime by Prisma Client. |
| `DATABASE_URL_UNPOOLED` | Yes (for migrations) | **Direct (unpooled)** Neon PostgreSQL connection string (hostname without `-pooler`). Obtain from **Neon Console → Connection Details → Direct connection**. Referenced by `directUrl` in `database/prisma/schema.prisma`. |
| `SESSION_SECRET` | Yes | 64-character random hex secret used to HMAC-SHA256 hash HTTP-only session tokens. A cryptographically secure secret was pre-generated locally in your git-ignored `backend/.env.vercel.local` file (or generate one with `openssl rand -hex 32`). |
| `CORS_ORIGIN` | Yes | Exact HTTPS origin of your deployed Next.js frontend (no trailing slash), e.g. `https://your-frontend.vercel.app`. Supports comma-separated values if you have multiple domains. Used by both CORS and CSRF origin/referer validation. |
| `COOKIE_SECURE` | Yes | Must be `true` in production HTTPS so browsers accept secure session cookies. |
| `COOKIE_SAME_SITE` | Yes | Set to `none` when the Next.js frontend and Express backend are hosted on separate domains (such as separate `*.vercel.app` projects). Use `lax` only if both share the same root site. |
| `COOKIE_NAME` | Optional | Name of the HTTP-only session cookie (defaults to `autospare_session`). |
| `SESSION_TTL_HOURS` | Optional | Session expiration duration in hours (defaults to `24`). |

> `PORT` is only used when running locally (`npm run dev` / `npm start`) and is ignored on Vercel (`process.env.VERCEL` skips `app.listen()`).

## 3. Database Migrations (Neon)

Apply Prisma migrations before or alongside deployment from your local machine or CI (using `DATABASE_URL_UNPOOLED`):

```bash
npm run db:deploy
```

To bootstrap a clean production database with only the initial `ADMIN` account and default shop settings (no demo data):

```bash
npm run db:bootstrap
```
