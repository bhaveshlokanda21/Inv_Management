"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";
import { ArrowRightLeft, History, MapPin, Search, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/DataTable";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { formatDateTime, getStockBadge } from "@/lib/format";

interface InventoryRow {
  id: string;
  sku: string;
  name: string;
  brand: string;
  unit: string;
  totalQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  minStockThreshold: number;
  stockStatus: "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK";
  category: { id: string; name: string };
  inventories: Array<{
    quantity: number;
    location: { id: string; code: string; path: string };
  }>;
}

interface MovementRow {
  id: string;
  movementType: string;
  quantity: number;
  quantityDelta: number;
  referenceNumber: string | null;
  adjustmentReason: string | null;
  notes: string | null;
  createdAt: string;
  product: { id: string; sku: string; name: string; unit: string };
  sourceLocation: { id: string; code: string; path: string } | null;
  destinationLocation: { id: string; code: string; path: string } | null;
  performedBy: { id: string; name: string; role: string };
}

interface LocationOption {
  id: string;
  code: string;
  path: string;
}

interface CategoryOption {
  id: string;
  name: string;
}

export default function InventoryPage() {
  const { canManage } = useAuth();
  const [tab, setTab] = useState<"stock" | "movements">("stock");

  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [invLoading, setInvLoading] = useState(true);
  const [invPage, setInvPage] = useState(1);
  const [invMeta, setInvMeta] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });

  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [stockStatus, setStockStatus] = useState("");

  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [movLoading, setMovLoading] = useState(false);
  const [movPage, setMovPage] = useState(1);
  const [movMeta, setMovMeta] = useState({ total: 0, page: 1, limit: 25, totalPages: 1 });
  const [movSku, setMovSku] = useState("");
  const [movType, setMovType] = useState("");
  const [movLocId, setMovLocId] = useState("");
  const [movStart, setMovStart] = useState("");
  const [movEnd, setMovEnd] = useState("");

  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);

  const [adjustModal, setAdjustModal] = useState<InventoryRow | null>(null);
  const [adjLocationId, setAdjLocationId] = useState("");
  const [adjDelta, setAdjDelta] = useState(1);
  const [adjReason, setAdjReason] = useState("MANUAL_CORRECTION");
  const [adjNotes, setAdjNotes] = useState("");

  const [transferModal, setTransferModal] = useState<InventoryRow | null>(null);
  const [trfSourceId, setTrfSourceId] = useState("");
  const [trfDestId, setTrfDestId] = useState("");
  const [trfQty, setTrfQty] = useState(1);
  const [trfNotes, setTrfNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get("tab") === "movements") setTab("movements");
    }
    Promise.all([
      apiRequest<LocationOption[]>("/locations"),
      apiRequest<CategoryOption[]>("/categories"),
    ])
      .then(([locRes, catRes]) => {
        setLocations(locRes.data);
        setCategories(catRes.data);
      })
      .catch(() => undefined);
  }, []);

  const fetchInventory = useCallback(async () => {
    setInvLoading(true);
    try {
      const params = new URLSearchParams({ page: String(invPage), limit: "20" });
      if (search.trim()) params.set("search", search.trim());
      if (categoryId) params.set("categoryId", categoryId);
      if (locationId) params.set("locationId", locationId);
      if (stockStatus) params.set("stockStatus", stockStatus);

      const res = await apiRequest<InventoryRow[]>(`/inventory?${params.toString()}`);
      setInventory(res.data);
      if (res.meta) setInvMeta(res.meta);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setInvLoading(false);
    }
  }, [invPage, search, categoryId, locationId, stockStatus]);

  const fetchMovements = useCallback(async () => {
    setMovLoading(true);
    try {
      const params = new URLSearchParams({ page: String(movPage), limit: "25" });
      if (movSku.trim()) params.set("sku", movSku.trim());
      if (movType) params.set("movementType", movType);
      if (movLocId) params.set("locationId", movLocId);
      if (movStart) params.set("startDate", movStart);
      if (movEnd) params.set("endDate", movEnd);

      const res = await apiRequest<MovementRow[]>(`/inventory/movements?${params.toString()}`);
      setMovements(res.data);
      if (res.meta) setMovMeta(res.meta);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setMovLoading(false);
    }
  }, [movPage, movSku, movType, movLocId, movStart, movEnd]);

  useEffect(() => {
    if (tab === "stock") fetchInventory();
    else fetchMovements();
  }, [tab, fetchInventory, fetchMovements]);

  const openAdjust = (row: InventoryRow) => {
    setAdjustModal(row);
    setAdjLocationId(row.inventories[0]?.location.id || locations[0]?.id || "");
    setAdjDelta(1);
    setAdjReason("MANUAL_CORRECTION");
    setAdjNotes("");
  };

  const openTransfer = (row: InventoryRow) => {
    setTransferModal(row);
    setTrfSourceId(row.inventories[0]?.location.id || "");
    setTrfDestId("");
    setTrfQty(1);
    setTrfNotes("");
  };

  const submitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustModal) return;
    setSubmitting(true);
    try {
      await apiRequest("/inventory/adjustments", {
        method: "POST",
        body: JSON.stringify({
          productId: adjustModal.id,
          locationId: adjLocationId,
          quantityDelta: adjDelta,
          reason: adjReason,
          notes: adjNotes,
        }),
      });
      toast.success("Stock adjusted & recorded in ledger");
      setAdjustModal(null);
      fetchInventory();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const submitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferModal) return;
    setSubmitting(true);
    try {
      await apiRequest("/inventory/transfers", {
        method: "POST",
        body: JSON.stringify({
          productId: transferModal.id,
          sourceLocationId: trfSourceId,
          destinationLocationId: trfDestId,
          quantity: trfQty,
          notes: trfNotes,
        }),
      });
      toast.success("Stock transferred");
      setTransferModal(null);
      fetchInventory();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const stockColumns = useMemo<ColumnDef<InventoryRow>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Part / SKU",
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div>
              <Link href={`/products/${r.id}`} className="font-medium text-slate-900 hover:underline">
                {r.name}
              </Link>
              <p className="text-xs text-slate-500">
                <span className="font-mono">{r.sku}</span> • {r.category.name}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "inventories",
        header: "Storage Locations",
        enableSorting: false,
        cell: ({ row }) => {
          const invs = row.original.inventories;
          if (invs.length === 0) return <span className="text-xs text-slate-400">No bin stock</span>;
          return (
            <div className="flex flex-wrap gap-1">
              {invs.map((inv) => (
                <span
                  key={inv.location.id}
                  title={inv.location.path}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
                >
                  <MapPin className="h-2.5 w-2.5 text-slate-400" />
                  {inv.location.code}: {inv.quantity}
                </span>
              ))}
            </div>
          );
        },
      },
      {
        accessorKey: "totalQuantity",
        header: "On Hand / Avail",
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="text-xs">
              <p className="text-sm font-semibold text-slate-900">
                {r.availableQuantity} <span className="text-xs font-normal text-slate-500">{r.unit}</span>
              </p>
              <p className="text-slate-500">
                Min: {r.minStockThreshold} {r.reservedQuantity > 0 ? `• Res: ${r.reservedQuantity}` : ""}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "stockStatus",
        header: "Status",
        cell: ({ row }) => {
          const badge = getStockBadge(row.original.totalQuantity, row.original.minStockThreshold);
          return (
            <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}>
              {badge.label}
            </span>
          );
        },
      },
      ...(canManage
        ? [
            {
              id: "actions",
              header: "Actions",
              enableSorting: false,
              cell: ({ row }: { row: { original: InventoryRow } }) => (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openAdjust(row.original)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    Adjust
                  </button>
                  <button
                    type="button"
                    disabled={row.original.inventories.length === 0}
                    onClick={() => openTransfer(row.original)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ArrowRightLeft className="h-3 w-3" />
                    Transfer
                  </button>
                </div>
              ),
            } as ColumnDef<InventoryRow>,
          ]
        : []),
    ],
    [canManage]
  );

  const movementColumns = useMemo<ColumnDef<MovementRow>[]>(
    () => [
      {
        accessorKey: "createdAt",
        header: "Timestamp",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-slate-500">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        accessorKey: "product",
        header: "Part",
        cell: ({ row }) => (
          <div>
            <Link
              href={`/products/${row.original.product.id}`}
              className="text-xs font-medium text-slate-900 hover:underline"
            >
              {row.original.product.name}
            </Link>
            <p className="font-mono text-[11px] text-slate-500">{row.original.product.sku}</p>
          </div>
        ),
      },
      {
        accessorKey: "movementType",
        header: "Movement",
        cell: ({ row }) => (
          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
            {row.original.movementType.replace("_", " ")}
          </span>
        ),
      },
      {
        id: "locations",
        header: "Source → Destination",
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-600">
            {row.original.sourceLocation?.code || "—"} →{" "}
            {row.original.destinationLocation?.code || "—"}
          </span>
        ),
      },
      {
        accessorKey: "quantityDelta",
        header: "Qty",
        cell: ({ row }) => {
          const m = row.original;
          if (m.movementType === "TRANSFER") {
            return <span className="font-semibold text-slate-700">{m.quantity}</span>;
          }
          const pos = m.quantityDelta > 0;
          return (
            <span className={`font-semibold ${pos ? "text-emerald-700" : "text-red-700"}`}>
              {pos ? `+${m.quantityDelta}` : m.quantityDelta}
            </span>
          );
        },
      },
      {
        id: "reference",
        header: "Ref / Reason",
        cell: ({ row }) => (
          <div className="text-xs text-slate-600">
            <p className="font-mono">{row.original.referenceNumber || "—"}</p>
            {(row.original.adjustmentReason || row.original.notes) && (
              <p className="max-w-44 truncate text-[11px] text-slate-400">
                {row.original.adjustmentReason || row.original.notes}
              </p>
            )}
          </div>
        ),
      },
      {
        accessorKey: "performedBy",
        header: "User",
        cell: ({ row }) => (
          <span className="text-xs text-slate-700">{row.original.performedBy.name}</span>
        ),
      },
    ],
    []
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Inventory & Stock Ledger</h1>
          <p className="text-sm text-slate-500">
            Track real-time bin quantities, manual adjustments, transfers, and immutable movement history
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTab("stock")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === "stock" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Current Stock
          </button>
          <button
            type="button"
            onClick={() => setTab("movements")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === "movements"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Movement History
          </button>
        </div>
      </div>

      {tab === "stock" ? (
        <>
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => {
                  setInvPage(1);
                  setSearch(e.target.value);
                }}
                placeholder="Search part, SKU, brand..."
                className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm"
              />
            </div>
            <select
              value={categoryId}
              onChange={(e) => {
                setInvPage(1);
                setCategoryId(e.target.value);
              }}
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
              value={locationId}
              onChange={(e) => {
                setInvPage(1);
                setLocationId(e.target.value);
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="">All Storage Locations</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code}
                </option>
              ))}
            </select>
            <select
              value={stockStatus}
              onChange={(e) => {
                setInvPage(1);
                setStockStatus(e.target.value);
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="">All Stock Status</option>
              <option value="IN_STOCK">In Stock</option>
              <option value="LOW_STOCK">Low Stock</option>
              <option value="OUT_OF_STOCK">Out of Stock</option>
            </select>
          </div>

          <DataTable
            columns={stockColumns}
            data={inventory}
            loading={invLoading}
            pagination={{
              ...invMeta,
              onPageChange: setInvPage,
            }}
          />
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-5">
            <input
              value={movSku}
              onChange={(e) => {
                setMovPage(1);
                setMovSku(e.target.value);
              }}
              placeholder="Filter by SKU..."
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <select
              value={movType}
              onChange={(e) => {
                setMovPage(1);
                setMovType(e.target.value);
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="">All Movement Types</option>
              <option value="PURCHASE_IN">Purchase / Stock In</option>
              <option value="SALE_OUT">Sale / Stock Out</option>
              <option value="TRANSFER">Location Transfer</option>
              <option value="ADJUSTMENT">Stock Adjustment</option>
              <option value="RETURN_IN">Return In</option>
              <option value="RETURN_OUT">Return Out</option>
            </select>
            <select
              value={movLocId}
              onChange={(e) => {
                setMovPage(1);
                setMovLocId(e.target.value);
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="">All Locations</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={movStart}
              onChange={(e) => {
                setMovPage(1);
                setMovStart(e.target.value);
              }}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              type="date"
              value={movEnd}
              onChange={(e) => {
                setMovPage(1);
                setMovEnd(e.target.value);
              }}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <DataTable
            columns={movementColumns}
            data={movements}
            loading={movLoading}
            pagination={{
              ...movMeta,
              onPageChange: setMovPage,
            }}
          />
        </>
      )}

      {/* Adjust Modal */}
      <Modal
        open={Boolean(adjustModal)}
        onClose={() => setAdjustModal(null)}
        title={`Adjust Stock — ${adjustModal?.sku}`}
        subtitle={adjustModal?.name}
      >
        <form onSubmit={submitAdjustment} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Location *</label>
            <select
              required
              value={adjLocationId}
              onChange={(e) => setAdjLocationId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} — {l.path}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Quantity Change (+/-) *
              </label>
              <input
                type="number"
                required
                value={adjDelta}
                onChange={(e) => setAdjDelta(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Reason *</label>
              <select
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="DAMAGED">Damaged</option>
                <option value="LOST">Lost</option>
                <option value="FOUND">Found</option>
                <option value="MANUAL_CORRECTION">Manual Correction</option>
                <option value="OPENING_STOCK">Opening Stock</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Notes</label>
            <input
              value={adjNotes}
              onChange={(e) => setAdjNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAdjustModal(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {submitting ? "Saving..." : "Apply Adjustment"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Transfer Modal */}
      <Modal
        open={Boolean(transferModal)}
        onClose={() => setTransferModal(null)}
        title={`Transfer Stock — ${transferModal?.sku}`}
        subtitle={transferModal?.name}
      >
        <form onSubmit={submitTransfer} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Source Location *
            </label>
            <select
              required
              value={trfSourceId}
              onChange={(e) => setTrfSourceId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              {transferModal?.inventories.map((i) => (
                <option key={i.location.id} value={i.location.id}>
                  {i.location.code} (Avail: {i.quantity})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Destination Location *
            </label>
            <select
              required
              value={trfDestId}
              onChange={(e) => setTrfDestId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="">Select destination bin</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} — {l.path}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Quantity *</label>
            <input
              type="number"
              min={1}
              required
              value={trfQty}
              onChange={(e) => setTrfQty(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Notes</label>
            <input
              value={trfNotes}
              onChange={(e) => setTrfNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTransferModal(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {submitting ? "Transferring..." : "Complete Transfer"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
