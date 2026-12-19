"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ArrowRightLeft, MapPin, Package, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { formatDateTime, formatMoney, getStockBadge } from "@/lib/format";

interface ProductDetail {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  brand: string;
  vehicleMake: string | null;
  vehicleModel: string | null;
  vehicleYear: string | null;
  partNumber: string | null;
  barcode: string | null;
  purchasePrice: string;
  weightedAvgCost: string;
  sellingPrice: string;
  minStockThreshold: number;
  unit: string;
  totalQuantity: number;
  reservedQuantity: number;
  status: string;
  createdAt: string;
  updatedAt: string;
  category: { id: string; name: string; parent?: { id: string; name: string } | null };
  inventories: Array<{
    id: string;
    quantity: number;
    reservedQuantity: number;
    location: { id: string; name: string; code: string; path: string; type: string };
  }>;
  stockMovements: Array<{
    id: string;
    movementType: string;
    quantity: number;
    quantityDelta: number;
    referenceNumber: string | null;
    adjustmentReason: string | null;
    notes: string | null;
    createdAt: string;
    sourceLocation: { code: string } | null;
    destinationLocation: { code: string } | null;
    performedBy: { name: string };
  }>;
}

interface LocationOption {
  id: string;
  code: string;
  path: string;
}

export default function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { settings, canManage } = useAuth();
  const currency = settings?.currencySymbol || "₹";

  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjLocationId, setAdjLocationId] = useState("");
  const [adjDelta, setAdjDelta] = useState(1);
  const [adjReason, setAdjReason] = useState("MANUAL_CORRECTION");
  const [adjNotes, setAdjNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [transferOpen, setTransferOpen] = useState(false);
  const [trfSourceId, setTrfSourceId] = useState("");
  const [trfDestId, setTrfDestId] = useState("");
  const [trfQty, setTrfQty] = useState(1);
  const [trfNotes, setTrfNotes] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [prodRes, locRes] = await Promise.all([
        apiRequest<ProductDetail>(`/products/${id}`),
        apiRequest<LocationOption[]>("/locations"),
      ]);
      setProduct(prodRes.data);
      setLocations(locRes.data);
      if (prodRes.data.inventories.length > 0) {
        setAdjLocationId(prodRes.data.inventories[0].location.id);
        setTrfSourceId(prodRes.data.inventories[0].location.id);
      } else if (locRes.data.length > 0) {
        setAdjLocationId(locRes.data[0].id);
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    setSubmitting(true);
    try {
      await apiRequest("/inventory/adjustments", {
        method: "POST",
        body: JSON.stringify({
          productId: product.id,
          locationId: adjLocationId,
          quantityDelta: adjDelta,
          reason: adjReason,
          notes: adjNotes,
        }),
      });
      toast.success("Inventory adjusted");
      setAdjustOpen(false);
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    setSubmitting(true);
    try {
      await apiRequest("/inventory/transfers", {
        method: "POST",
        body: JSON.stringify({
          productId: product.id,
          sourceLocationId: trfSourceId,
          destinationLocationId: trfDestId,
          quantity: trfQty,
          notes: trfNotes,
        }),
      });
      toast.success("Stock transferred between locations");
      setTransferOpen(false);
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />;
  }

  if (!product) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Product not found.
      </div>
    );
  }

  const badge = getStockBadge(product.totalQuantity, product.minStockThreshold);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/products"
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold text-slate-900">{product.name}</h1>
              <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.className}`}>
                {badge.label}
              </span>
            </div>
            <p className="text-sm text-slate-500">
              SKU: <span className="font-mono font-medium text-slate-700">{product.sku}</span> •{" "}
              {product.brand} • {product.category.name}
            </p>
          </div>
        </div>

        {canManage && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAdjustOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <SlidersHorizontal className="h-4 w-4" />
              Adjust Stock
            </button>
            <button
              type="button"
              onClick={() => setTransferOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              <ArrowRightLeft className="h-4 w-4" />
              Transfer Bin
            </button>
          </div>
        )}
      </div>

      {/* Summary & Specs */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Package className="h-4 w-4 text-slate-400" />
            Part Specifications & Fitment
          </h2>
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-slate-500">OEM / Part Number</dt>
              <dd className="mt-0.5 font-mono font-medium text-slate-900">
                {product.partNumber || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Barcode</dt>
              <dd className="mt-0.5 font-mono font-medium text-slate-900">
                {product.barcode || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Unit</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{product.unit}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Vehicle Make</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{product.vehicleMake || "Universal"}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Vehicle Model</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{product.vehicleModel || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Compatibility Years</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{product.vehicleYear || "—"}</dd>
            </div>
          </dl>
          {product.description && (
            <p className="mt-4 border-t border-slate-100 pt-3 text-sm text-slate-600">
              {product.description}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-4 text-sm font-semibold text-slate-900">Stock & Valuation</h2>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">Total Available</span>
              <span className="text-base font-semibold text-slate-900">
                {product.totalQuantity} {product.unit}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Min Stock Threshold</span>
              <span className="font-medium text-slate-800">
                {product.minStockThreshold} {product.unit}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-3">
              <span className="text-slate-500">Latest Purchase Price</span>
              <span className="font-medium text-slate-900">
                {formatMoney(product.purchasePrice, currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Weighted Avg Cost</span>
              <span className="font-medium text-slate-900">
                {formatMoney(product.weightedAvgCost, currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Selling Price</span>
              <span className="font-semibold text-emerald-700">
                {formatMoney(product.sellingPrice, currency)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Physical Storage Locations */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
          <MapPin className="h-4 w-4 text-slate-400" />
          Exact Physical Storage Locations
        </h2>
        {product.inventories.filter((i) => i.quantity !== 0).length === 0 ? (
          <p className="py-4 text-sm text-slate-500">No inventory currently stored at any bin.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-2.5 pr-4">Location Code</th>
                  <th className="py-2.5 pr-4">Hierarchy Path</th>
                  <th className="py-2.5 pr-4">Type</th>
                  <th className="py-2.5 text-right">Quantity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {product.inventories
                  .filter((i) => i.quantity !== 0)
                  .map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-2.5 pr-4 font-mono text-xs font-semibold text-slate-900">
                        {inv.location.code}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-700">{inv.location.path}</td>
                      <td className="py-2.5 pr-4 text-xs text-slate-500">{inv.location.type}</td>
                      <td className="py-2.5 text-right font-semibold text-slate-900">
                        {inv.quantity} {product.unit}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Movement Ledger */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Stock Movement History</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2.5 pr-4">Date</th>
                <th className="py-2.5 pr-4">Type</th>
                <th className="py-2.5 pr-4">Source → Destination</th>
                <th className="py-2.5 pr-4">Reference</th>
                <th className="py-2.5 pr-4">User</th>
                <th className="py-2.5 text-right">Qty</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {product.stockMovements.map((m) => (
                <tr key={m.id}>
                  <td className="py-2.5 pr-4 text-xs text-slate-500">{formatDateTime(m.createdAt)}</td>
                  <td className="py-2.5 pr-4 text-xs font-medium text-slate-800">
                    {m.movementType.replace("_", " ")}
                  </td>
                  <td className="py-2.5 pr-4 font-mono text-xs text-slate-600">
                    {m.sourceLocation?.code || "—"} → {m.destinationLocation?.code || "—"}
                  </td>
                  <td className="py-2.5 pr-4 text-xs text-slate-600">
                    {m.referenceNumber || m.adjustmentReason || "—"}
                  </td>
                  <td className="py-2.5 pr-4 text-xs text-slate-600">{m.performedBy.name}</td>
                  <td
                    className={`py-2.5 text-right text-xs font-semibold ${
                      m.movementType === "TRANSFER"
                        ? "text-slate-700"
                        : m.quantityDelta > 0
                        ? "text-emerald-700"
                        : "text-red-700"
                    }`}
                  >
                    {m.movementType === "TRANSFER"
                      ? `${m.quantity}`
                      : `${m.quantityDelta > 0 ? "+" : ""}${m.quantityDelta}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adjust Stock Modal */}
      <Modal open={adjustOpen} onClose={() => setAdjustOpen(false)} title="Adjust Stock Level">
        <form onSubmit={handleAdjust} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Storage Location *</label>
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
                Quantity Delta (+/-) *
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
              placeholder="Audit note or explanation"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAdjustOpen(false)}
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

      {/* Transfer Stock Modal */}
      <Modal open={transferOpen} onClose={() => setTransferOpen(false)} title="Transfer Between Locations">
        <form onSubmit={handleTransfer} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Source Location *</label>
            <select
              required
              value={trfSourceId}
              onChange={(e) => setTrfSourceId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="">Select source bin</option>
              {product.inventories
                .filter((i) => i.quantity > 0)
                .map((i) => (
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
              placeholder="Reason for bin relocation"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTransferOpen(false)}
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
