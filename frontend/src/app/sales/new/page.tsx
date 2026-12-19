"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, MapPin, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { formatMoney } from "@/lib/format";

interface ProductWithStock {
  id: string;
  sku: string;
  name: string;
  brand: string;
  sellingPrice: string;
  unit: string;
  totalQuantity: number;
  inventories: Array<{
    quantity: number;
    location: { id: string; code: string; path: string };
  }>;
}

interface SaleLineDraft {
  productId: string;
  locationId: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  taxPercent: number;
}

export default function NewSalePage() {
  const { settings } = useAuth();
  const router = useRouter();
  const currency = settings?.currencySymbol || "₹";
  const defaultTax = Number(settings?.defaultTaxPercent ?? 18);

  const [products, setProducts] = useState<ProductWithStock[]>([]);
  const [selectedCache, setSelectedCache] = useState<Record<string, ProductWithStock>>({});
  const [partFilter, setPartFilter] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [paymentStatus, setPaymentStatus] = useState<"PAID" | "PARTIAL" | "UNPAID">("PAID");
  const [discountAmount, setDiscountAmount] = useState(0);
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<SaleLineDraft[]>([
    {
      productId: "",
      locationId: "",
      quantity: 1,
      unitPrice: 0,
      discount: 0,
      taxPercent: defaultTax,
    },
  ]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ limit: "50", status: "ACTIVE" });
      if (partFilter.trim()) params.set("search", partFilter.trim());
      apiRequest<ProductWithStock[]>(`/products?${params.toString()}`)
        .then((res) => setProducts(res.data))
        .catch((err) => toast.error((err as Error).message));
    }, 180);
    return () => clearTimeout(timer);
  }, [partFilter]);

  const allKnownProducts = React.useMemo(() => {
    const map = new Map<string, ProductWithStock>(Object.entries(selectedCache));
    for (const p of products) map.set(p.id, p);
    return Array.from(map.values());
  }, [products, selectedCache]);

  const updateLine = (idx: number, patch: Partial<SaleLineDraft>) => {
    setItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (patch.productId) {
          const prod = allKnownProducts.find((p) => p.id === patch.productId);
          if (prod) {
            setSelectedCache((c) => ({ ...c, [prod.id]: prod }));
            next.unitPrice = Number(prod.sellingPrice);
            next.locationId = prod.inventories[0]?.location.id || "";
          }
        }
        return next;
      })
    );
  };

  const addLine = () => {
    setItems((prev) => [
      ...prev,
      {
        productId: "",
        locationId: "",
        quantity: 1,
        unitPrice: 0,
        discount: 0,
        taxPercent: defaultTax,
      },
    ]);
  };

  const removeLine = (idx: number) => {
    if (items.length === 1) return;
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const filteredProducts = allKnownProducts;

  const subtotal = items.reduce(
    (sum, i) => sum + Math.max(0, i.quantity * i.unitPrice - i.discount),
    0
  );
  const taxTotal = items.reduce((sum, i) => {
    const taxable = Math.max(0, i.quantity * i.unitPrice - i.discount);
    return sum + (taxable * i.taxPercent) / 100;
  }, 0);
  const grandTotal = Math.max(0, subtotal - discountAmount) + taxTotal;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.some((i) => !i.productId || !i.locationId || i.quantity <= 0)) {
      toast.error("Select a product, storage bin, and quantity for every line item");
      return;
    }

    setSaving(true);
    try {
      const res = await apiRequest<{ id: string; salesNumber: string }>("/sales", {
        method: "POST",
        body: JSON.stringify({
          customerName: customerName || null,
          customerPhone: customerPhone || null,
          paymentStatus,
          discountAmount,
          taxPercent: 0,
          notes: notes || null,
          items,
        }),
      });
      toast.success(`Sale ${res.data.salesNumber} completed and stock deducted`);
      router.push(`/sales/${res.data.id}`);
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
          href="/sales"
          className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Record New Sale</h1>
          <p className="text-sm text-slate-500">
            Choose exact storage bin for stock deduction; overselling is blocked automatically
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Customer / Workshop Name
            </label>
            <input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Optional (defaults to Walk-in)"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Customer Phone
            </label>
            <input
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Optional"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Payment Status
            </label>
            <select
              value={paymentStatus}
              onChange={(e) => setPaymentStatus(e.target.value as "PAID" | "PARTIAL" | "UNPAID")}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="PAID">Paid</option>
              <option value="PARTIAL">Partial</option>
              <option value="UNPAID">Unpaid / Credit</option>
            </select>
          </div>
        </div>

        {/* Line Items */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Sale Line Items</h2>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={partFilter}
                  onChange={(e) => setPartFilter(e.target.value)}
                  placeholder="Quick filter parts..."
                  className="rounded-lg border border-slate-200 py-1.5 pl-8 pr-2.5 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Part
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {items.map((line, idx) => {
              const selectedProd = allKnownProducts.find((p) => p.id === line.productId);
              const selectedLoc = selectedProd?.inventories.find(
                (i) => i.location.id === line.locationId
              );
              const maxAvail = selectedLoc?.quantity ?? 0;
              const taxable = Math.max(0, line.quantity * line.unitPrice - line.discount);
              const lineTotal = taxable + (taxable * line.taxPercent) / 100;

              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3 md:grid-cols-12 md:items-end"
                >
                  <div className="md:col-span-4">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Part *
                    </label>
                    <select
                      required
                      value={line.productId}
                      onChange={(e) => updateLine(idx, { productId: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="">Select spare part...</option>
                      {filteredProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} — {p.name} (Stock: {p.totalQuantity})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-3">
                    <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-600">
                      <MapPin className="h-3 w-3" />
                      Deduct From Bin *
                    </label>
                    <select
                      required
                      value={line.locationId}
                      onChange={(e) => updateLine(idx, { locationId: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="">
                        {selectedProd && selectedProd.inventories.length === 0
                          ? "Out of stock"
                          : "Select bin..."}
                      </option>
                      {selectedProd?.inventories.map((inv) => (
                        <option key={inv.location.id} value={inv.location.id}>
                          {inv.location.code} (Avail: {inv.quantity})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-1">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Qty {selectedLoc ? `(≤${maxAvail})` : ""}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={settings?.allowNegativeStock ? undefined : Math.max(1, maxAvail)}
                      required
                      value={line.quantity}
                      onChange={(e) => updateLine(idx, { quantity: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                    />
                  </div>

                  <div className="md:col-span-1">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Price
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      required
                      value={line.unitPrice}
                      onChange={(e) => updateLine(idx, { unitPrice: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs"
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
                      value={line.taxPercent}
                      onChange={(e) => updateLine(idx, { taxPercent: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs"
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
                      onClick={() => removeLine(idx)}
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

        {/* Summary */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Invoice Discount ({currency})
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
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Notes</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Vehicle reg #, mechanic note, etc."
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
                <span>Discount</span>
                <span>-{formatMoney(discountAmount, currency)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>GST / Tax</span>
                <span>{formatMoney(taxTotal, currency)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold text-slate-900">
                <span>Total Payable</span>
                <span>{formatMoney(grandTotal, currency)}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="mt-5 w-full rounded-lg bg-slate-900 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? "Completing Sale..." : "Confirm Sale & Deduct Stock"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
