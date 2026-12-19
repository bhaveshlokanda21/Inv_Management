"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";
import { Eye, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/DataTable";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { formatDateTime, formatMoney } from "@/lib/format";

interface SaleRow {
  id: string;
  salesNumber: string;
  customerName: string | null;
  customerPhone: string | null;
  saleDate: string;
  paymentStatus: string;
  totalAmount: string;
  createdBy: { name: string };
  _count: { items: number };
}

export default function SalesPage() {
  const { settings } = useAuth();
  const currency = settings?.currencySymbol || "₹";

  const [sales, setSales] = useState<SaleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [search, setSearch] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");

  const fetchSales = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (search.trim()) params.set("search", search.trim());
      if (paymentStatus) params.set("paymentStatus", paymentStatus);
      const res = await apiRequest<SaleRow[]>(`/sales?${params.toString()}`);
      setSales(res.data);
      if (res.meta) setMeta(res.meta);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [page, search, paymentStatus]);

  useEffect(() => {
    const t = setTimeout(fetchSales, 150);
    return () => clearTimeout(t);
  }, [fetchSales]);

  const columns = useMemo<ColumnDef<SaleRow>[]>(
    () => [
      {
        accessorKey: "salesNumber",
        header: "Sale #",
        cell: ({ row }) => (
          <Link
            href={`/sales/${row.original.id}`}
            className="font-mono text-sm font-semibold text-slate-900 hover:underline"
          >
            {row.original.salesNumber}
          </Link>
        ),
      },
      {
        accessorKey: "customerName",
        header: "Customer",
        cell: ({ row }) => (
          <div className="text-xs">
            <p className="font-medium text-slate-900">
              {row.original.customerName || "Walk-in Customer"}
            </p>
            <p className="text-slate-500">{row.original.customerPhone || "—"}</p>
          </div>
        ),
      },
      {
        accessorKey: "saleDate",
        header: "Sale Date",
        cell: ({ row }) => (
          <span className="text-xs text-slate-600">{formatDateTime(row.original.saleDate)}</span>
        ),
      },
      {
        accessorKey: "_count.items",
        header: "Items",
        cell: ({ row }) => (
          <span className="text-xs text-slate-700">{row.original._count.items} items</span>
        ),
      },
      {
        accessorKey: "paymentStatus",
        header: "Payment",
        cell: ({ row }) => (
          <span
            className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              row.original.paymentStatus === "PAID"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-amber-200 bg-amber-50 text-amber-700"
            }`}
          >
            {row.original.paymentStatus}
          </span>
        ),
      },
      {
        accessorKey: "totalAmount",
        header: "Total",
        cell: ({ row }) => (
          <span className="font-semibold text-slate-900">
            {formatMoney(row.original.totalAmount, currency)}
          </span>
        ),
      },
      {
        id: "actions",
        header: "Actions",
        enableSorting: false,
        cell: ({ row }) => (
          <Link
            href={`/sales/${row.original.id}`}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Eye className="h-3.5 w-3.5" />
            Invoice
          </Link>
        ),
      },
    ],
    [currency]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Sales & Billing</h1>
          <p className="text-sm text-slate-500">
            Record parts sales, deduct from exact storage bins, and print invoices
          </p>
        </div>
        <Link
          href="/sales/new"
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" />
          New Sale
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="relative flex-1 min-w-60">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search sale #, customer name, phone..."
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={paymentStatus}
          onChange={(e) => {
            setPage(1);
            setPaymentStatus(e.target.value);
          }}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Payments</option>
          <option value="PAID">Paid</option>
          <option value="PARTIAL">Partial</option>
          <option value="UNPAID">Unpaid</option>
        </select>
      </div>

      <DataTable
        columns={columns}
        data={sales}
        loading={loading}
        pagination={{ ...meta, onPageChange: setPage }}
      />
    </div>
  );
}
