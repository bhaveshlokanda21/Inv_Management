import { Router } from "express";
import { MovementType, Prisma, RecordStatus } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { authenticate } from "../../middleware/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { roundMoney, toDecimal } from "../../utils/money";

const router = Router();
router.use(authenticate);

router.get(
  "/",
  asyncHandler(async (_req, res) => {
    const [activeProducts, totalSuppliers, recentMovements, recentPurchases, recentSales] =
      await Promise.all([
        prisma.product.findMany({
          where: { status: RecordStatus.ACTIVE },
          include: {
            category: { select: { id: true, name: true } },
            inventories: {
              where: { quantity: { gt: 0 } },
              include: { location: { select: { id: true, code: true, path: true } } },
            },
          },
        }),
        prisma.supplier.count({ where: { status: RecordStatus.ACTIVE } }),
        prisma.stockMovement.findMany({
          take: 12,
          orderBy: { createdAt: "desc" },
          include: {
            product: { select: { id: true, sku: true, name: true, unit: true } },
            sourceLocation: { select: { id: true, code: true } },
            destinationLocation: { select: { id: true, code: true } },
            performedBy: { select: { id: true, name: true } },
          },
        }),
        prisma.purchase.findMany({
          take: 5,
          orderBy: { purchaseDate: "desc" },
          include: { supplier: { select: { id: true, name: true } } },
        }),
        prisma.sale.findMany({
          take: 5,
          orderBy: { saleDate: "desc" },
          include: { createdBy: { select: { id: true, name: true } } },
        }),
      ]);

    let totalStockUnits = 0;
    let totalInventoryValue = new Prisma.Decimal(0);
    let lowStockCount = 0;
    let outOfStockCount = 0;

    const categoryMap = new Map<
      string,
      { categoryId: string; categoryName: string; productCount: number; totalUnits: number; totalValue: Prisma.Decimal }
    >();

    const lowStockAlerts: Array<{
      id: string;
      sku: string;
      name: string;
      brand: string;
      totalQuantity: number;
      minStockThreshold: number;
      unit: string;
      categoryName: string;
      locations: Array<{ code: string; quantity: number }>;
    }> = [];

    for (const p of activeProducts) {
      totalStockUnits += p.totalQuantity;
      const value = toDecimal(p.weightedAvgCost).mul(Math.max(0, p.totalQuantity));
      totalInventoryValue = totalInventoryValue.add(value);

      if (p.totalQuantity <= 0) {
        outOfStockCount++;
      } else if (p.totalQuantity <= p.minStockThreshold) {
        lowStockCount++;
      }

      if (p.totalQuantity <= p.minStockThreshold) {
        lowStockAlerts.push({
          id: p.id,
          sku: p.sku,
          name: p.name,
          brand: p.brand,
          totalQuantity: p.totalQuantity,
          minStockThreshold: p.minStockThreshold,
          unit: p.unit,
          categoryName: p.category.name,
          locations: p.inventories.map((i) => ({ code: i.location.code, quantity: i.quantity })),
        });
      }

      const catEntry = categoryMap.get(p.categoryId) || {
        categoryId: p.categoryId,
        categoryName: p.category.name,
        productCount: 0,
        totalUnits: 0,
        totalValue: new Prisma.Decimal(0),
      };
      catEntry.productCount += 1;
      catEntry.totalUnits += p.totalQuantity;
      catEntry.totalValue = catEntry.totalValue.add(value);
      categoryMap.set(p.categoryId, catEntry);
    }

    lowStockAlerts.sort((a, b) => a.totalQuantity - b.totalQuantity);

    const stockOverview = Array.from(categoryMap.values())
      .map((c) => ({
        ...c,
        totalValue: Number(roundMoney(c.totalValue)),
      }))
      .sort((a, b) => b.totalUnits - a.totalUnits);

    // 14-day movement timeline from real StockMovements
    const sinceDate = new Date();
    sinceDate.setDate(sinceDate.getDate() - 13);
    sinceDate.setHours(0, 0, 0, 0);

    const movementRows = await prisma.stockMovement.findMany({
      where: { createdAt: { gte: sinceDate } },
      select: { movementType: true, quantity: true, quantityDelta: true, createdAt: true },
    });

    const dailyMap = new Map<string, { date: string; stockIn: number; stockOut: number; transfers: number }>();
    for (let i = 0; i < 14; i++) {
      const d = new Date(sinceDate);
      d.setDate(sinceDate.getDate() + i);
      const key = d.toISOString().slice(0, 10);
      dailyMap.set(key, { date: key, stockIn: 0, stockOut: 0, transfers: 0 });
    }

    for (const m of movementRows) {
      const key = m.createdAt.toISOString().slice(0, 10);
      const bucket = dailyMap.get(key);
      if (!bucket) continue;
      if (m.movementType === MovementType.TRANSFER) {
        bucket.transfers += m.quantity;
      } else if (m.quantityDelta > 0) {
        bucket.stockIn += m.quantityDelta;
      } else if (m.quantityDelta < 0) {
        bucket.stockOut += Math.abs(m.quantityDelta);
      }
    }

    // Top products by stock & by sales quantity
    const topByStock = [...activeProducts]
      .sort((a, b) => b.totalQuantity - a.totalQuantity)
      .slice(0, 5)
      .map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        brand: p.brand,
        totalQuantity: p.totalQuantity,
        unit: p.unit,
        sellingPrice: Number(p.sellingPrice),
      }));

    const topSoldAgg = await prisma.saleItem.groupBy({
      by: ["productId"],
      _sum: { quantity: true, lineTotal: true },
      orderBy: { _sum: { quantity: "desc" } },
      take: 5,
    });

    const soldProductMap = new Map(activeProducts.map((p) => [p.id, p]));
    const topSelling = topSoldAgg
      .map((row) => {
        const prod = soldProductMap.get(row.productId);
        if (!prod) return null;
        return {
          id: prod.id,
          sku: prod.sku,
          name: prod.name,
          brand: prod.brand,
          unitsSold: row._sum.quantity || 0,
          revenue: Number(roundMoney(row._sum.lineTotal || 0)),
          currentStock: prod.totalQuantity,
        };
      })
      .filter(Boolean);

    return res.json({
      success: true,
      data: {
        summary: {
          totalProducts: activeProducts.length,
          totalStockUnits,
          totalInventoryValue: Number(roundMoney(totalInventoryValue)),
          lowStockCount,
          outOfStockCount,
          totalSuppliers,
        },
        stockOverview,
        recentActivities: recentMovements,
        lowStockAlerts: lowStockAlerts.slice(0, 15),
        movementChart: Array.from(dailyMap.values()),
        topProducts: {
          byStock: topByStock,
          bySales: topSelling,
        },
        recentTransactions: {
          purchases: recentPurchases,
          sales: recentSales,
        },
      },
    });
  })
);

export default router;
