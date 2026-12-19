"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { formatMoney } from "@/lib/format";

interface SupplierOption {
  id: string;
  name: string;
}

interface ProductOption {
  id: string;
  sku: string;
  name: string;
  brand: string;
  purchasePrice: string;
  unit: string;
}

interface LocationOption {
  id: string;
  code: string;
  path: string;
}

interface LineItemDraft {
  productId: string;
  quantityOrdered: number;
  unitPrice: number;
  discount: number;
  taxPercent: number;
  defaultLocationId: string;
}

export default function NewPurchasePage() {
  const { settings } = useAuth();
  const router = useRouter();
  const currency = settings?.currencySymbol || "₹";
  const defaultTax = Number(settings?.defaultTaxPercent ?? 18);

  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [selectedCache, setSelectedCache] = useState<Record<string, ProductOption>>({});
  const [partFilter, setPartFilter] = useState("");
  const [locations, setLocations] = useState<LocationOption[]>([]);

  const [supplierId, setSupplierId] = useState("");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [status, setStatus] = useState<"DRAFT" | "PENDING">("PENDING");
  const [paymentStatus, setPaymentStatus] = useState<"UNPAID" | "PARTIAL" | "PAID">("UNPAID");
  const [discountAmount, setDiscountAmount] = useState(0);
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<LineItemDraft[]>([
    {
      productId: "",
      quantityOrdered: 1,
      unitPrice: 0,
      discount: 0,
      taxPercent: defaultTax,
      defaultLocationId: "",
    },
  ]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPurchaseDate(new Date().toISOString().slice(0, 10));
    Promise.all([
      apiRequest<SupplierOption[]>("/suppliers?limit=100"),
      apiRequest<LocationOption[]>("/locations"),
    ])
      .then(([supRes, locRes]) => {
        setSuppliers(supRes.data);
        setLocations(locRes.data);
        if (supRes.data.length > 0) setSupplierId(supRes.data[0].id);
      })
      .catch((err) => toast.error((err as Error).message));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ limit: "50", status: "ACTIVE" });
      if (partFilter.trim()) params.set("search", partFilter.trim());
      apiRequest<ProductOption[]>(`/products?${params.toString()}`)
        .then((res) => setProducts(res.data))
        .catch((err) => toast.error((err as Error).message));
    }, 180);
    return () => clearTimeout(timer);
  }, [partFilter]);

  const allKnownProducts = React.useMemo(() => {
    const map = new Map<string, ProductOption>(Object.entries(selectedCache));
    for (const p of products) map.set(p.id, p);
    return Array.from(map.values());
  }, [products, selectedCache]);

  const updateItem = (idx: number, patch: Partial<LineItemDraft>) => {
    setItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (patch.productId) {
          const prod = allKnownProducts.find((p) => p.id === patch.productId);
          if (prod) {
            setSelectedCache((c) => ({ ...c, [prod.id]: prod }));
            next.unitPrice = Number(prod.purchasePrice);
          }
        }
        return next;
      })
    );
  };

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      {
        productId: "",
        quantityOrdered: 1,
        unitPrice: 0,
        discount: 0,
        taxPercent: defaultTax,
        defaultLocationId: "",
      },
    ]);
  };

  const removeItem = (idx: number) => {
    if (items.length === 1) return;
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const subtotal = items.reduce(
    (sum, i) => sum + Math.max(0, i.quantityOrdered * i.unitPrice - i.discount),
    0
  );
  const itemTaxTotal = items.reduce((sum, i) => {
    const taxable = Math.max(0, i.quantityOrdered * i.unitPrice - i.discount);
    return sum + (taxable * i.taxPercent) / 100;
  }, 0);
  const grandTotal = Math.max(0, subtotal - discountAmount) + itemTaxTotal;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId) {
      toast.error("Please select a supplier");
      return;
    }
    if (items.some((i) => !i.productId || i.quantityOrdered <= 0)) {
      toast.error("Select a valid product and quantity for every line item");
      return;
    }

    setSaving(true);
    try {
      const res = await apiRequest<{ id: string }>("/purchases", {
        method: "POST",
        body: JSON.stringify({
          supplierId,
          purchaseDate,
          invoiceNumber: invoiceNumber || null,
          status,
          paymentStatus,
          discountAmount,
          taxPercent: 0,
          notes: notes || null,
          items: items.map((i) => ({
            ...i,
            defaultLocationId: i.defaultLocationId || null,
          })),
        }),
      });
      toast.success("Purchase order created (stock will update when marked received)");
      router.push(`/purchases/${res.data.id}`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Link
          href="/purchases"
          className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-xl font-semibold text-slate-900">New Purchase Order</h1>
          <p className="text-sm text-slate-500">
            Save as Draft or Pending; inventory updates only when stock is received
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Supplier *</label>
            <select
              required
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="">Select supplier</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Purchase Date *</label>
            <input
              type="date"
              required
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Supplier Invoice #
            </label>
            <input
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
              placeholder="Optional"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Initial Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as "DRAFT" | "PENDING")}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="PENDING">Pending (Ordered)</option>
              <option value="DRAFT">Draft</option>
            </select>
          </div>
        </div>

        {/* Line Items */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Purchase Line Items</h2>
            <div className="flex items-center gap-2">
              <input
                value={partFilter}
                onChange={(e) => setPartFilter(e.target.value)}
                placeholder="Filter parts by SKU or name..."
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={addItem}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Part
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {items.map((item, idx) => {
              const taxable = Math.max(0, item.quantityOrdered * item.unitPrice - item.discount);
              const lineTotal = taxable + (taxable * item.taxPercent) / 100;
              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3 md:grid-cols-12 md:items-end"
                >
                  <div className="md:col-span-4">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Product *
                    </label>
                    <select
                      required
                      value={item.productId}
                      onChange={(e) => updateItem(idx, { productId: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="">Select part...</option>
                      {allKnownProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} — {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Preferred Bin
                    </label>
                    <select
                      value={item.defaultLocationId}
                      onChange={(e) => updateItem(idx, { defaultLocationId: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="">Select on receipt</option>
                      {locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.code}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-1">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Qty *</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={item.quantityOrdered}
                      onChange={(e) =>
                        updateItem(idx, { quantityOrdered: Number(e.target.value) })
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Unit Price *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      required
                      value={item.unitPrice}
                      onChange={(e) => updateItem(idx, { unitPrice: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                    />
                  </div>

                  <div className="md:col-span-1">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      GST %
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      max={100}
                      value={item.taxPercent}
                      onChange={(e) => updateItem(idx, { taxPercent: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 md:col-span-2">
                    <div>
                      <p className="text-[10px] text-slate-500">Line Total</p>
                      <p className="text-xs font-semibold text-slate-900">
                        {formatMoney(lineTotal, currency)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={items.length === 1}
                      onClick={() => removeItem(idx)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Summary & Submit */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Payment Status
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) =>
                    setPaymentStatus(e.target.value as "UNPAID" | "PARTIAL" | "PAID")
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="UNPAID">Unpaid</option>
                  <option value="PARTIAL">Partially Paid</option>
                  <option value="PAID">Paid</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Order Discount ({currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="space-y-2 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>{formatMoney(subtotal, currency)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Order Discount</span>
                <span>-{formatMoney(discountAmount, currency)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>GST / Tax</span>
                <span>{formatMoney(itemTaxTotal, currency)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold text-slate-900">
                <span>Total Amount</span>
                <span>{formatMoney(grandTotal, currency)}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="mt-5 w-full rounded-lg bg-slate-900 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? "Saving..." : `Save Purchase as ${status}`}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
