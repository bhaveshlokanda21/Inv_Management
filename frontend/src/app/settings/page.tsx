"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Shield, ShieldCheck, UserCheck, UserX } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/Modal";
import { useAuth, UserRole } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
}

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
  user: { name: string; email: string; role: string } | null;
}

export default function SettingsPage() {
  const { isAdmin, settings, refreshAuth } = useAuth();

  const [shopForm, setShopForm] = useState({
    shopName: "",
    shopAddress: "",
    shopPhone: "",
    shopEmail: "",
    gstin: "",
    currencyCode: "INR",
    currencySymbol: "₹",
    defaultTaxPercent: 18,
    allowNegativeStock: false,
    enableReservations: true,
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const [users, setUsers] = useState<UserRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRow | null>(null);
  const [uName, setUName] = useState("");
  const [uEmail, setUEmail] = useState("");
  const [uPassword, setUPassword] = useState("");
  const [uRole, setURole] = useState<UserRole>("EMPLOYEE");
  const [uSaving, setUSaving] = useState(false);

  useEffect(() => {
    if (settings) {
      setShopForm({
        shopName: settings.shopName,
        shopAddress: settings.shopAddress,
        shopPhone: settings.shopPhone,
        shopEmail: settings.shopEmail,
        gstin: settings.gstin || "",
        currencyCode: settings.currencyCode,
        currencySymbol: settings.currencySymbol,
        defaultTaxPercent: Number(settings.defaultTaxPercent),
        allowNegativeStock: settings.allowNegativeStock,
        enableReservations: settings.enableReservations,
      });
    }
  }, [settings]);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [usersRes, auditRes] = await Promise.all([
        apiRequest<UserRow[]>("/users"),
        apiRequest<AuditRow[]>("/audit-logs?limit=25"),
      ]);
      setUsers(usersRes.data);
      setAuditLogs(auditRes.data);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await apiRequest("/settings", {
        method: "PUT",
        body: JSON.stringify({
          ...shopForm,
          gstin: shopForm.gstin || null,
        }),
      });
      toast.success("Application settings saved");
      await refreshAuth();
      loadAdminData();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingSettings(false);
    }
  };

  const openCreateUser = () => {
    setEditingUser(null);
    setUName("");
    setUEmail("");
    setUPassword("");
    setURole("EMPLOYEE");
    setUserModalOpen(true);
  };

  const openEditUser = (u: UserRow) => {
    setEditingUser(u);
    setUName(u.name);
    setUEmail(u.email);
    setUPassword("");
    setURole(u.role);
    setUserModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUSaving(true);
    try {
      if (editingUser) {
        const payload: Record<string, unknown> = { name: uName, role: uRole };
        if (uPassword) payload.password = uPassword;
        await apiRequest(`/users/${editingUser.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        toast.success("User updated");
      } else {
        await apiRequest("/users", {
          method: "POST",
          body: JSON.stringify({
            name: uName,
            email: uEmail,
            password: uPassword,
            role: uRole,
          }),
        });
        toast.success("User created");
      }
      setUserModalOpen(false);
      loadAdminData();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setUSaving(false);
    }
  };

  const toggleUserActive = async (u: UserRow) => {
    try {
      await apiRequest(`/users/${u.id}`, {
        method: "PUT",
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      toast.success(u.isActive ? "User deactivated" : "User activated");
      loadAdminData();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Users & Settings</h1>
        <p className="text-sm text-slate-500">
          Shop profile, inventory override policy, user role access, and security audit logs
        </p>
      </div>

      {/* Shop & Inventory Policy Settings */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Shop Profile & Inventory Policies
            </h2>
            <p className="text-xs text-slate-500">
              {isAdmin
                ? "Configure store details, default GST, and stock policies"
                : "Read-only view (only Administrators can modify system settings)"}
            </p>
          </div>
          {isAdmin && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Admin Controls Enabled
            </span>
          )}
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Shop Name</label>
              <input
                disabled={!isAdmin}
                value={shopForm.shopName}
                onChange={(e) => setShopForm({ ...shopForm, shopName: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Shop Phone</label>
              <input
                disabled={!isAdmin}
                value={shopForm.shopPhone}
                onChange={(e) => setShopForm({ ...shopForm, shopPhone: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Shop Email</label>
              <input
                disabled={!isAdmin}
                value={shopForm.shopEmail}
                onChange={(e) => setShopForm({ ...shopForm, shopEmail: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">Address</label>
              <input
                disabled={!isAdmin}
                value={shopForm.shopAddress}
                onChange={(e) => setShopForm({ ...shopForm, shopAddress: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">GSTIN</label>
              <input
                disabled={!isAdmin}
                value={shopForm.gstin}
                onChange={(e) => setShopForm({ ...shopForm, gstin: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Currency Symbol
              </label>
              <input
                disabled={!isAdmin}
                value={shopForm.currencySymbol}
                onChange={(e) => setShopForm({ ...shopForm, currencySymbol: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Default Tax / GST (%)
              </label>
              <input
                type="number"
                step="0.01"
                disabled={!isAdmin}
                value={shopForm.defaultTaxPercent}
                onChange={(e) =>
                  setShopForm({ ...shopForm, defaultTaxPercent: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6 border-t border-slate-100 pt-4 text-sm">
            <label className="flex items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={shopForm.allowNegativeStock}
                onChange={(e) =>
                  setShopForm({ ...shopForm, allowNegativeStock: e.target.checked })
                }
                className="rounded border-slate-300"
              />
              Allow Negative Stock Override (Admin Policy)
            </label>
            <label className="flex items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={shopForm.enableReservations}
                onChange={(e) =>
                  setShopForm({ ...shopForm, enableReservations: e.target.checked })
                }
                className="rounded border-slate-300"
              />
              Enable Stock Reservations Tracking
            </label>
          </div>

          {isAdmin && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {savingSettings ? "Saving..." : "Save Settings"}
              </button>
            </div>
          )}
        </form>
      </div>

      {/* Admin-only User Management & Audit Trail */}
      {isAdmin ? (
        <>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">User Accounts & Roles</h2>
                <p className="text-xs text-slate-500">
                  Manage shop staff credentials and role-based permissions
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateUser}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Add User
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2.5 pr-4">Name</th>
                    <th className="py-2.5 pr-4">Email</th>
                    <th className="py-2.5 pr-4">Role</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">{u.name}</td>
                      <td className="py-2.5 pr-4 text-xs text-slate-600">{u.email}</td>
                      <td className="py-2.5 pr-4">
                        <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                          <Shield className="h-3 w-3" />
                          {u.role}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            u.isActive
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-red-50 text-red-700"
                          }`}
                        >
                          {u.isActive ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            className="text-xs font-medium text-slate-700 hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleUserActive(u)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                          >
                            {u.isActive ? (
                              <>
                                <UserX className="h-3.5 w-3.5" /> Disable
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5" /> Enable
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Recent Audit Logs</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 uppercase text-slate-500">
                    <th className="py-2 pr-4">Timestamp</th>
                    <th className="py-2 pr-4">User</th>
                    <th className="py-2 pr-4">Action</th>
                    <th className="py-2 pr-4">Entity</th>
                    <th className="py-2">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="whitespace-nowrap py-2 pr-4 text-slate-500">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="py-2 pr-4 font-medium text-slate-800">
                        {log.user?.name || "System"}
                      </td>
                      <td className="py-2 pr-4 font-mono text-slate-700">{log.action}</td>
                      <td className="py-2 pr-4 text-slate-600">{log.entityType}</td>
                      <td className="max-w-64 truncate font-mono text-[11px] text-slate-500">
                        {log.details ? JSON.stringify(log.details) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
          User management and security audit logs are restricted to Administrators.
        </div>
      )}

      {/* User Modal */}
      <Modal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        title={editingUser ? `Edit User — ${editingUser.email}` : "Create Staff Account"}
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Full Name *</label>
            <input
              required
              value={uName}
              onChange={(e) => setUName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          {!editingUser && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Email *</label>
              <input
                type="email"
                required
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Role *</label>
            <select
              value={uRole}
              onChange={(e) => setURole(e.target.value as UserRole)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="EMPLOYEE">EMPLOYEE</option>
              <option value="MANAGER">MANAGER</option>
              <option value="ADMIN">ADMIN</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              {editingUser ? "New Password (leave blank to keep current)" : "Password (min 8 chars) *"}
            </label>
            <input
              type="password"
              required={!editingUser}
              minLength={uPassword ? 8 : undefined}
              value={uPassword}
              onChange={(e) => setUPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUserModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uSaving}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {uSaving ? "Saving..." : "Save User"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
