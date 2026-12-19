"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { apiRequest, downloadCsv } from "@/lib/api";
import { formatMoney } from "@/lib/format";

type ReportTab =
  | "inventory"
  | "low-stock"
  | "out-of-stock"
  | "purchases"
  | "sales"
  | "movements"
  | "supplier-purchases"
  | "product-performance"
  | "location-inventory";

const REPORT_TABS: Array<{ id: ReportTab; label: string; endpoint: string }> = [
  { id: "inventory", label: "Current Stock & Valuation", endpoint: "/reports/inventory" },
  { id: "low-stock", label: "Low Stock", endpoint: "/reports/low-stock" },
  { id: "out-of-stock", label: "Out of Stock", endpoint: "/reports/out-of-stock" },
  { id: "purchases", label: "Purchases", endpoint: "/reports/purchases" },
  { id: "sales", label: "Sales & Profit", endpoint: "/reports/sales" },
  { id: "movements", label: "Stock Movements", endpoint: "/reports/movements" },
  { id: "supplier-purchases", label: "Supplier Purchases", endpoint: "/reports/supplier-purchases" },
  { id: "product-performance", label: "Product Performance", endpoint: "/reports/product-performance" },
  { id: "location-inventory", label: "Location-wise Inventory", endpoint: "/reports/location-inventory" },
];

export default function ReportsPage() {
  const { settings } = useAuth();
  const currency = settings?.currencySymbol || "₹";

  const [tab, setTab] = useState<ReportTab>("inventory");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [locationId, setLocationId] = useState("");

  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [locations, setLocations] = useState<Array<{ id: string; code: string }>>([]);

  const [reportData, setReportData] = useState<{
    summary?: Record<string, string | number>;
    items: Array<Record<string, unknown>>;
  }>({ items: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const paramTab = new URLSearchParams(window.location.search).get("tab") as ReportTab | null;
      if (paramTab && REPORT_TABS.some((t) => t.id === paramTab)) {
        setTab(paramTab);
      }
    }
    Promise.all([
      apiRequest<Array<{ id: string; name: string }>>("/categories"),
      apiRequest<Array<{ id: string; name: string }>>("/suppliers?limit=100"),
      apiRequest<Array<{ id: string; code: string }>>("/locations"),
    ])
      .then(([catRes, supRes, locRes]) => {
        setCategories(catRes.data);
        setSuppliers(supRes.data);
        setLocations(locRes.data);
      })
      .catch(() => undefined);
  }, []);

  const buildQuery = useCallback(() => {
    const params = new URLSearchParams();
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    if (categoryId) params.set("categoryId", categoryId);
    if (supplierId) params.set("supplierId", supplierId);
    if (locationId) params.set("locationId", locationId);
    return params;
  }, [startDate, endDate, categoryId, supplierId, locationId]);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const def = REPORT_TABS.find((t) => t.id === tab)!;
      const q = buildQuery().toString();
      const res = await apiRequest<{
        summary?: Record<string, string | number>;
        items: Array<Record<string, unknown>>;
      }>(`${def.endpoint}${q ? `?${q}` : ""}`);
      setReportData(res.data);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [tab, buildQuery]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const handleExport = async () => {
    try {
      const def = REPORT_TABS.find((t) => t.id === tab)!;
      const params = buildQuery();
      params.set("format", "csv");
      await downloadCsv(`${def.endpoint}?${params.toString()}`, `${tab}-report.csv`);
      toast.success("CSV report exported");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const items = reportData.items || [];
  const columns =
    items.length > 0 ? Object.keys(items[0]).filter((k) => k !== "id") : [];

  const formatCell = (key: string, val: unknown) => {
    if (val === null || val === undefined || val === "") return "—";
    if (
      typeof val === "number" &&
      /(price|cost|valuation|value|amount|revenue|cogs|profit|spend|subtotal)/i.test(key)
    ) {
      return formatMoney(val, currency);
    }
    return String(val);
  };

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Reports & Analytics</h1>
          <p className="text-sm text-slate-500">
            Live database reports with Weighted Average Cost (WAC) valuation, CSV export, and print support
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" />
            Print
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="no-print flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-xs">
        {REPORT_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === t.id
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="no-print grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-5">
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          title="Start Date"
        />
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          title="End Date"
        />
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={supplierId}
          onChange={(e) => setSupplierId(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Suppliers</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={locationId}
          onChange={(e) => setLocationId(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Locations</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.code}
            </option>
          ))}
        </select>
      </div>

      {/* Summary Banner */}
      {reportData.summary && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {Object.entries(reportData.summary).map(([key, val]) => (
            <div key={key} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                {key.replace(/([A-Z])/g, " $1")}
              </p>
              <p className="mt-1 text-base font-semibold text-slate-900">
                {formatCell(key, val)}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Report Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-3">
          <h2 className="text-sm font-semibold text-slate-900">
            {REPORT_TABS.find((t) => t.id === tab)?.label} ({items.length} records)
          </h2>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Generating report...</div>
          ) : items.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No records match the selected filters.
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  {columns.map((col) => (
                    <th
                      key={col}
                      className="whitespace-nowrap px-4 py-3 font-semibold uppercase tracking-wider text-slate-600"
                    >
                      {col.replace(/([A-Z])/g, " $1")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/60">
                    {columns.map((col) => (
                      <td key={col} className="px-4 py-2.5 text-slate-700">
                        {formatCell(col, row[col])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
