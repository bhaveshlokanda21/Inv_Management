"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";
import { Archive, Edit, Eye, Plus, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/DataTable";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";

interface SupplierRow {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string;
  email: string | null;
  address: string | null;
  gstin: string | null;
  notes: string | null;
  status: "ACTIVE" | "ARCHIVED";
  _count: { purchases: number };
}

interface SupplierDetail extends SupplierRow {
  purchases: Array<{
    id: string;
    purchaseNumber: string;
    purchaseDate: string;
    status: string;
    totalAmount: string;
  }>;
  productsSupplied: Array<{
    id: string;
    sku: string;
    name: string;
    brand: string;
    totalOrdered: number;
    lastUnitPrice: string;
  }>;
}

export default function SuppliersPage() {
  const { canManage, settings } = useAuth();
  const currency = settings?.currencySymbol || "₹";

  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ACTIVE");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierRow | null>(null);
  const [form, setForm] = useState({
    name: "",
    contactPerson: "",
    phone: "",
    email: "",
    address: "",
    gstin: "",
    notes: "",
  });
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState<SupplierDetail | null>(null);

  const fetchSuppliers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "20", status });
      if (search.trim()) params.set("search", search.trim());
      const res = await apiRequest<SupplierRow[]>(`/suppliers?${params.toString()}`);
      setSuppliers(res.data);
      if (res.meta) setMeta(res.meta);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    const t = setTimeout(fetchSuppliers, 150);
    return () => clearTimeout(t);
  }, [fetchSuppliers]);

  const openCreate = () => {
    setEditing(null);
    setForm({ name: "", contactPerson: "", phone: "", email: "", address: "", gstin: "", notes: "" });
    setModalOpen(true);
  };

  const openEdit = (sup: SupplierRow) => {
    setEditing(sup);
    setForm({
      name: sup.name,
      contactPerson: sup.contactPerson || "",
      phone: sup.phone,
      email: sup.email || "",
      address: sup.address || "",
      gstin: sup.gstin || "",
      notes: sup.notes || "",
    });
    setModalOpen(true);
  };

  const openDetails = async (id: string) => {
    try {
      const res = await apiRequest<SupplierDetail>(`/suppliers/${id}`);
      setDetail(res.data);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiRequest(`/suppliers/${editing.id}`, {
          method: "PUT",
          body: JSON.stringify(form),
        });
        toast.success("Supplier updated");
      } else {
        await apiRequest("/suppliers", {
          method: "POST",
          body: JSON.stringify(form),
        });
        toast.success("Supplier added");
      }
      setModalOpen(false);
      fetchSuppliers();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async (sup: SupplierRow) => {
    try {
      await apiRequest(`/suppliers/${sup.id}/archive`, { method: "PATCH" });
      toast.success(sup.status === "ACTIVE" ? "Supplier archived" : "Supplier restored");
      fetchSuppliers();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const columns = useMemo<ColumnDef<SupplierRow>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Supplier",
        cell: ({ row }) => (
          <div>
            <button
              type="button"
              onClick={() => openDetails(row.original.id)}
              className="font-medium text-slate-900 hover:underline"
            >
              {row.original.name}
            </button>
            <p className="text-xs text-slate-500">
              {row.original.contactPerson || "—"} {row.original.gstin ? `• GSTIN: ${row.original.gstin}` : ""}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "phone",
        header: "Contact",
        cell: ({ row }) => (
          <div className="text-xs">
            <p className="font-medium text-slate-800">{row.original.phone}</p>
            <p className="text-slate-500">{row.original.email || "—"}</p>
          </div>
        ),
      },
      {
        accessorKey: "address",
        header: "Address",
        cell: ({ row }) => (
          <span className="line-clamp-2 max-w-64 text-xs text-slate-600">
            {row.original.address || "—"}
          </span>
        ),
      },
      {
        accessorKey: "_count.purchases",
        header: "Orders",
        cell: ({ row }) => (
          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
            {row.original._count.purchases} POs
          </span>
        ),
      },
      {
        id: "actions",
        header: "Actions",
        enableSorting: false,
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => openDetails(s.id)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                title="View Details"
              >
                <Eye className="h-4 w-4" />
              </button>
              {canManage && (
                <>
                  <button
                    type="button"
                    onClick={() => openEdit(s)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    title="Edit"
                  >
                    <Edit className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleArchive(s)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    title={s.status === "ACTIVE" ? "Archive" : "Restore"}
                  >
                    {s.status === "ACTIVE" ? (
                      <Archive className="h-4 w-4" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                  </button>
                </>
              )}
            </div>
          );
        },
      },
    ],
    [canManage]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Suppliers</h1>
          <p className="text-sm text-slate-500">
            Manage OEM & aftermarket parts distributors, contacts, and supply history
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            Add Supplier
          </button>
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
            placeholder="Search supplier name, contact person, phone, GSTIN..."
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
          <option value="ACTIVE">Active</option>
          <option value="ARCHIVED">Archived</option>
        </select>
      </div>

      <DataTable
        columns={columns}
        data={suppliers}
        loading={loading}
        pagination={{ ...meta, onPageChange: setPage }}
      />

      {/* Add/Edit Supplier Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit Supplier" : "Add Supplier"}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Supplier Name *
              </label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Contact Person
              </label>
              <input
                value={form.contactPerson}
                onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Phone *</label>
              <input
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                GSTIN (Optional)
              </label>
              <input
                value={form.gstin}
                onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm uppercase"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">Address</label>
              <textarea
                rows={2}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">Notes</label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Supplier"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Supplier Detail Modal */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.name || ""}
        subtitle={`${detail?.phone || ""} ${detail?.gstin ? `• GSTIN ${detail.gstin}` : ""}`}
        maxWidthClass="max-w-3xl"
      >
        {detail && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs">
              <div>
                <span className="text-slate-500">Contact:</span>{" "}
                <strong className="text-slate-800">{detail.contactPerson || "—"}</strong>
              </div>
              <div>
                <span className="text-slate-500">Email:</span>{" "}
                <strong className="text-slate-800">{detail.email || "—"}</strong>
              </div>
              <div className="col-span-2">
                <span className="text-slate-500">Address:</span>{" "}
                <span className="text-slate-800">{detail.address || "—"}</span>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Purchase History ({detail.purchases.length})
              </h3>
              {detail.purchases.length === 0 ? (
                <p className="text-xs text-slate-500">No purchase orders placed yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {detail.purchases.map((p) => (
                    <Link
                      key={p.id}
                      href={`/purchases/${p.id}`}
                      onClick={() => setDetail(null)}
                      className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50"
                    >
                      <div>
                        <span className="font-mono font-semibold text-slate-900">
                          {p.purchaseNumber}
                        </span>
                        <span className="ml-2 text-slate-500">{formatDate(p.purchaseDate)}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          {p.status}
                        </span>
                        <span className="font-semibold text-slate-900">
                          {formatMoney(p.totalAmount, currency)}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Products Supplied ({detail.productsSupplied.length})
              </h3>
              {detail.productsSupplied.length === 0 ? (
                <p className="text-xs text-slate-500">No products supplied yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {detail.productsSupplied.map((prod) => (
                    <div
                      key={prod.id}
                      className="flex items-center justify-between px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-medium text-slate-900">{prod.name}</span>
                        <span className="ml-2 font-mono text-slate-500">{prod.sku}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-semibold text-slate-900">
                          {formatMoney(prod.lastUnitPrice, currency)}
                        </span>
                        <span className="ml-2 text-slate-500">({prod.totalOrdered} ordered)</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
