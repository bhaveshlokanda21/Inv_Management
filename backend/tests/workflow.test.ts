import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import EmbeddedPostgres from "embedded-postgres";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_PORT = 55433;
const DB_DIR = path.resolve(__dirname, "../.test-pgdata");
const TEST_DB_URL = `postgresql://postgres:postgres@127.0.0.1:${TEST_PORT}/autospare_test?schema=public`;

let pg: EmbeddedPostgres;
let app: ReturnType<typeof import("../src/app").createApp>;
let prisma: typeof import("../src/db/prisma").prisma;

async function loginAs(email: string, password: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ email, password });
  expect(res.status).toBe(200);
  return agent;
}

describe("Automobile Spare Parts Inventory System — End-to-End Integration Tests", () => {
  beforeAll(async () => {
    fs.rmSync(DB_DIR, { recursive: true, force: true });

    pg = new EmbeddedPostgres({
      databaseDir: DB_DIR,
      user: "postgres",
      password: "postgres",
      port: TEST_PORT,
      persistent: false,
      initdbFlags: ["--encoding=UTF8", "--locale=C"],
      onLog: () => undefined,
    });

    await pg.initialise();
    await pg.start();
    await pg.createDatabase("autospare_test");

    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.DATABASE_URL_UNPOOLED = TEST_DB_URL;
    process.env.NODE_ENV = "test";
    process.env.SESSION_SECRET = "test-session-secret-for-integration-suite-123456";

    // Run real Prisma PostgreSQL migrations against embedded Postgres
    execSync("npx prisma migrate deploy --schema=../database/prisma/schema.prisma", {
      cwd: path.resolve(__dirname, ".."),
      env: { ...process.env, DATABASE_URL: TEST_DB_URL },
      stdio: "pipe",
    });

    const prismaMod = await import("../src/db/prisma");
    prisma = prismaMod.prisma;

    const seedMod = await import("../../database/prisma/seed");
    await seedMod.seedDatabase(prisma);

    const appMod = await import("../src/app");
    app = appMod.createApp();
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.$disconnect();
    }
    if (pg) {
      await pg.stop();
    }
    fs.rmSync(DB_DIR, { recursive: true, force: true });
  });

  it("14. Enforces authentication and role-based authorization (EMPLOYEE restricted from admin/manager actions)", async () => {
    const unauth = await request(app).get("/api/products");
    expect(unauth.status).toBe(401);

    const employeeAgent = await loginAs("employee@autospare.local", "Employee@123");
    const managerAgent = await loginAs("manager@autospare.local", "Manager@123");

    // Employee CAN view products & inventory
    const prodList = await employeeAgent.get("/api/products");
    expect(prodList.status).toBe(200);
    expect(prodList.body.data.length).toBeGreaterThan(0);

    // Employee CANNOT create products, locations, adjust stock, or access /api/users
    const catId = prodList.body.data[0].categoryId;
    const empCreateProd = await employeeAgent.post("/api/products").send({
      sku: "EMP-FAIL-01",
      name: "Unauthorized Part",
      categoryId: catId,
      brand: "Test",
      purchasePrice: 100,
      sellingPrice: 150,
    });
    expect(empCreateProd.status).toBe(403);

    const empUsers = await employeeAgent.get("/api/users");
    expect(empUsers.status).toBe(403);

    // Manager CANNOT access /api/users or update system settings
    const mgrUsers = await managerAgent.get("/api/users");
    expect(mgrUsers.status).toBe(403);

    const mgrSettings = await managerAgent
      .put("/api/settings")
      .send({ allowNegativeStock: true });
    expect(mgrSettings.status).toBe(403);
  });

  it("1-4. Creates/edits products, builds hierarchical locations, blocks invalid/circular hierarchy, and assigns stock", async () => {
    const adminAgent = await loginAs("admin@autospare.local", "Admin@123");

    // Create warehouse -> row -> rack -> shelf -> drawer
    const whRes = await adminAgent.post("/api/locations").send({
      name: "Warehouse Test",
      segmentCode: "WH-T",
      type: "WAREHOUSE",
    });
    expect(whRes.status).toBe(201);
    const whId = whRes.body.data.id;

    // Invalid: creating DRAWER at root without parent
    const badRoot = await adminAgent.post("/api/locations").send({
      name: "Bad Drawer",
      segmentCode: "DRW-BAD",
      type: "DRAWER",
    });
    expect(badRoot.status).toBe(400);

    const rowRes = await adminAgent.post("/api/locations").send({
      name: "Row Z",
      segmentCode: "ROW-Z",
      type: "ROW",
      parentId: whId,
    });
    expect(rowRes.status).toBe(201);

    const drawerRes = await adminAgent.post("/api/locations").send({
      name: "Drawer 99",
      segmentCode: "DRAWER-99",
      type: "DRAWER",
      parentId: rowRes.body.data.id,
    });
    expect(drawerRes.status).toBe(201);
    expect(drawerRes.body.data.code).toBe("WH-T-ROW-Z-DRAWER-99");
    const drawerId = drawerRes.body.data.id;

    // Invalid: placing a RACK under a DRAWER (lower rank under higher rank)
    const badHierarchy = await adminAgent.post("/api/locations").send({
      name: "Invalid Rack",
      segmentCode: "RACK-BAD",
      type: "RACK",
      parentId: drawerId,
    });
    expect(badHierarchy.status).toBe(400);

    // Circular hierarchy prevention on edit
    const circularRes = await adminAgent.put(`/api/locations/${rowRes.body.data.id}`).send({
      parentId: drawerId,
    });
    expect(circularRes.status).toBe(400);

    // Create product with opening stock at Drawer 99
    const catsRes = await adminAgent.get("/api/categories");
    const catId = catsRes.body.data[0].id;

    const createProd = await adminAgent.post("/api/products").send({
      sku: "TEST-ALT-01",
      name: "120A Alternator Assembly",
      categoryId: catId,
      brand: "Denso",
      vehicleMake: "Toyota",
      vehicleModel: "Camry",
      partNumber: "DNS-ALT-120",
      purchasePrice: 5000,
      sellingPrice: 7200,
      minStockThreshold: 5,
      unit: "PCS",
      initialStock: {
        locationId: drawerId,
        quantity: 6,
      },
    });
    expect(createProd.status).toBe(201);
    const productId = createProd.body.data.id;
    expect(createProd.body.data.totalQuantity).toBe(6);

    // Edit product
    const editProd = await adminAgent.put(`/api/products/${productId}`).send({
      sellingPrice: 7500,
      minStockThreshold: 4,
    });
    expect(editProd.status).toBe(200);
    expect(Number(editProd.body.data.sellingPrice)).toBe(7500);

    // Verify product appears in location inventory
    const locInv = await adminAgent.get(`/api/locations/${drawerId}/inventory`);
    expect(locInv.status).toBe(200);
    expect(locInv.body.data.items.some((i: { product: { id: string } }) => i.product.id === productId)).toBe(true);
  });

  it("5-6. Draft/Pending purchase does NOT increase stock; receiving purchase DOES increase stock & updates weighted average cost", async () => {
    const managerAgent = await loginAs("manager@autospare.local", "Manager@123");

    const supRes = await managerAgent.get("/api/suppliers");
    const supplierId = supRes.body.data[0].id;

    const prodRes = await managerAgent.get("/api/products?search=TEST-ALT-01");
    const product = prodRes.body.data[0];
    const initialQty = product.totalQuantity; // 6

    const locRes = await managerAgent.get("/api/locations?search=WH-T-ROW-Z-DRAWER-99");
    const drawerId = locRes.body.data[0].id;

    // Create PENDING purchase for 4 units at 6000 each
    const poRes = await managerAgent.post("/api/purchases").send({
      supplierId,
      status: "PENDING",
      items: [
        {
          productId: product.id,
          quantityOrdered: 4,
          unitPrice: 6000,
          taxPercent: 18,
          defaultLocationId: drawerId,
        },
      ],
    });
    expect(poRes.status).toBe(201);
    const purchase = poRes.body.data;

    // Stock must STILL be 6!
    const beforeReceive = await managerAgent.get(`/api/products/${product.id}`);
    expect(beforeReceive.body.data.totalQuantity).toBe(initialQty);

    // Receive partial (2 units)
    const rec1 = await managerAgent.post(`/api/purchases/${purchase.id}/receive`).send({
      items: [
        {
          purchaseItemId: purchase.items[0].id,
          quantityToReceive: 2,
          locationId: drawerId,
        },
      ],
    });
    expect(rec1.status).toBe(200);
    expect(rec1.body.data.status).toBe("PARTIAL");

    // Receive remaining (2 units)
    const rec2 = await managerAgent.post(`/api/purchases/${purchase.id}/receive`).send({
      items: [
        {
          purchaseItemId: purchase.items[0].id,
          quantityToReceive: 2,
          locationId: drawerId,
        },
      ],
    });
    expect(rec2.status).toBe(200);
    expect(rec2.body.data.status).toBe("RECEIVED");

    // Stock should now be 6 + 4 = 10, weightedAvgCost = (6*5000 + 4*6000)/10 = 5400
    const afterReceive = await managerAgent.get(`/api/products/${product.id}`);
    expect(afterReceive.body.data.totalQuantity).toBe(10);
    expect(Number(afterReceive.body.data.weightedAvgCost)).toBeCloseTo(5400, 2);
  });

  it("7-9. Completes sale, decreases stock, and prevents overselling including concurrent requests", async () => {
    const employeeAgent = await loginAs("employee@autospare.local", "Employee@123");

    const prodRes = await employeeAgent.get("/api/products?search=TEST-ALT-01");
    const product = prodRes.body.data[0]; // currently 10 in WH-T-ROW-Z-DRAWER-99
    const locRes = await employeeAgent.get("/api/locations?search=WH-T-ROW-Z-DRAWER-99");
    const drawerId = locRes.body.data[0].id;

    // Attempting to sell 15 when only 10 available -> 409 Conflict
    const oversell = await employeeAgent.post("/api/sales").send({
      customerName: "Oversell Check",
      items: [{ productId: product.id, locationId: drawerId, quantity: 15, taxPercent: 18 }],
    });
    expect(oversell.status).toBe(409);

    // Sell 7 units -> 3 remaining
    const validSale = await employeeAgent.post("/api/sales").send({
      customerName: "Workshop Alpha",
      items: [{ productId: product.id, locationId: drawerId, quantity: 7, taxPercent: 18 }],
    });
    expect(validSale.status).toBe(201);

    const afterSale = await employeeAgent.get(`/api/products/${product.id}`);
    expect(afterSale.body.data.totalQuantity).toBe(3);

    // Concurrent race condition test: two simultaneous sales each requesting 2 units (only 3 left!)
    const [r1, r2] = await Promise.all([
      employeeAgent.post("/api/sales").send({
        customerName: "Concurrent Buyer 1",
        items: [{ productId: product.id, locationId: drawerId, quantity: 2 }],
      }),
      employeeAgent.post("/api/sales").send({
        customerName: "Concurrent Buyer 2",
        items: [{ productId: product.id, locationId: drawerId, quantity: 2 }],
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    // Final stock must be exactly 1 (never negative!)
    const finalProd = await employeeAgent.get(`/api/products/${product.id}`);
    expect(finalProd.body.data.totalQuantity).toBe(1);
  });

  it("10-13. Transfers stock between bins, performs adjustments, and generates low-stock alerts & reports", async () => {
    const adminAgent = await loginAs("admin@autospare.local", "Admin@123");

    const prodRes = await adminAgent.get("/api/products?search=TEST-ALT-01");
    const product = prodRes.body.data[0]; // 1 unit in WH-T-ROW-Z-DRAWER-99, minStockThreshold=4 (Low Stock!)

    const srcLocRes = await adminAgent.get("/api/locations?search=WH-T-ROW-Z-DRAWER-99");
    const srcDrawerId = srcLocRes.body.data[0].id;

    const destLocRes = await adminAgent.get("/api/locations?search=WH-A-ROW-A-RACK-01-SHELF-01-DRAWER-01");
    const destDrawerId = destLocRes.body.data[0].id;

    // Adjustment +3 at srcDrawer -> total becomes 4
    const adjRes = await adminAgent.post("/api/inventory/adjustments").send({
      productId: product.id,
      locationId: srcDrawerId,
      quantityDelta: 3,
      reason: "FOUND",
      notes: "Found 3 units during bin audit",
    });
    expect(adjRes.status).toBe(201);
    expect(adjRes.body.data.product.totalQuantity).toBe(4);

    // Transfer 2 units from srcDrawer to destDrawer
    const trfRes = await adminAgent.post("/api/inventory/transfers").send({
      productId: product.id,
      sourceLocationId: srcDrawerId,
      destinationLocationId: destDrawerId,
      quantity: 2,
      notes: "Rebalancing across warehouses",
    });
    expect(trfRes.status).toBe(201);
    expect(trfRes.body.data.product.totalQuantity).toBe(4);

    // Dashboard & Low-stock report
    const dashRes = await adminAgent.get("/api/dashboard");
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.summary.totalProducts).toBeGreaterThan(0);
    expect(
      dashRes.body.data.lowStockAlerts.some((a: { sku: string }) => a.sku === "TEST-ALT-01")
    ).toBe(true);

    const lowReport = await adminAgent.get("/api/reports/low-stock");
    expect(lowReport.status).toBe(200);
    expect(
      lowReport.body.data.items.some((i: { sku: string }) => i.sku === "TEST-ALT-01")
    ).toBe(true);

    const csvReport = await adminAgent.get("/api/reports/inventory?format=csv");
    expect(csvReport.status).toBe(200);
    expect(csvReport.headers["content-type"]).toContain("text/csv");
    expect(csvReport.text).toContain("TEST-ALT-01");
  });

  it("15. Handles CSV import/export, concurrent sales number generation, and archive protections", async () => {
    const adminAgent = await loginAs("admin@autospare.local", "Admin@123");

    // 1. CSV Import & Export
    const csvPayload =
      "sku,name,category,brand,partNumber,purchasePrice,sellingPrice,minStockThreshold,unit\n" +
      "CSV-PART-01,CSV Imported Ignition Coil,Filters,Bosch,BSH-CSV-01,750,1150,5,PCS\n";
    const importRes = await adminAgent
      .post("/api/products/import")
      .send({ csvContent: csvPayload });
    expect(importRes.status).toBe(201);
    expect(importRes.body.data.created).toBe(1);

    const exportRes = await adminAgent.get("/api/products/export?search=CSV-PART-01");
    expect(exportRes.status).toBe(200);
    expect(exportRes.text).toContain("CSV-PART-01");

    // 2. Concurrent sales on DIFFERENT products must generate unique sequential salesNumbers
    const [p1Res, p2Res] = await Promise.all([
      adminAgent.get("/api/products?search=BP-001"),
      adminAgent.get("/api/products?search=OF-118"),
    ]);
    const bp = p1Res.body.data[0];
    const of = p2Res.body.data[0];

    const [cSale1, cSale2] = await Promise.all([
      adminAgent.post("/api/sales").send({
        customerName: "Parallel Workshop 1",
        items: [{ productId: bp.id, locationId: bp.inventories[0].location.id, quantity: 1 }],
      }),
      adminAgent.post("/api/sales").send({
        customerName: "Parallel Workshop 2",
        items: [{ productId: of.id, locationId: of.inventories[0].location.id, quantity: 1 }],
      }),
    ]);
    expect(cSale1.status).toBe(201);
    expect(cSale2.status).toBe(201);
    expect(cSale1.body.data.salesNumber).not.toBe(cSale2.body.data.salesNumber);

    // 3. Cannot archive a location that currently holds stock
    const archiveLoc = await adminAgent.patch(
      `/api/locations/${bp.inventories[0].location.id}/archive`
    );
    expect(archiveLoc.status).toBe(409);

    // 4. Cannot sell an archived product
    const importedProd = await adminAgent.get("/api/products?search=CSV-PART-01");
    const csvProdId = importedProd.body.data[0].id;
    const archProd = await adminAgent.patch(`/api/products/${csvProdId}/archive`);
    expect(archProd.status).toBe(200);

    const sellArchived = await adminAgent.post("/api/sales").send({
      items: [{ productId: csvProdId, locationId: bp.inventories[0].location.id, quantity: 1 }],
    });
    expect(sellArchived.status).toBe(400);
  });
});
