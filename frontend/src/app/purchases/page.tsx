"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";
import { Eye, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/DataTable";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";

interface PurchaseRow {
  id: string;
  purchaseNumber: string;
  purchaseDate: string;
  invoiceNumber: string | null;
  status: "DRAFT" | "PENDING" | "PARTIAL" | "RECEIVED" | "CANCELLED";
  paymentStatus: "UNPAID" | "PARTIAL" | "PAID" | "REFUNDED";
  totalAmount: string;
  supplier: { id: string; name: string; phone: string };
  createdBy: { name: string };
  _count: { items: number };
}

const STATUS_BADGE: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-700 border-slate-200",
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  PARTIAL: "bg-blue-50 text-blue-700 border-blue-200",
  RECEIVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  CANCELLED: "bg-red-50 text-red-700 border-red-200",
};

export default function PurchasesPage() {
  const { canManage, settings } = useAuth();
  const currency = settings?.currencySymbol || "₹";

  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");

  const fetchPurchases = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (search.trim()) params.set("search", search.trim());
      if (status) params.set("status", status);
      const res = await apiRequest<PurchaseRow[]>(`/purchases?${params.toString()}`);
      setPurchases(res.data);
      if (res.meta) setMeta(res.meta);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    const t = setTimeout(fetchPurchases, 150);
    return () => clearTimeout(t);
  }, [fetchPurchases]);

  const columns = useMemo<ColumnDef<PurchaseRow>[]>(
    () => [
      {
        accessorKey: "purchaseNumber",
        header: "PO Number",
        cell: ({ row }) => (
          <div>
            <Link
              href={`/purchases/${row.original.id}`}
              className="font-mono text-sm font-semibold text-slate-900 hover:underline"
            >
              {row.original.purchaseNumber}
            </Link>
            {row.original.invoiceNumber && (
              <p className="text-xs text-slate-500">Inv: {row.original.invoiceNumber}</p>
            )}
          </div>
        ),
      },
      {
        accessorKey: "supplier.name",
        header: "Supplier",
        cell: ({ row }) => (
          <div className="text-xs">
            <p className="font-medium text-slate-900">{row.original.supplier.name}</p>
            <p className="text-slate-500">{row.original._count.items} line items</p>
          </div>
        ),
      },
      {
        accessorKey: "purchaseDate",
        header: "Date",
        cell: ({ row }) => (
          <span className="text-xs text-slate-600">{formatDate(row.original.purchaseDate)}</span>
        ),
      },
      {
        accessorKey: "status",
        header: "Receipt Status",
        cell: ({ row }) => (
          <span
            className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
              STATUS_BADGE[row.original.status] || ""
            }`}
          >
            {row.original.status}
          </span>
        ),
      },
      {
        accessorKey: "paymentStatus",
        header: "Payment",
        cell: ({ row }) => (
          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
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
            href={`/purchases/${row.original.id}`}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Eye className="h-3.5 w-3.5" />
            {row.original.status === "PENDING" || row.original.status === "PARTIAL"
              ? "View / Receive"
              : "View"}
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
          <h1 className="text-xl font-semibold text-slate-900">Purchases</h1>
          <p className="text-sm text-slate-500">
            Create supplier purchase orders and receive stock into exact warehouse bins
          </p>
        </div>
        {canManage && (
          <Link
            href="/purchases/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            New Purchase Order
          </Link>
        )}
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
            placeholder="Search PO number, invoice number, supplier..."
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value);
          }}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="PENDING">Pending</option>
          <option value="PARTIAL">Partial</option>
          <option value="RECEIVED">Received</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      <DataTable
        columns={columns}
        data={purchases}
        loading={loading}
        pagination={{ ...meta, onPageChange: setPage }}
      />
    </div>
  );
}
