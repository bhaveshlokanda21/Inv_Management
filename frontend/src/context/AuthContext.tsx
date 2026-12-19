"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";

export type UserRole = "ADMIN" | "MANAGER" | "EMPLOYEE";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface AppSettings {
  id: string;
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  shopEmail: string;
  gstin: string | null;
  currencyCode: string;
  currencySymbol: string;
  defaultTaxPercent: string | number;
  allowNegativeStock: boolean;
  enableReservations: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  settings: AppSettings | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  isAdmin: boolean;
  canManage: boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshAuth = useCallback(async () => {
    try {
      const meRes = await apiRequest<{ user: AuthUser }>("/auth/me");
      setUser(meRes.data.user);
      const settingsRes = await apiRequest<AppSettings>("/settings");
      setSettings(settingsRes.data);
    } catch {
      setUser(null);
      setSettings(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiRequest<{ user: AuthUser }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setUser(res.data.user);
      const settingsRes = await apiRequest<AppSettings>("/settings").catch(() => null);
      if (settingsRes) setSettings(settingsRes.data);
      return res.data.user;
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      setSettings(null);
    }
  }, []);

  const isAdmin = user?.role === "ADMIN";
  const canManage = user?.role === "ADMIN" || user?.role === "MANAGER";

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        loading,
        login,
        logout,
        refreshAuth,
        isAdmin,
        canManage,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
