import { Router, Response } from "express";
import { MovementType, Prisma, RecordStatus } from "@prisma/client";
import { stringify as stringifyCsv } from "csv-stringify/sync";
import { prisma } from "../../db/prisma";
import { authenticate } from "../../middleware/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { roundMoney, toDecimal } from "../../utils/money";

const router = Router();
router.use(authenticate);

function sendCsvOrJson(
  res: Response,
  format: unknown,
  filename: string,
  csvRows: Record<string, unknown>[],
  jsonPayload: unknown
) {
  if (format === "csv") {
    const csv = stringifyCsv(csvRows, { header: true });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.send(csv);
  }
  return res.json({ success: true, data: jsonPayload });
}

function parseDateFilter(query: Record<string, unknown>) {
  const startDate = typeof query.startDate === "string" ? query.startDate.trim() : "";
  const endDate = typeof query.endDate === "string" ? query.endDate.trim() : "";
  if (!startDate && !endDate) return undefined;
  return {
    ...(startDate ? { gte: new Date(startDate) } : {}),
    ...(endDate ? { lte: new Date(`${endDate}T23:59:59.999Z`) } : {}),
  };
}

// 1 & 4. Current Stock & Inventory Valuation Report (Weighted Average Cost)
router.get(
  "/inventory",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const categoryId = typeof query.categoryId === "string" ? query.categoryId.trim() : "";
    const locationId = typeof query.locationId === "string" ? query.locationId.trim() : "";

    const products = await prisma.product.findMany({
      where: {
        status: RecordStatus.ACTIVE,
        ...(categoryId ? { categoryId } : {}),
        ...(locationId ? { inventories: { some: { locationId, quantity: { gt: 0 } } } } : {}),
      },
      include: {
        category: { select: { id: true, name: true } },
        inventories: {
          where: { quantity: { gt: 0 }, ...(locationId ? { locationId } : {}) },
          include: { location: { select: { code: true, path: true } } },
        },
      },
      orderBy: { name: "asc" },
    });

    let totalUnits = 0;
    let totalCostValuation = new Prisma.Decimal(0);
    let totalRetailValuation = new Prisma.Decimal(0);

    const rows = products.map((p) => {
      const qty = locationId
        ? p.inventories.reduce((s, i) => s + i.quantity, 0)
        : p.totalQuantity;
      const wac = toDecimal(p.weightedAvgCost);
      const sp = toDecimal(p.sellingPrice);
      const costVal = roundMoney(wac.mul(Math.max(0, qty)));
      const retailVal = roundMoney(sp.mul(Math.max(0, qty)));

      totalUnits += qty;
      totalCostValuation = totalCostValuation.add(costVal);
      totalRetailValuation = totalRetailValuation.add(retailVal);

      return {
        id: p.id,
        sku: p.sku,
        name: p.name,
        brand: p.brand,
        categoryName: p.category.name,
        unit: p.unit,
        quantity: qty,
        minStockThreshold: p.minStockThreshold,
        weightedAvgCost: Number(wac.toDecimalPlaces(2)),
        sellingPrice: Number(sp),
        costValuation: Number(costVal),
        retailValuation: Number(retailVal),
        locations: p.inventories.map((i) => `${i.location.code} (${i.quantity})`).join("; "),
      };
    });

    const summary = {
      valuationMethod: "Weighted Average Cost (WAC)",
      totalSkus: rows.length,
      totalUnits,
      totalCostValuation: Number(roundMoney(totalCostValuation)),
      totalRetailValuation: Number(roundMoney(totalRetailValuation)),
    };

    return sendCsvOrJson(
      res,
      query.format,
      "inventory-valuation-report.csv",
      rows,
      { summary, items: rows }
    );
  })
);

// 2. Low Stock Report
router.get(
  "/low-stock",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const categoryId = typeof query.categoryId === "string" ? query.categoryId.trim() : "";

    const products = await prisma.product.findMany({
      where: {
        status: RecordStatus.ACTIVE,
        ...(categoryId ? { categoryId } : {}),
      },
      include: {
        category: { select: { name: true } },
        inventories: {
          where: { quantity: { gt: 0 } },
          include: { location: { select: { code: true } } },
        },
      },
      orderBy: { totalQuantity: "asc" },
    });

    const rows = products
      .filter((p) => p.totalQuantity > 0 && p.totalQuantity <= p.minStockThreshold)
      .map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        brand: p.brand,
        categoryName: p.category.name,
        currentQuantity: p.totalQuantity,
        minStockThreshold: p.minStockThreshold,
        deficit: p.minStockThreshold - p.totalQuantity,
        unit: p.unit,
        purchasePrice: Number(p.purchasePrice),
        locations: p.inventories.map((i) => `${i.location.code} (${i.quantity})`).join("; "),
      }));

    return sendCsvOrJson(res, query.format, "low-stock-report.csv", rows, {
      count: rows.length,
      items: rows,
    });
  })
);

// 3. Out of Stock Report
router.get(
  "/out-of-stock",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const categoryId = typeof query.categoryId === "string" ? query.categoryId.trim() : "";

    const products = await prisma.product.findMany({
      where: {
        status: RecordStatus.ACTIVE,
        totalQuantity: { lte: 0 },
        ...(categoryId ? { categoryId } : {}),
      },
      include: { category: { select: { name: true } } },
      orderBy: { name: "asc" },
    });

    const rows = products.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      brand: p.brand,
      categoryName: p.category.name,
      currentQuantity: p.totalQuantity,
      minStockThreshold: p.minStockThreshold,
      unit: p.unit,
      purchasePrice: Number(p.purchasePrice),
    }));

    return sendCsvOrJson(res, query.format, "out-of-stock-report.csv", rows, {
      count: rows.length,
      items: rows,
    });
  })
);

// 5. Purchase Report
router.get(
  "/purchases",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const supplierId = typeof query.supplierId === "string" ? query.supplierId.trim() : "";
    const dateFilter = parseDateFilter(query);

    const purchases = await prisma.purchase.findMany({
      where: {
        ...(supplierId ? { supplierId } : {}),
        ...(dateFilter ? { purchaseDate: dateFilter } : {}),
      },
      include: {
        supplier: { select: { name: true } },
        createdBy: { select: { name: true } },
        items: true,
      },
      orderBy: { purchaseDate: "desc" },
    });

    let totalAmount = new Prisma.Decimal(0);
    const rows = purchases.map((p) => {
      totalAmount = totalAmount.add(p.totalAmount);
      return {
        id: p.id,
        purchaseNumber: p.purchaseNumber,
        purchaseDate: p.purchaseDate.toISOString().slice(0, 10),
        supplierName: p.supplier.name,
        invoiceNumber: p.invoiceNumber || "",
        status: p.status,
        paymentStatus: p.paymentStatus,
        itemCount: p.items.length,
        subtotal: Number(p.subtotal),
        taxAmount: Number(p.taxAmount),
        totalAmount: Number(p.totalAmount),
        createdBy: p.createdBy.name,
      };
    });

    return sendCsvOrJson(res, query.format, "purchase-report.csv", rows, {
      summary: {
        totalOrders: rows.length,
        totalSpend: Number(roundMoney(totalAmount)),
      },
      items: rows,
    });
  })
);

// 6. Sales Report
router.get(
  "/sales",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const dateFilter = parseDateFilter(query);

    const sales = await prisma.sale.findMany({
      where: {
        ...(dateFilter ? { saleDate: dateFilter } : {}),
      },
      include: {
        createdBy: { select: { name: true } },
        items: true,
      },
      orderBy: { saleDate: "desc" },
    });

    let totalRevenue = new Prisma.Decimal(0);
    let totalCogs = new Prisma.Decimal(0);

    const rows = sales.map((s) => {
      const cogs = s.items.reduce(
        (sum, item) => sum.add(toDecimal(item.costPriceAtSale).mul(item.quantity)),
        new Prisma.Decimal(0)
      );
      const grossProfit = roundMoney(s.subtotal.sub(s.discountAmount).sub(cogs));
      totalRevenue = totalRevenue.add(s.totalAmount);
      totalCogs = totalCogs.add(cogs);

      return {
        id: s.id,
        salesNumber: s.salesNumber,
        saleDate: s.saleDate.toISOString().slice(0, 10),
        customerName: s.customerName || "Walk-in",
        paymentStatus: s.paymentStatus,
        itemCount: s.items.length,
        subtotal: Number(s.subtotal),
        taxAmount: Number(s.taxAmount),
        totalAmount: Number(s.totalAmount),
        cogs: Number(roundMoney(cogs)),
        grossProfit: Number(grossProfit),
        soldBy: s.createdBy.name,
      };
    });

    return sendCsvOrJson(res, query.format, "sales-report.csv", rows, {
      summary: {
        totalSales: rows.length,
        totalRevenue: Number(roundMoney(totalRevenue)),
        totalCogs: Number(roundMoney(totalCogs)),
      },
      items: rows,
    });
  })
);

// 7. Stock Movement Report
router.get(
  "/movements",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const productId = typeof query.productId === "string" ? query.productId.trim() : "";
    const locationId = typeof query.locationId === "string" ? query.locationId.trim() : "";
    const movementType = typeof query.movementType === "string" ? query.movementType.trim() : "";
    const dateFilter = parseDateFilter(query);

    const movements = await prisma.stockMovement.findMany({
      where: {
        ...(productId ? { productId } : {}),
        ...(movementType && Object.values(MovementType).includes(movementType as MovementType)
          ? { movementType: movementType as MovementType }
          : {}),
        ...(locationId
          ? { OR: [{ sourceLocationId: locationId }, { destinationLocationId: locationId }] }
          : {}),
        ...(dateFilter ? { createdAt: dateFilter } : {}),
      },
      take: 1000,
      orderBy: { createdAt: "desc" },
      include: {
        product: { select: { sku: true, name: true } },
        sourceLocation: { select: { code: true } },
        destinationLocation: { select: { code: true } },
        performedBy: { select: { name: true } },
      },
    });

    const rows = movements.map((m) => ({
      id: m.id,
      timestamp: m.createdAt.toISOString(),
      sku: m.product.sku,
      productName: m.product.name,
      movementType: m.movementType,
      quantity: m.quantity,
      quantityDelta: m.quantityDelta,
      sourceLocation: m.sourceLocation?.code || "-",
      destinationLocation: m.destinationLocation?.code || "-",
      referenceNumber: m.referenceNumber || "-",
      reason: m.adjustmentReason || "-",
      performedBy: m.performedBy.name,
      notes: m.notes || "",
    }));

    return sendCsvOrJson(res, query.format, "stock-movements-report.csv", rows, {
      count: rows.length,
      items: rows,
    });
  })
);

// 8. Supplier Purchase Report
router.get(
  "/supplier-purchases",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const dateFilter = parseDateFilter(query);

    const suppliers = await prisma.supplier.findMany({
      include: {
        purchases: {
          where: dateFilter ? { purchaseDate: dateFilter } : {},
        },
      },
      orderBy: { name: "asc" },
    });

    const rows = suppliers.map((sup) => {
      const totalOrders = sup.purchases.length;
      const receivedOrders = sup.purchases.filter((p) => p.status === "RECEIVED").length;
      const pendingOrders = sup.purchases.filter(
        (p) => p.status === "PENDING" || p.status === "PARTIAL"
      ).length;
      const totalSpend = sup.purchases.reduce(
        (sum, p) => sum.add(p.totalAmount),
        new Prisma.Decimal(0)
      );

      return {
        id: sup.id,
        supplierName: sup.name,
        contactPerson: sup.contactPerson || "-",
        phone: sup.phone,
        totalOrders,
        receivedOrders,
        pendingOrders,
        totalSpend: Number(roundMoney(totalSpend)),
      };
    });

    return sendCsvOrJson(res, query.format, "supplier-purchases-report.csv", rows, {
      items: rows,
    });
  })
);

// 9. Product Performance Report
router.get(
  "/product-performance",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const categoryId = typeof query.categoryId === "string" ? query.categoryId.trim() : "";
    const dateFilter = parseDateFilter(query);

    const products = await prisma.product.findMany({
      where: {
        status: RecordStatus.ACTIVE,
        ...(categoryId ? { categoryId } : {}),
      },
      include: {
        category: { select: { name: true } },
        saleItems: {
          where: dateFilter ? { sale: { saleDate: dateFilter } } : {},
        },
      },
    });

    const rows = products
      .map((p) => {
        const unitsSold = p.saleItems.reduce((sum, i) => sum + i.quantity, 0);
        const revenue = p.saleItems.reduce(
          (sum, i) => sum.add(toDecimal(i.unitPrice).mul(i.quantity).sub(i.discount)),
          new Prisma.Decimal(0)
        );
        const cogs = p.saleItems.reduce(
          (sum, i) => sum.add(toDecimal(i.costPriceAtSale).mul(i.quantity)),
          new Prisma.Decimal(0)
        );
        const profit = revenue.sub(cogs);

        return {
          id: p.id,
          sku: p.sku,
          name: p.name,
          brand: p.brand,
          categoryName: p.category.name,
          currentStock: p.totalQuantity,
          unitsSold,
          revenue: Number(roundMoney(revenue)),
          cogs: Number(roundMoney(cogs)),
          grossProfit: Number(roundMoney(profit)),
        };
      })
      .sort((a, b) => b.unitsSold - a.unitsSold);

    return sendCsvOrJson(res, query.format, "product-performance-report.csv", rows, {
      items: rows,
    });
  })
);

// 10. Location-wise Inventory Report
router.get(
  "/location-inventory",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const locationId = typeof query.locationId === "string" ? query.locationId.trim() : "";

    const inventories = await prisma.inventory.findMany({
      where: {
        quantity: { gt: 0 },
        ...(locationId ? { locationId } : {}),
      },
      include: {
        location: { select: { id: true, code: true, path: true, type: true } },
        product: {
          select: { id: true, sku: true, name: true, brand: true, unit: true, weightedAvgCost: true },
        },
      },
      orderBy: [{ location: { code: "asc" } }, { product: { name: "asc" } }],
    });

    const rows = inventories.map((inv) => {
      const val = roundMoney(toDecimal(inv.product.weightedAvgCost).mul(inv.quantity));
      return {
        locationCode: inv.location.code,
        locationPath: inv.location.path,
        locationType: inv.location.type,
        sku: inv.product.sku,
        productName: inv.product.name,
        brand: inv.product.brand,
        quantity: inv.quantity,
        unit: inv.product.unit,
        unitCost: Number(toDecimal(inv.product.weightedAvgCost).toDecimalPlaces(2)),
        totalValue: Number(val),
      };
    });

    return sendCsvOrJson(res, query.format, "location-inventory-report.csv", rows, {
      count: rows.length,
      items: rows,
    });
  })
);

export default router;
