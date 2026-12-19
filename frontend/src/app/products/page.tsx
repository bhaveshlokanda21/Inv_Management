"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { ColumnDef } from "@tanstack/react-table";
import {
  Archive,
  Download,
  Edit,
  Eye,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Upload,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { DataTable } from "@/components/DataTable";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/context/AuthContext";
import { apiRequest, downloadCsv } from "@/lib/api";
import { formatMoney, getStockBadge } from "@/lib/format";

interface CategoryOption {
  id: string;
  name: string;
  parentId: string | null;
}

interface LocationOption {
  id: string;
  code: string;
  path: string;
  type: string;
}

interface ProductRow {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  categoryId: string;
  category: { id: string; name: string };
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
  status: "ACTIVE" | "ARCHIVED";
  inventories: Array<{
    quantity: number;
    location: { id: string; code: string; path: string };
  }>;
}

const productFormSchema = z.object({
  sku: z.string().trim().min(1, "SKU is required"),
  name: z.string().trim().min(2, "Product name is required"),
  description: z.string().trim().optional(),
  categoryId: z.string().min(1, "Category is required"),
  brand: z.string().trim().min(1, "Brand is required"),
  vehicleMake: z.string().trim().optional(),
  vehicleModel: z.string().trim().optional(),
  vehicleYear: z.string().trim().optional(),
  partNumber: z.string().trim().optional(),
  barcode: z.string().trim().optional(),
  purchasePrice: z.coerce.number().min(0),
  sellingPrice: z.coerce.number().min(0),
  minStockThreshold: z.coerce.number().int().min(0),
  unit: z.string().trim().min(1),
  initialLocationId: z.string().optional(),
  initialQuantity: z.coerce.number().int().min(0).optional(),
});

type ProductFormValues = z.infer<typeof productFormSchema>;

const CSV_TEMPLATE =
  "sku,name,category,brand,partNumber,barcode,vehicleMake,vehicleModel,vehicleYear,purchasePrice,sellingPrice,minStockThreshold,unit,description\n" +
  "FLT-CAB-01,Activated Carbon Cabin Filter,Filters,Bosch,BSH-1987432,8901001999001,Hyundai,i20,2018-2024,320,540,10,PCS,Cabin pollen and odor filter";

export default function ProductsPage() {
  const { settings, canManage } = useAuth();
  const currency = settings?.currencySymbol || "₹";

  const [products, setProducts] = useState<ProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });

  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [brand, setBrand] = useState("");
  const [stockStatus, setStockStatus] = useState("");
  const [statusFilter, setStatusFilter] = useState("ACTIVE");
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [locations, setLocations] = useState<LocationOption[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [saving, setSaving] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [importing, setImporting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      unit: "PCS",
      minStockThreshold: 5,
      purchasePrice: 0,
      sellingPrice: 0,
      initialQuantity: 0,
    },
  });

  const loadMetadata = useCallback(async () => {
    try {
      const [catRes, brandRes, locRes] = await Promise.all([
        apiRequest<CategoryOption[]>("/categories"),
        apiRequest<string[]>("/products/brands"),
        apiRequest<LocationOption[]>("/locations"),
      ]);
      setCategories(catRes.data);
      setBrands(brandRes.data);
      setLocations(locRes.data);
    } catch {
      // ignore non-critical metadata load error
    }
  }, []);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20",
        status: statusFilter,
        sortBy,
        sortOrder,
      });
      if (search.trim()) params.set("search", search.trim());
      if (categoryId) params.set("categoryId", categoryId);
      if (brand) params.set("brand", brand);
      if (stockStatus) params.set("stockStatus", stockStatus);

      const res = await apiRequest<ProductRow[]>(`/products?${params.toString()}`);
      setProducts(res.data);
      if (res.meta) setMeta(res.meta);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [page, search, categoryId, brand, stockStatus, statusFilter, sortBy, sortOrder]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    const t = setTimeout(fetchProducts, 150);
    return () => clearTimeout(t);
  }, [fetchProducts]);

  const openCreate = () => {
    setEditing(null);
    reset({
      sku: "",
      name: "",
      description: "",
      categoryId: categories[0]?.id || "",
      brand: "",
      vehicleMake: "",
      vehicleModel: "",
      vehicleYear: "",
      partNumber: "",
      barcode: "",
      purchasePrice: 0,
      sellingPrice: 0,
      minStockThreshold: 5,
      unit: "PCS",
      initialLocationId: "",
      initialQuantity: 0,
    });
    setModalOpen(true);
  };

  const openEdit = (p: ProductRow) => {
    setEditing(p);
    reset({
      sku: p.sku,
      name: p.name,
      description: p.description || "",
      categoryId: p.categoryId,
      brand: p.brand,
      vehicleMake: p.vehicleMake || "",
      vehicleModel: p.vehicleModel || "",
      vehicleYear: p.vehicleYear || "",
      partNumber: p.partNumber || "",
      barcode: p.barcode || "",
      purchasePrice: Number(p.purchasePrice),
      sellingPrice: Number(p.sellingPrice),
      minStockThreshold: p.minStockThreshold,
      unit: p.unit,
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: ProductFormValues) => {
    setSaving(true);
    try {
      if (editing) {
        await apiRequest(`/products/${editing.id}`, {
          method: "PUT",
          body: JSON.stringify({
            sku: values.sku,
            name: values.name,
            description: values.description || null,
            categoryId: values.categoryId,
            brand: values.brand,
            vehicleMake: values.vehicleMake || null,
            vehicleModel: values.vehicleModel || null,
            vehicleYear: values.vehicleYear || null,
            partNumber: values.partNumber || null,
            barcode: values.barcode || null,
            purchasePrice: values.purchasePrice,
            sellingPrice: values.sellingPrice,
            minStockThreshold: values.minStockThreshold,
            unit: values.unit,
          }),
        });
        toast.success("Product updated");
      } else {
        const payload: Record<string, unknown> = {
          sku: values.sku,
          name: values.name,
          description: values.description || null,
          categoryId: values.categoryId,
          brand: values.brand,
          vehicleMake: values.vehicleMake || null,
          vehicleModel: values.vehicleModel || null,
          vehicleYear: values.vehicleYear || null,
          partNumber: values.partNumber || null,
          barcode: values.barcode || null,
          purchasePrice: values.purchasePrice,
          sellingPrice: values.sellingPrice,
          minStockThreshold: values.minStockThreshold,
          unit: values.unit,
        };
        if (values.initialLocationId && values.initialQuantity && values.initialQuantity > 0) {
          payload.initialStock = {
            locationId: values.initialLocationId,
            quantity: values.initialQuantity,
          };
        }
        await apiRequest("/products", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast.success("Product created");
      }
      setModalOpen(false);
      await Promise.all([fetchProducts(), loadMetadata()]);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async (p: ProductRow) => {
    try {
      await apiRequest(`/products/${p.id}/archive`, { method: "PATCH" });
      toast.success(p.status === "ACTIVE" ? "Product archived" : "Product restored");
      fetchProducts();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleExport = async () => {
    try {
      const params = new URLSearchParams({ status: statusFilter });
      if (search.trim()) params.set("search", search.trim());
      if (categoryId) params.set("categoryId", categoryId);
      if (brand) params.set("brand", brand);
      await downloadCsv(`/products/export?${params.toString()}`, "autospare-products.csv");
      toast.success("Products exported to CSV");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ""));
    };
    reader.readAsText(file);
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvText.trim()) {
      toast.error("Provide CSV data or select a file");
      return;
    }
    setImporting(true);
    try {
      const res = await apiRequest<{ created: number; updated: number; total: number }>(
        "/products/import",
        {
          method: "POST",
          body: JSON.stringify({ csvContent: csvText }),
        }
      );
      toast.success(
        `Imported ${res.data.total} rows (${res.data.created} created, ${res.data.updated} updated)`
      );
      setImportOpen(false);
      setCsvText("");
      await Promise.all([fetchProducts(), loadMetadata()]);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setImporting(false);
    }
  };

  const columns = useMemo<ColumnDef<ProductRow>[]>(
    () => [
      {
        accessorKey: "sku",
        header: "Part / SKU",
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div>
              <Link
                href={`/products/${p.id}`}
                className="font-medium text-slate-900 hover:underline"
              >
                {p.name}
              </Link>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                  {p.sku}
                </span>
                <span>{p.brand}</span>
                {p.partNumber && <span className="font-mono">• #{p.partNumber}</span>}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "category",
        header: "Category & Fitment",
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="text-xs">
              <p className="font-medium text-slate-800">{p.category.name}</p>
              <p className="text-slate-500">
                {p.vehicleMake || "Universal"}
                {p.vehicleModel ? ` ${p.vehicleModel}` : ""}
                {p.vehicleYear ? ` (${p.vehicleYear})` : ""}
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
          if (!invs || invs.length === 0) {
            return <span className="text-xs text-slate-400">Unassigned / 0</span>;
          }
          return (
            <div className="flex max-w-56 flex-wrap gap-1">
              {invs.slice(0, 3).map((inv) => (
                <span
                  key={inv.location.id}
                  title={inv.location.path}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
                >
                  <MapPin className="h-2.5 w-2.5 text-slate-400" />
                  {inv.location.code}: {inv.quantity}
                </span>
              ))}
              {invs.length > 3 && (
                <span className="text-[10px] text-slate-500">+{invs.length - 3} more</span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "sellingPrice",
        header: "Price (Buy / Sell)",
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="text-xs">
              <p className="font-semibold text-slate-900">
                {formatMoney(p.sellingPrice, currency)}
              </p>
              <p className="text-slate-500">Cost: {formatMoney(p.purchasePrice, currency)}</p>
            </div>
          );
        },
      },
      {
        accessorKey: "totalQuantity",
        header: "Stock",
        cell: ({ row }) => {
          const p = row.original;
          const badge = getStockBadge(p.totalQuantity, p.minStockThreshold);
          return (
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                {p.totalQuantity} <span className="text-xs font-normal text-slate-500">{p.unit}</span>
              </p>
              <span
                className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.className}`}
              >
                {badge.label}
              </span>
            </div>
          );
        },
      },
      {
        id: "actions",
        header: "Actions",
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex items-center gap-1">
              <Link
                href={`/products/${p.id}`}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                title="View Details"
              >
                <Eye className="h-4 w-4" />
              </Link>
              {canManage && (
                <>
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    title="Edit Product"
                  >
                    <Edit className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleArchive(p)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    title={p.status === "ACTIVE" ? "Archive Product" : "Restore Product"}
                  >
                    {p.status === "ACTIVE" ? (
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
    [canManage, currency]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Products Catalog</h1>
          <p className="text-sm text-slate-500">
            Manage spare parts, OEM part numbers, vehicle compatibility, and pricing
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Upload className="h-4 w-4" />
                Import CSV
              </button>
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                Add Product
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search SKU, name, part #, barcode, vehicle..."
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm focus:border-slate-400 focus:outline-none"
          />
        </div>

        <select
          value={categoryId}
          onChange={(e) => {
            setPage(1);
            setCategoryId(e.target.value);
          }}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={brand}
          onChange={(e) => {
            setPage(1);
            setBrand(e.target.value);
          }}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
        >
          <option value="">All Brands</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>

        <select
          value={stockStatus}
          onChange={(e) => {
            setPage(1);
            setStockStatus(e.target.value);
          }}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
        >
          <option value="">All Stock Status</option>
          <option value="in_stock">In Stock</option>
          <option value="low_stock">Low Stock</option>
          <option value="out_of_stock">Out of Stock</option>
        </select>

        <div className="flex gap-2">
          <select
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [f, o] = e.target.value.split(":");
              setSortBy(f);
              setSortOrder(o as "asc" | "desc");
            }}
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm focus:border-slate-400 focus:outline-none"
          >
            <option value="createdAt:desc">Newest</option>
            <option value="name:asc">Name A-Z</option>
            <option value="sellingPrice:asc">Price Low-High</option>
            <option value="sellingPrice:desc">Price High-Low</option>
            <option value="totalQuantity:asc">Qty Low-High</option>
            <option value="totalQuantity:desc">Qty High-Low</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm focus:border-slate-400 focus:outline-none"
          >
            <option value="ACTIVE">Active</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={products}
        loading={loading}
        emptyTitle="No automobile parts found"
        emptyDescription="Add a part or adjust your search and filter criteria."
        pagination={{
          page: meta.page,
          limit: meta.limit,
          total: meta.total,
          totalPages: meta.totalPages,
          onPageChange: setPage,
        }}
      />

      {/* Add/Edit Product Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Product (${editing.sku})` : "Add Automobile Spare Part"}
        subtitle="Enter part identification, vehicle compatibility, and pricing"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">SKU *</label>
              <input
                {...register("sku")}
                placeholder="e.g. BP-001"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm uppercase focus:border-slate-400 focus:outline-none"
              />
              {errors.sku && <p className="mt-1 text-xs text-red-600">{errors.sku.message}</p>}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Category *</label>
              <select
                {...register("categoryId")}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              >
                <option value="">Select category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {errors.categoryId && (
                <p className="mt-1 text-xs text-red-600">{errors.categoryId.message}</p>
              )}
              {categories.length === 0 && (
                <p className="mt-1 text-xs text-amber-700">
                  No categories yet.{" "}
                  <Link href="/categories" className="underline">
                    Create a category first
                  </Link>
                  .
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Product Name *
              </label>
              <input
                {...register("name")}
                placeholder="e.g. Ceramic Front Brake Pads (Set of 4)"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
              {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name.message}</p>}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Brand / Manufacturer *
              </label>
              <input
                {...register("brand")}
                placeholder="e.g. Bosch, Brembo, NGK"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
              {errors.brand && <p className="mt-1 text-xs text-red-600">{errors.brand.message}</p>}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                OEM / Part Number
              </label>
              <input
                {...register("partNumber")}
                placeholder="e.g. BRM-P30098"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Barcode</label>
              <input
                {...register("barcode")}
                placeholder="Optional EAN/UPC barcode"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Compatible Vehicle Make
              </label>
              <input
                {...register("vehicleMake")}
                placeholder="e.g. Hyundai, Toyota, Maruti"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Compatible Vehicle Model
              </label>
              <input
                {...register("vehicleModel")}
                placeholder="e.g. Creta / Seltos"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Vehicle Year / Notes
              </label>
              <input
                {...register("vehicleYear")}
                placeholder="e.g. 2019-2025"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Purchase Price ({currency}) *
              </label>
              <input
                type="number"
                step="0.01"
                {...register("purchasePrice")}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Selling Price ({currency}) *
              </label>
              <input
                type="number"
                step="0.01"
                {...register("sellingPrice")}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Min Stock Threshold *
              </label>
              <input
                type="number"
                {...register("minStockThreshold")}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Unit of Measurement *
              </label>
              <select
                {...register("unit")}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              >
                <option value="PCS">PCS</option>
                <option value="SET">SET</option>
                <option value="PAIR">PAIR</option>
                <option value="CAN">CAN</option>
                <option value="BTL">BTL</option>
                <option value="LTR">LTR</option>
                <option value="BOX">BOX</option>
                <option value="KG">KG</option>
              </select>
            </div>

            {!editing && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Opening Stock Location (Optional)
                  </label>
                  <select
                    {...register("initialLocationId")}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
                  >
                    <option value="">None (Add later via Purchase)</option>
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.code} — {loc.path}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Opening Quantity
                  </label>
                  <input
                    type="number"
                    min={0}
                    {...register("initialQuantity")}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
                  />
                </div>
              </>
            )}

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">Description</label>
              <textarea
                rows={2}
                {...register("description")}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? "Saving..." : editing ? "Save Changes" : "Create Product"}
            </button>
          </div>
        </form>
      </Modal>

      {/* CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Products via CSV"
        subtitle="Upload a CSV file or paste CSV rows matching existing category names"
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleImportSubmit} className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <span className="text-slate-600">
              Need the exact column headers? Download or insert sample CSV.
            </span>
            <button
              type="button"
              onClick={() => setCsvText(CSV_TEMPLATE)}
              className="font-medium text-slate-900 underline"
            >
              Load Sample CSV
            </button>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Select CSV File
            </label>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvFile}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:file:bg-slate-800"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">CSV Content</label>
            <textarea
              rows={7}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="sku,name,category,brand,..."
              className="w-full rounded-lg border border-slate-200 p-3 font-mono text-xs focus:border-slate-400 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={importing}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {importing ? "Importing..." : "Run Import"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
