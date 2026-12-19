"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Archive, Edit, FolderTree, Package, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { formatMoney } from "@/lib/format";

interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  parent: { id: string; name: string } | null;
  status: "ACTIVE" | "ARCHIVED";
  _count: { products: number; children: number };
}

interface CategoryProduct {
  id: string;
  sku: string;
  name: string;
  brand: string;
  totalQuantity: number;
  sellingPrice: string;
  unit: string;
}

export default function CategoriesPage() {
  const { canManage, isAdmin, settings } = useAuth();
  const currency = settings?.currencySymbol || "₹";

  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [includeArchived, setIncludeArchived] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryRow | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [parentId, setParentId] = useState("");
  const [saving, setSaving] = useState(false);

  const [productsModalOpen, setProductsModalOpen] = useState(false);
  const [selectedCategoryName, setSelectedCategoryName] = useState("");
  const [categoryProducts, setCategoryProducts] = useState<CategoryProduct[]>([]);

  const fetchCategories = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<CategoryRow[]>(
        `/categories?includeArchived=${includeArchived}`
      );
      setCategories(res.data);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [includeArchived]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const openCreate = (defaultParentId = "") => {
    setEditing(null);
    setName("");
    setDescription("");
    setParentId(defaultParentId);
    setModalOpen(true);
  };

  const openEdit = (cat: CategoryRow) => {
    setEditing(cat);
    setName(cat.name);
    setDescription(cat.description || "");
    setParentId(cat.parentId || "");
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiRequest(`/categories/${editing.id}`, {
          method: "PUT",
          body: JSON.stringify({
            name,
            description: description || null,
            parentId: parentId || null,
          }),
        });
        toast.success("Category updated");
      } else {
        await apiRequest("/categories", {
          method: "POST",
          body: JSON.stringify({
            name,
            description: description || null,
            parentId: parentId || null,
          }),
        });
        toast.success("Category created");
      }
      setModalOpen(false);
      fetchCategories();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async (cat: CategoryRow) => {
    try {
      await apiRequest(`/categories/${cat.id}/archive`, { method: "PATCH" });
      toast.success(cat.status === "ACTIVE" ? "Category archived" : "Category restored");
      fetchCategories();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const viewProducts = async (cat: CategoryRow) => {
    try {
      const res = await apiRequest<{ category: CategoryRow; products: CategoryProduct[] }>(
        `/categories/${cat.id}/products`
      );
      setSelectedCategoryName(cat.name);
      setCategoryProducts(res.data.products);
      setProductsModalOpen(true);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const rootCategories = categories.filter((c) => !c.parentId);
  const childrenByParent = new Map<string, CategoryRow[]>();
  for (const c of categories) {
    if (c.parentId) {
      const arr = childrenByParent.get(c.parentId) || [];
      arr.push(c);
      childrenByParent.set(c.parentId, arr);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Categories</h1>
          <p className="text-sm text-slate-500">
            Organize spare parts by primary system and subcategories
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              className="rounded border-slate-300"
            />
            Show Archived
          </label>
          {canManage && (
            <button
              type="button"
              onClick={() => openCreate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Add Category
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
      ) : rootCategories.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center shadow-xs">
          <p className="text-sm font-medium text-slate-700">No categories created yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Create your first spare parts category (e.g., Engine Components, Brake Systems, Filters) to organize products.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rootCategories.map((cat) => {
            const subs = childrenByParent.get(cat.id) || [];
            return (
              <div
                key={cat.id}
                className={`flex flex-col justify-between rounded-xl border bg-white p-5 shadow-xs ${
                  cat.status === "ARCHIVED" ? "border-slate-200 opacity-65" : "border-slate-200"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="rounded-lg bg-slate-100 p-2 text-slate-700">
                        <FolderTree className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">{cat.name}</h3>
                        <p className="text-xs text-slate-500">
                          {cat._count.products} direct parts • {subs.length} subcategories
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => openEdit(cat)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title="Edit"
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleArchive(cat)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title={cat.status === "ACTIVE" ? "Archive" : "Restore"}
                        >
                          {cat.status === "ACTIVE" ? (
                            <Archive className="h-3.5 w-3.5" />
                          ) : (
                            <RotateCcw className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  {cat.description && (
                    <p className="mt-2.5 text-xs text-slate-600">{cat.description}</p>
                  )}

                  {subs.length > 0 && (
                    <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Subcategories
                      </p>
                      {subs.map((sub) => (
                        <div
                          key={sub.id}
                          className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => viewProducts(sub)}
                            className="font-medium text-slate-800 hover:underline"
                          >
                            {sub.name}{" "}
                            <span className="text-slate-400">({sub._count.products})</span>
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openEdit(sub)}
                              className="text-slate-400 hover:text-slate-700"
                            >
                              <Edit className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                  <button
                    type="button"
                    onClick={() => viewProducts(cat)}
                    className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900"
                  >
                    <Package className="h-3.5 w-3.5" />
                    View Parts
                  </button>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => openCreate(cat.id)}
                      className="font-medium text-slate-600 hover:text-slate-900"
                    >
                      + Add Subcategory
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit Category" : "Create Category"}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Name *</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Brake Systems"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Parent Category (Optional)
            </label>
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="">Top-Level Category</option>
              {categories
                .filter((c) => !editing || c.id !== editing.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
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
              {saving ? "Saving..." : "Save Category"}
            </button>
          </div>
        </form>
      </Modal>

      {/* View Products Modal */}
      <Modal
        open={productsModalOpen}
        onClose={() => setProductsModalOpen(false)}
        title={`Parts in ${selectedCategoryName}`}
        maxWidthClass="max-w-2xl"
      >
        {categoryProducts.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            No active parts in this category yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {categoryProducts.map((p) => (
              <div key={p.id} className="flex items-center justify-between py-2.5 text-sm">
                <div>
                  <Link
                    href={`/products/${p.id}`}
                    className="font-medium text-slate-900 hover:underline"
                  >
                    {p.name}
                  </Link>
                  <p className="text-xs text-slate-500">
                    <span className="font-mono">{p.sku}</span> • {p.brand}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-slate-900">
                    {formatMoney(p.sellingPrice, currency)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {p.totalQuantity} {p.unit}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
