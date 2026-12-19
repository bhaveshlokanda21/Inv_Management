"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowRightLeft,
  ArrowUpRight,
  Boxes,
  IndianRupee,
  Package,
  PackageX,
  Plus,
  Truck,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";

interface DashboardData {
  summary: {
    totalProducts: number;
    totalStockUnits: number;
    totalInventoryValue: number;
    lowStockCount: number;
    outOfStockCount: number;
    totalSuppliers: number;
  };
  stockOverview: Array<{
    categoryId: string;
    categoryName: string;
    productCount: number;
    totalUnits: number;
    totalValue: number;
  }>;
  recentActivities: Array<{
    id: string;
    movementType: string;
    quantity: number;
    quantityDelta: number;
    referenceNumber: string | null;
    createdAt: string;
    product: { id: string; sku: string; name: string; unit: string };
    sourceLocation: { code: string } | null;
    destinationLocation: { code: string } | null;
    performedBy: { name: string };
  }>;
  lowStockAlerts: Array<{
    id: string;
    sku: string;
    name: string;
    brand: string;
    totalQuantity: number;
    minStockThreshold: number;
    unit: string;
    categoryName: string;
    locations: Array<{ code: string; quantity: number }>;
  }>;
  movementChart: Array<{
    date: string;
    stockIn: number;
    stockOut: number;
    transfers: number;
  }>;
  topProducts: {
    byStock: Array<{
      id: string;
      sku: string;
      name: string;
      brand: string;
      totalQuantity: number;
      unit: string;
      sellingPrice: number;
    }>;
    bySales: Array<{
      id: string;
      sku: string;
      name: string;
      brand: string;
      unitsSold: number;
      revenue: number;
      currentStock: number;
    }>;
  };
  recentTransactions: {
    purchases: Array<{
      id: string;
      purchaseNumber: string;
      purchaseDate: string;
      status: string;
      totalAmount: string;
      supplier: { name: string };
    }>;
    sales: Array<{
      id: string;
      salesNumber: string;
      saleDate: string;
      customerName: string | null;
      paymentStatus: string;
      totalAmount: string;
    }>;
  };
}

export default function DashboardPage() {
  const { settings, canManage } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const currency = settings?.currencySymbol || "₹";

  useEffect(() => {
    setLoading(true);
    apiRequest<DashboardData>("/dashboard")
      .then((res) => {
        setData(res.data);
        setError(null);
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-56 animate-pulse rounded bg-slate-200" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white" />
          <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        Failed to load dashboard data: {error}
      </div>
    );
  }

  const kpis = [
    {
      label: "Total Products",
      value: data.summary.totalProducts.toLocaleString(),
      icon: Package,
      href: "/products",
      tone: "text-slate-700 bg-slate-100",
    },
    {
      label: "Total Stock Units",
      value: data.summary.totalStockUnits.toLocaleString(),
      icon: Boxes,
      href: "/inventory",
      tone: "text-blue-700 bg-blue-50",
    },
    {
      label: "Inventory Value",
      value: formatMoney(data.summary.totalInventoryValue, currency),
      icon: IndianRupee,
      href: "/reports?tab=inventory",
      tone: "text-emerald-700 bg-emerald-50",
    },
    {
      label: "Low Stock Parts",
      value: data.summary.lowStockCount.toLocaleString(),
      icon: AlertTriangle,
      href: "/reports?tab=low-stock",
      tone: "text-amber-700 bg-amber-50",
    },
    {
      label: "Out of Stock",
      value: data.summary.outOfStockCount.toLocaleString(),
      icon: PackageX,
      href: "/reports?tab=out-of-stock",
      tone: "text-red-700 bg-red-50",
    },
    {
      label: "Active Suppliers",
      value: data.summary.totalSuppliers.toLocaleString(),
      icon: Truck,
      href: "/suppliers",
      tone: "text-slate-700 bg-slate-100",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header + Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Inventory Dashboard</h1>
          <p className="text-sm text-slate-500">
            Live stock levels, warehouse distribution, and recent activity
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/sales/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            New Sale
          </Link>
          {canManage && (
            <Link
              href="/purchases/new"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" />
              New Purchase
            </Link>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Link
              key={kpi.label}
              href={kpi.href}
              className="group rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition-colors hover:border-slate-300"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{kpi.label}</span>
                <span className={`rounded-lg p-1.5 ${kpi.tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2.5 text-xl font-semibold tracking-tight text-slate-900">
                {kpi.value}
              </p>
            </Link>
          );
        })}
      </div>

      {/* Analytics Chart + Category Stock Overview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Stock Movement Analytics (Last 14 Days)
              </h2>
              <p className="text-xs text-slate-500">
                Units received, sold, and transferred across warehouse bins
              </p>
            </div>
            <Link
              href="/inventory?tab=movements"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Full Ledger <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.movementChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  tickFormatter={(v) => String(v).slice(5)}
                />
                <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 8,
                    borderColor: "#e2e8f0",
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="stockIn" name="Stock In" fill="#0f766e" radius={[4, 4, 0, 0]} />
                <Bar dataKey="stockOut" name="Stock Out" fill="#334155" radius={[4, 4, 0, 0]} />
                <Bar dataKey="transfers" name="Transfers" fill="#94a3b8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Stock Overview by Category */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Stock Overview</h2>
              <p className="text-xs text-slate-500">Inventory distribution by category</p>
            </div>
            <Link
              href="/categories"
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Categories
            </Link>
          </div>
          <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
            {data.stockOverview.map((cat) => (
              <div
                key={cat.categoryId}
                className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-slate-800">
                    {cat.categoryName}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {cat.productCount} SKUs • {cat.totalUnits} units
                  </p>
                </div>
                <span className="shrink-0 text-xs font-semibold text-slate-900">
                  {formatMoney(cat.totalValue, currency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Low Stock Alerts + Recent Activities */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Low & Out-of-Stock Alerts</h2>
              <p className="text-xs text-slate-500">
                Parts at or below minimum stock threshold
              </p>
            </div>
            <Link
              href="/reports?tab=low-stock"
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              View All
            </Link>
          </div>
          {data.lowStockAlerts.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No parts are currently below minimum threshold.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.lowStockAlerts.slice(0, 6).map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link
                      href={`/products/${item.id}`}
                      className="block truncate text-sm font-medium text-slate-900 hover:underline"
                    >
                      {item.name}
                    </Link>
                    <p className="text-xs text-slate-500">
                      <span className="font-mono">{item.sku}</span> • {item.brand}
                      {item.locations.length > 0
                        ? ` • ${item.locations.map((l) => l.code).join(", ")}`
                        : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${
                        item.totalQuantity <= 0
                          ? "border-red-200 bg-red-50 text-red-700"
                          : "border-amber-200 bg-amber-50 text-amber-700"
                      }`}
                    >
                      {item.totalQuantity} / {item.minStockThreshold} {item.unit}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Recent Stock Activities</h2>
              <p className="text-xs text-slate-500">
                Latest purchases, sales, adjustments, and bin transfers
              </p>
            </div>
            <Link
              href="/inventory?tab=movements"
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              History
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {data.recentActivities.slice(0, 6).map((act) => {
              const isTransfer = act.movementType === "TRANSFER";
              const isPositive = act.quantityDelta > 0;
              return (
                <div key={act.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`mt-0.5 rounded-lg p-1.5 ${
                        isTransfer
                          ? "bg-slate-100 text-slate-600"
                          : isPositive
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-red-50 text-red-700"
                      }`}
                    >
                      {isTransfer ? (
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                      ) : isPositive ? (
                        <ArrowDownRight className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-slate-900">
                        {act.product.name}{" "}
                        <span className="font-mono text-slate-500">({act.product.sku})</span>
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {act.movementType.replace("_", " ")} •{" "}
                        {act.sourceLocation?.code || "—"} → {act.destinationLocation?.code || "—"} •{" "}
                        {act.performedBy.name}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p
                      className={`text-xs font-semibold ${
                        isTransfer
                          ? "text-slate-700"
                          : isPositive
                          ? "text-emerald-700"
                          : "text-red-700"
                      }`}
                    >
                      {isTransfer
                        ? `${act.quantity} ${act.product.unit}`
                        : `${isPositive ? "+" : ""}${act.quantityDelta} ${act.product.unit}`}
                    </p>
                    <p className="text-[10px] text-slate-400">{formatDateTime(act.createdAt)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Top Products & Recent Transactions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Top Products</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Highest Stock
              </p>
              <div className="space-y-2">
                {data.topProducts.byStock.map((p) => (
                  <Link
                    key={p.id}
                    href={`/products/${p.id}`}
                    className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-slate-900">{p.name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{p.sku}</p>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-slate-800">
                      {p.totalQuantity} {p.unit}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Most Sold
              </p>
              <div className="space-y-2">
                {data.topProducts.bySales.length === 0 ? (
                  <p className="text-xs text-slate-400">No sales recorded yet.</p>
                ) : (
                  data.topProducts.bySales.map((p) => (
                    <Link
                      key={p.id}
                      href={`/products/${p.id}`}
                      className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-slate-900">{p.name}</p>
                        <p className="font-mono text-[11px] text-slate-500">{p.sku}</p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-emerald-700">
                        {p.unitsSold} sold
                      </span>
                    </Link>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Recent Transactions</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Latest Sales
                </p>
                <Link href="/sales" className="text-[11px] font-medium text-slate-600 hover:underline">
                  All Sales
                </Link>
              </div>
              <div className="space-y-2">
                {data.recentTransactions.sales.map((s) => (
                  <Link
                    key={s.id}
                    href={`/sales/${s.id}`}
                    className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-medium text-slate-900">
                        {s.salesNumber}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {s.customerName || "Walk-in"} • {formatDate(s.saleDate)}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-slate-900">
                      {formatMoney(s.totalAmount, currency)}
                    </span>
                  </Link>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Latest Purchases
                </p>
                <Link
                  href="/purchases"
                  className="text-[11px] font-medium text-slate-600 hover:underline"
                >
                  All POs
                </Link>
              </div>
              <div className="space-y-2">
                {data.recentTransactions.purchases.map((p) => (
                  <Link
                    key={p.id}
                    href={`/purchases/${p.id}`}
                    className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-medium text-slate-900">
                        {p.purchaseNumber}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {p.supplier.name} • {p.status}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-slate-900">
                      {formatMoney(p.totalAmount, currency)}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
