# Automobile Spare Parts Inventory Management System — Architecture & Setup

## 1. System Overview

AutoSpare ERP is a full-stack inventory, warehouse bin-location, purchasing, and sales system designed for automobile spare parts businesses.

- **Frontend**: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Recharts, TanStack Table, React Hook Form + Zod, Sonner.
- **Backend**: Node.js, Express, TypeScript, Zod validation, HTTP-only cookie session auth (`bcryptjs` + HMAC-SHA256 session tokens), rate limiting, CSRF origin checks, CSV import/export.
- **Database**: PostgreSQL + Prisma ORM with `Decimal` monetary types, row-level pessimistic locking (`SELECT ... FOR UPDATE`), and an immutable `StockMovement` ledger.

## 2. Database Schema Highlights

- **Users & Sessions**: `User` (`ADMIN`, `MANAGER`, `EMPLOYEE`), DB-backed `Session` table, `AppSetting` (shop details, GST defaults, `allowNegativeStock` policy), and `AuditLog`.
- **Catalog**: `Category` (self-referencing parent/child subcategories) and `Product` (unique `sku`, nullable unique `partNumber` and `barcode`, vehicle fitment fields, `purchasePrice`, `weightedAvgCost`, `sellingPrice`, reconciled `totalQuantity`).
- **Hierarchical Locations**: Self-referencing `Location` tree (`WAREHOUSE -> ZONE -> ROW -> RACK -> SHELF -> DRAWER`) with strict parent-rank validation, circular hierarchy prevention, full materialized `code` (`WH-A-ROW-A-RACK-01-SHELF-02-DRAWER-04`) and `path`.
- **Inventory & Ledger**: `Inventory` (unique `(productId, locationId)`) and immutable `StockMovement` (`PURCHASE_IN`, `SALE_OUT`, `TRANSFER`, `ADJUSTMENT`, `RETURN_IN`, `RETURN_OUT`).
- **Transactions**: `Supplier`, `Purchase`, `PurchaseItem` (supports Draft/Pending without increasing stock, and Partial/Full Receipt updating weighted average cost & bin quantities), `Sale`, `SaleItem` (exact location deduction + cost-at-sale snapshot).

## 3. Running Locally

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL (using Docker Compose or a local PostgreSQL 16+ server):
   ```bash
   docker compose -f database/docker-compose.yml up -d
   ```
3. Install dependencies and generate Prisma client:
   ```bash
   npm install
   npm run db:generate
   ```
4. Apply migrations and seed initial data:
   ```bash
   npm run db:deploy
   npm run db:seed
   ```
5. Start both backend (`http://localhost:4000`) and frontend (`http://localhost:3000`):
   ```bash
   npm run dev
   ```
6. Run the integration test suite (uses an isolated embedded PostgreSQL instance on port `55433`):
   ```bash
   npm test
   ```
