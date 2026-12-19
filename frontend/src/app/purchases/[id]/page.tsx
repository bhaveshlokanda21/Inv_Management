"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, PackageCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";

interface PurchaseDetail {
  id: string;
  purchaseNumber: string;
  purchaseDate: string;
  invoiceNumber: string | null;
  status: "DRAFT" | "PENDING" | "PARTIAL" | "RECEIVED" | "CANCELLED";
  paymentStatus: "UNPAID" | "PARTIAL" | "PAID" | "REFUNDED";
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  notes: string | null;
  receivedAt: string | null;
  supplier: { id: string; name: string; phone: string; email: string | null; gstin: string | null };
  createdBy: { name: string };
  items: Array<{
    id: string;
    productId: string;
    quantityOrdered: number;
    quantityReceived: number;
    unitPrice: string;
    discount: string;
    taxPercent: string;
    taxAmount: string;
    lineTotal: string;
    defaultLocationId: string | null;
    product: { id: string; sku: string; name: string; brand: string; unit: string };
    defaultLocation: { id: string; code: string; path: string } | null;
  }>;
  stockMovements: Array<{
    id: string;
    quantity: number;
    createdAt: string;
    product: { sku: string; name: string };
    destinationLocation: { code: string } | null;
    performedBy: { name: string };
  }>;
}

interface LocationOption {
  id: string;
  code: string;
  path: string;
}

export default function PurchaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { settings, canManage } = useAuth();
  const currency = settings?.currencySymbol || "₹";

  const [purchase, setPurchase] = useState<PurchaseDetail | null>(null);
  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiveLines, setReceiveLines] = useState<
    Array<{
      purchaseItemId: string;
      sku: string;
      name: string;
      remaining: number;
      quantityToReceive: number;
      locationId: string;
    }>
  >([]);
  const [recInvoice, setRecInvoice] = useState("");
  const [recPayment, setRecPayment] = useState("PAID");
  const [recNotes, setRecNotes] = useState("");
  const [receiving, setReceiving] = useState(false);

  const loadPurchase = useCallback(async () => {
    setLoading(true);
    try {
      const [poRes, locRes] = await Promise.all([
        apiRequest<PurchaseDetail>(`/purchases/${id}`),
        apiRequest<LocationOption[]>("/locations"),
      ]);
      setPurchase(poRes.data);
      setLocations(locRes.data);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadPurchase();
  }, [loadPurchase]);

  const openReceiveModal = () => {
    if (!purchase) return;
    const pendingItems = purchase.items
      .filter((i) => i.quantityReceived < i.quantityOrdered)
      .map((i) => ({
        purchaseItemId: i.id,
        sku: i.product.sku,
        name: i.product.name,
        remaining: i.quantityOrdered - i.quantityReceived,
        quantityToReceive: i.quantityOrdered - i.quantityReceived,
        locationId: i.defaultLocationId || locations[0]?.id || "",
      }));
    setReceiveLines(pendingItems);
    setRecInvoice(purchase.invoiceNumber || "");
    setRecPayment(purchase.paymentStatus);
    setRecNotes("");
    setReceiveOpen(true);
  };

  const handleReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchase) return;
    const toReceive = receiveLines.filter((l) => l.quantityToReceive > 0);
    if (toReceive.length === 0) {
      toast.error("Specify at least one item quantity to receive");
      return;
    }
    if (toReceive.some((l) => !l.locationId)) {
      toast.error("Select a storage location for every received item");
      return;
    }

    setReceiving(true);
    try {
      await apiRequest(`/purchases/${purchase.id}/receive`, {
        method: "POST",
        body: JSON.stringify({
          invoiceNumber: recInvoice || null,
          paymentStatus: recPayment,
          notes: recNotes || undefined,
          items: toReceive.map((l) => ({
            purchaseItemId: l.purchaseItemId,
            quantityToReceive: l.quantityToReceive,
            locationId: l.locationId,
          })),
        }),
      });
      toast.success("Stock received and inventory updated!");
      setReceiveOpen(false);
      loadPurchase();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setReceiving(false);
    }
  };

  const handleCancel = async () => {
    if (!purchase) return;
    try {
      await apiRequest(`/purchases/${purchase.id}/cancel`, { method: "PATCH" });
      toast.success("Purchase cancelled");
      loadPurchase();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  if (loading) {
    return <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />;
  }

  if (!purchase) {
    return <div className="p-8 text-center text-sm text-slate-500">Purchase not found.</div>;
  }

  const canReceive =
    canManage &&
    (purchase.status === "DRAFT" ||
      purchase.status === "PENDING" ||
      purchase.status === "PARTIAL");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/purchases"
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-mono text-xl font-semibold text-slate-900">
                {purchase.purchaseNumber}
              </h1>
              <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-800">
                {purchase.status}
              </span>
            </div>
            <p className="text-sm text-slate-500">
              Supplier: {purchase.supplier.name} • Ordered {formatDate(purchase.purchaseDate)}
            </p>
          </div>
        </div>

        {canManage && (
          <div className="flex items-center gap-2">
            {(purchase.status === "DRAFT" || purchase.status === "PENDING") && (
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
              >
                <XCircle className="h-4 w-4" />
                Cancel PO
              </button>
            )}
            {canReceive && (
              <button
                type="button"
                onClick={openReceiveModal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                <PackageCheck className="h-4 w-4" />
                Receive Stock
              </button>
            )}
          </div>
        )}
      </div>

      {/* PO Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Supplier Invoice</p>
          <p className="mt-1 font-mono text-sm font-semibold text-slate-900">
            {purchase.invoiceNumber || "Pending"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Payment Status</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">{purchase.paymentStatus}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Received At</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">
            {purchase.receivedAt ? formatDateTime(purchase.receivedAt) : "Not fully received"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Grand Total</p>
          <p className="mt-1 text-base font-semibold text-slate-900">
            {formatMoney(purchase.totalAmount, currency)}
          </p>
        </div>
      </div>

      {/* Items Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Ordered Items</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2.5 pr-4">Part</th>
                <th className="py-2.5 pr-4">Ordered</th>
                <th className="py-2.5 pr-4">Received</th>
                <th className="py-2.5 pr-4">Unit Price</th>
                <th className="py-2.5 pr-4">Tax</th>
                <th className="py-2.5 text-right">Line Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchase.items.map((item) => (
                <tr key={item.id}>
                  <td className="py-3 pr-4">
                    <Link
                      href={`/products/${item.product.id}`}
                      className="font-medium text-slate-900 hover:underline"
                    >
                      {item.product.name}
                    </Link>
                    <p className="font-mono text-xs text-slate-500">{item.product.sku}</p>
                  </td>
                  <td className="py-3 pr-4 font-medium">
                    {item.quantityOrdered} {item.product.unit}
                  </td>
                  <td className="py-3 pr-4">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                        item.quantityReceived >= item.quantityOrdered
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {item.quantityReceived >= item.quantityOrdered && (
                        <CheckCircle2 className="h-3 w-3" />
                      )}
                      {item.quantityReceived} / {item.quantityOrdered}
                    </span>
                  </td>
                  <td className="py-3 pr-4">{formatMoney(item.unitPrice, currency)}</td>
                  <td className="py-3 pr-4 text-xs text-slate-600">
                    {formatMoney(item.taxAmount, currency)} ({item.taxPercent}%)
                  </td>
                  <td className="py-3 text-right font-semibold text-slate-900">
                    {formatMoney(item.lineTotal, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Receipt Stock Movements */}
      {purchase.stockMovements.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">
            Recorded Stock Receipts
          </h2>
          <div className="divide-y divide-slate-100 text-xs">
            {purchase.stockMovements.map((m) => (
              <div key={m.id} className="flex items-center justify-between py-2.5">
                <div>
                  <span className="font-mono font-semibold text-slate-900">{m.product.sku}</span>{" "}
                  — {m.product.name} →{" "}
                  <span className="font-mono text-slate-700">
                    {m.destinationLocation?.code || "—"}
                  </span>
                </div>
                <div className="text-right">
                  <span className="font-semibold text-emerald-700">+{m.quantity}</span>
                  <span className="ml-3 text-slate-400">
                    {formatDateTime(m.createdAt)} by {m.performedBy.name}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Receive Stock Modal */}
      <Modal
        open={receiveOpen}
        onClose={() => setReceiveOpen(false)}
        title={`Receive Stock — ${purchase.purchaseNumber}`}
        subtitle="Specify received quantities and exact storage bin for each part"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleReceive} className="space-y-4">
          <div className="space-y-3">
            {receiveLines.map((line, idx) => (
              <div
                key={line.purchaseItemId}
                className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-12 sm:items-center"
              >
                <div className="sm:col-span-5">
                  <p className="text-xs font-semibold text-slate-900">{line.name}</p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {line.sku} • Remaining: {line.remaining}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[10px] font-medium text-slate-500">
                    Qty Receiving
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={line.remaining}
                    value={line.quantityToReceive}
                    onChange={(e) =>
                      setReceiveLines((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, quantityToReceive: Number(e.target.value) } : r
                        )
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="mb-0.5 block text-[10px] font-medium text-slate-500">
                    Destination Storage Bin *
                  </label>
                  <select
                    required={line.quantityToReceive > 0}
                    value={line.locationId}
                    onChange={(e) =>
                      setReceiveLines((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, locationId: e.target.value } : r
                        )
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Select storage bin</option>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.code} — {l.path}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Supplier Invoice #
              </label>
              <input
                value={recInvoice}
                onChange={(e) => setRecInvoice(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Payment Status
              </label>
              <select
                value={recPayment}
                onChange={(e) => setRecPayment(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="UNPAID">Unpaid</option>
                <option value="PARTIAL">Partial</option>
                <option value="PAID">Paid</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Receipt Notes</label>
            <input
              value={recNotes}
              onChange={(e) => setRecNotes(e.target.value)}
              placeholder="e.g. Checked packaging & quantities on arrival"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReceiveOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={receiving}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {receiving ? "Updating Stock..." : "Confirm Receipt & Update Stock"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
