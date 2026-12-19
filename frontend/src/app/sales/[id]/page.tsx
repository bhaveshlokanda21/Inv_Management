"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { formatDateTime, formatMoney } from "@/lib/format";

interface SaleDetail {
  id: string;
  salesNumber: string;
  customerName: string | null;
  customerPhone: string | null;
  saleDate: string;
  paymentStatus: string;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  notes: string | null;
  createdBy: { name: string; email: string };
  items: Array<{
    id: string;
    quantity: number;
    unitPrice: string;
    discount: string;
    taxPercent: string;
    taxAmount: string;
    lineTotal: string;
    product: { id: string; sku: string; name: string; brand: string; unit: string };
    location: { id: string; code: string; path: string };
  }>;
}

export default function SaleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { settings } = useAuth();
  const currency = settings?.currencySymbol || "₹";

  const [sale, setSale] = useState<SaleDetail | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<SaleDetail>(`/sales/${id}`)
      .then((res) => setSale(res.data))
      .catch((err) => toast.error((err as Error).message))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />;
  }

  if (!sale) {
    return <div className="p-8 text-center text-sm text-slate-500">Sale record not found.</div>;
  }

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/sales"
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="font-mono text-xl font-semibold text-slate-900">{sale.salesNumber}</h1>
            <p className="text-sm text-slate-500">{formatDateTime(sale.saleDate)}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <Printer className="h-4 w-4" />
          Print Invoice
        </button>
      </div>

      {/* Printable Invoice Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {settings?.shopName || "Auto Spare Parts Shop"}
            </h2>
            <p className="text-xs text-slate-500">{settings?.shopAddress}</p>
            <p className="text-xs text-slate-500">
              {settings?.shopPhone} • {settings?.shopEmail}
            </p>
            {settings?.gstin && (
              <p className="mt-1 font-mono text-xs text-slate-600">GSTIN: {settings.gstin}</p>
            )}
          </div>
          <div className="text-right text-xs">
            <p className="font-mono text-base font-bold text-slate-900">{sale.salesNumber}</p>
            <p className="text-slate-500">Date: {formatDateTime(sale.saleDate)}</p>
            <p className="mt-1 text-slate-700">
              Customer: <strong>{sale.customerName || "Walk-in Customer"}</strong>
            </p>
            {sale.customerPhone && <p className="text-slate-500">{sale.customerPhone}</p>}
            <span className="mt-1 inline-block rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
              Payment: {sale.paymentStatus}
            </span>
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2.5 pr-4">Part / SKU</th>
                <th className="py-2.5 pr-4">Deducted Bin</th>
                <th className="py-2.5 pr-4 text-right">Qty</th>
                <th className="py-2.5 pr-4 text-right">Unit Price</th>
                <th className="py-2.5 pr-4 text-right">Tax</th>
                <th className="py-2.5 text-right">Line Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sale.items.map((item) => (
                <tr key={item.id}>
                  <td className="py-3 pr-4">
                    <p className="font-medium text-slate-900">{item.product.name}</p>
                    <p className="font-mono text-xs text-slate-500">{item.product.sku}</p>
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                    {item.location.code}
                  </td>
                  <td className="py-3 pr-4 text-right font-medium">
                    {item.quantity} {item.product.unit}
                  </td>
                  <td className="py-3 pr-4 text-right">{formatMoney(item.unitPrice, currency)}</td>
                  <td className="py-3 pr-4 text-right text-xs text-slate-600">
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

        <div className="mt-6 flex flex-wrap justify-between gap-4 border-t border-slate-200 pt-4">
          <div className="text-xs text-slate-500">
            <p>Recorded by: {sale.createdBy.name}</p>
            {sale.notes && <p className="mt-1">Notes: {sale.notes}</p>}
          </div>
          <div className="w-64 space-y-1.5 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span>{formatMoney(sale.subtotal, currency)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Discount</span>
              <span>-{formatMoney(sale.discountAmount, currency)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Tax / GST</span>
              <span>{formatMoney(sale.taxAmount, currency)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold text-slate-900">
              <span>Grand Total</span>
              <span>{formatMoney(sale.totalAmount, currency)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
