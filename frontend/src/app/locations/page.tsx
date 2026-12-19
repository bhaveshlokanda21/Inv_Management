"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Edit,
  FolderPlus,
  Layers,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Warehouse,
} from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";

type LocationType = "WAREHOUSE" | "ZONE" | "ROW" | "RACK" | "SHELF" | "DRAWER";

interface LocationNode {
  id: string;
  name: string;
  segmentCode: string;
  code: string;
  type: LocationType;
  parentId: string | null;
  warehouseId: string | null;
  path: string;
  description: string | null;
  capacity: number | null;
  status: "ACTIVE" | "ARCHIVED";
  totalUnits: number;
  productCount: number;
  childCount: number;
  children?: LocationNode[];
}

interface LocationInventoryItem {
  id: string;
  quantity: number;
  location: { id: string; code: string; path: string; type: string };
  product: {
    id: string;
    sku: string;
    name: string;
    brand: string;
    unit: string;
    minStockThreshold: number;
    category: { name: string };
  };
}

const LOCATION_TYPES: LocationType[] = ["WAREHOUSE", "ZONE", "ROW", "RACK", "SHELF", "DRAWER"];
const TYPE_RANK: Record<LocationType, number> = {
  WAREHOUSE: 1,
  ZONE: 2,
  ROW: 3,
  RACK: 4,
  SHELF: 5,
  DRAWER: 6,
};

export default function LocationsPage() {
  const { canManage, isAdmin } = useAuth();

  const [tree, setTree] = useState<LocationNode[]>([]);
  const [flatList, setFlatList] = useState<LocationNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const [selectedLoc, setSelectedLoc] = useState<LocationNode | null>(null);
  const didInitialExpandRef = React.useRef(false);
  const [locInventory, setLocInventory] = useState<LocationInventoryItem[]>([]);
  const [invLoading, setInvLoading] = useState(false);
  const [includeDescendants, setIncludeDescendants] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LocationNode | null>(null);
  const [formName, setFormName] = useState("");
  const [formSegment, setFormSegment] = useState("");
  const [formType, setFormType] = useState<LocationType>("WAREHOUSE");
  const [formParentId, setFormParentId] = useState<string>("");
  const [formCapacity, setFormCapacity] = useState<string>("");
  const [formDescription, setFormDescription] = useState("");
  const [saving, setSaving] = useState(false);

  const fetchLocations = useCallback(async () => {
    setLoading(true);
    try {
      const [treeRes, flatRes] = await Promise.all([
        apiRequest<LocationNode[]>("/locations?view=tree"),
        apiRequest<LocationNode[]>(
          search.trim()
            ? `/locations?search=${encodeURIComponent(search.trim())}`
            : "/locations"
        ),
      ]);
      setTree(treeRes.data);
      setFlatList(flatRes.data);

      // Expand first levels by default on initial load only
      if (!didInitialExpandRef.current && treeRes.data.length > 0) {
        didInitialExpandRef.current = true;
        const initialExpand = new Set<string>();
        const collectExpand = (nodes: LocationNode[], depth: number) => {
          for (const n of nodes) {
            if (depth < 3) {
              initialExpand.add(n.id);
              if (n.children) collectExpand(n.children, depth + 1);
            }
          }
        };
        collectExpand(treeRes.data, 0);
        setExpanded(initialExpand);
        setSelectedLoc((prev) => prev ?? treeRes.data[0]);
      } else {
        setSelectedLoc((prev) =>
          prev ? flatRes.data.find((l) => l.id === prev.id) || prev : null
        );
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    fetchLocations();
  }, [fetchLocations]);

  const fetchLocationInventory = useCallback(async () => {
    if (!selectedLoc) return;
    setInvLoading(true);
    try {
      const res = await apiRequest<{ location: LocationNode; items: LocationInventoryItem[] }>(
        `/locations/${selectedLoc.id}/inventory?includeDescendants=${includeDescendants}`
      );
      setLocInventory(res.data.items);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setInvLoading(false);
    }
  }, [selectedLoc, includeDescendants]);

  useEffect(() => {
    fetchLocationInventory();
  }, [fetchLocationInventory]);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openAddWarehouse = () => {
    setEditing(null);
    setFormName("");
    setFormSegment("");
    setFormType("WAREHOUSE");
    setFormParentId("");
    setFormCapacity("");
    setFormDescription("");
    setModalOpen(true);
  };

  const openAddChild = (parent: LocationNode) => {
    const nextRank = Math.min(6, TYPE_RANK[parent.type] + 1);
    const defaultType =
      (Object.keys(TYPE_RANK).find((k) => TYPE_RANK[k as LocationType] === nextRank) as LocationType) ||
      "DRAWER";
    setEditing(null);
    setFormName("");
    setFormSegment("");
    setFormType(defaultType);
    setFormParentId(parent.id);
    setFormCapacity("");
    setFormDescription("");
    setModalOpen(true);
  };

  const openEdit = (loc: LocationNode) => {
    setEditing(loc);
    setFormName(loc.name);
    setFormSegment(loc.segmentCode);
    setFormType(loc.type);
    setFormParentId(loc.parentId || "");
    setFormCapacity(loc.capacity ? String(loc.capacity) : "");
    setFormDescription(loc.description || "");
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: formName,
        segmentCode: formSegment,
        type: formType,
        parentId: formType === "WAREHOUSE" ? null : formParentId || null,
        capacity: formCapacity ? Number(formCapacity) : null,
        description: formDescription || null,
      };
      if (editing) {
        const res = await apiRequest<LocationNode>(`/locations/${editing.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        toast.success(`Updated location ${res.data.code}`);
        setSelectedLoc(res.data);
      } else {
        const res = await apiRequest<LocationNode>("/locations", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast.success(`Created location ${res.data.code}`);
        if (formParentId) {
          setExpanded((prev) => new Set(prev).add(formParentId));
        }
        setSelectedLoc(res.data);
      }
      setModalOpen(false);
      fetchLocations();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async (loc: LocationNode) => {
    try {
      await apiRequest(`/locations/${loc.id}/archive`, { method: "PATCH" });
      toast.success(loc.status === "ACTIVE" ? "Location archived" : "Location restored");
      fetchLocations();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const renderTreeNodes = (nodes: LocationNode[], depth = 0) => {
    return nodes.map((node) => {
      const hasChildren = (node.children?.length || 0) > 0;
      const isExpanded = expanded.has(node.id);
      const isSelected = selectedLoc?.id === node.id;

      return (
        <div key={node.id}>
          <div
            onClick={() => setSelectedLoc(node)}
            style={{ paddingLeft: `${depth * 16 + 10}px` }}
            className={`group flex cursor-pointer items-center justify-between gap-2 rounded-lg py-1.5 pr-2.5 text-sm transition-colors ${
              isSelected ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(node.id);
                  }}
                  className={`rounded p-0.5 ${isSelected ? "hover:bg-slate-800" : "hover:bg-slate-200"}`}
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <span className="inline-block w-4.5" />
              )}

              {node.type === "WAREHOUSE" ? (
                <Warehouse className="h-3.5 w-3.5 shrink-0 opacity-80" />
              ) : (
                <MapPin className="h-3.5 w-3.5 shrink-0 opacity-70" />
              )}

              <span className="truncate font-medium">{node.name}</span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                  isSelected ? "bg-slate-800 text-slate-200" : "bg-slate-100 text-slate-500"
                }`}
              >
                {node.type}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {node.totalUnits > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    isSelected ? "bg-slate-700 text-white" : "bg-slate-200/80 text-slate-700"
                  }`}
                >
                  {node.totalUnits}
                </span>
              )}
              {canManage && node.type !== "DRAWER" && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openAddChild(node);
                  }}
                  title="Add Child Location"
                  className={`hidden rounded p-1 group-hover:inline-flex ${
                    isSelected ? "hover:bg-slate-800" : "hover:bg-slate-200"
                  }`}
                >
                  <Plus className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {hasChildren && isExpanded && (
            <div>{renderTreeNodes(node.children!, depth + 1)}</div>
          )}
        </div>
      );
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Warehouses & Storage Locations
          </h1>
          <p className="text-sm text-slate-500">
            Hierarchical bin architecture: Warehouse → Zone → Row → Rack → Shelf → Drawer
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openAddWarehouse}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            New Warehouse
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Tree / Search Panel */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-5">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search location code or path..."
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm focus:border-slate-400 focus:outline-none"
            />
          </div>

          {loading ? (
            <div className="h-64 animate-pulse rounded-lg bg-slate-100" />
          ) : search.trim() ? (
            <div className="max-h-[540px] space-y-1 overflow-y-auto">
              {flatList.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">No matching locations.</p>
              ) : (
                flatList.map((loc) => (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => setSelectedLoc(loc)}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs ${
                      selectedLoc?.id === loc.id
                        ? "bg-slate-900 text-white"
                        : "hover:bg-slate-100 text-slate-800"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-semibold">{loc.code}</p>
                      <p className="truncate opacity-75">{loc.path}</p>
                    </div>
                    <span className="ml-2 shrink-0 rounded bg-white/15 px-1.5 py-0.5 font-medium">
                      {loc.totalUnits} units
                    </span>
                  </button>
                ))
              )}
            </div>
          ) : (
            <div className="max-h-[540px] space-y-0.5 overflow-y-auto">
              {tree.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  No warehouses created yet.
                </p>
              ) : (
                renderTreeNodes(tree)
              )}
            </div>
          )}
        </div>

        {/* Right Selected Location Details & Inventory */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
          {!selectedLoc ? (
            <div className="flex h-64 flex-col items-center justify-center text-center text-slate-500">
              <Layers className="mb-2 h-8 w-8 text-slate-300" />
              <p className="text-sm font-medium text-slate-700">Select a storage location</p>
              <p className="text-xs">Click any warehouse, rack, shelf, or drawer to inspect its parts.</p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-white">
                      {selectedLoc.code}
                    </span>
                    <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {selectedLoc.type}
                    </span>
                  </div>
                  <h2 className="mt-2 text-base font-semibold text-slate-900">
                    {selectedLoc.path}
                  </h2>
                  {selectedLoc.description && (
                    <p className="mt-1 text-xs text-slate-500">{selectedLoc.description}</p>
                  )}
                </div>

                {canManage && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {selectedLoc.type !== "DRAWER" && (
                      <button
                        type="button"
                        onClick={() => openAddChild(selectedLoc)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                        Add Sub-Location
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(selectedLoc)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Edit className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleArchive(selectedLoc)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {selectedLoc.status === "ACTIVE" ? (
                          <>
                            <Archive className="h-3.5 w-3.5" /> Archive
                          </>
                        ) : (
                          <>
                            <RotateCcw className="h-3.5 w-3.5" /> Restore
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Parts Stored Here ({locInventory.length})
                </h3>
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={includeDescendants}
                    onChange={(e) => setIncludeDescendants(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Include child racks/drawers
                </label>
              </div>

              {invLoading ? (
                <div className="h-40 animate-pulse rounded-lg bg-slate-100" />
              ) : locInventory.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
                  No spare parts currently stored in this location.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-3">Part / SKU</th>
                        <th className="py-2 pr-3">Exact Bin</th>
                        <th className="py-2 text-right">Qty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {locInventory.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2.5 pr-3">
                            <Link
                              href={`/products/${item.product.id}`}
                              className="font-medium text-slate-900 hover:underline"
                            >
                              {item.product.name}
                            </Link>
                            <p className="text-xs text-slate-500">
                              <span className="font-mono">{item.product.sku}</span> •{" "}
                              {item.product.brand}
                            </p>
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-xs text-slate-600">
                            {item.location.code}
                          </td>
                          <td className="py-2.5 text-right font-semibold text-slate-900">
                            {item.quantity} {item.product.unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Create/Edit Location Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Location (${editing.code})` : "Create Storage Location"}
        subtitle="Hierarchy: Warehouse → Zone → Row → Rack → Shelf → Drawer"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Location Type *
              </label>
              <select
                value={formType}
                onChange={(e) => setFormType(e.target.value as LocationType)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                {LOCATION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Parent Location {formType === "WAREHOUSE" ? "(None for Root)" : "*"}
              </label>
              <select
                disabled={formType === "WAREHOUSE"}
                required={formType !== "WAREHOUSE"}
                value={formType === "WAREHOUSE" ? "" : formParentId}
                onChange={(e) => setFormParentId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:bg-slate-100"
              >
                <option value="">Select parent</option>
                {flatList
                  .filter(
                    (l) =>
                      TYPE_RANK[l.type] < TYPE_RANK[formType] &&
                      (!editing || l.id !== editing.id)
                  )
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} ({l.type})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Name *</label>
              <input
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Drawer 04"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Code Segment *
              </label>
              <input
                required
                value={formSegment}
                onChange={(e) => setFormSegment(e.target.value.toUpperCase())}
                placeholder="e.g. DRAWER-04"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm uppercase"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Capacity (Optional Units)
              </label>
              <input
                type="number"
                min={1}
                value={formCapacity}
                onChange={(e) => setFormCapacity(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Notes</label>
              <input
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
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
              {saving ? "Saving..." : editing ? "Update Location" : "Create Location"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
