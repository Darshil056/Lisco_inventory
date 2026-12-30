"use client";

import { createContext, useContext } from "react";
import type { SessionPayload } from "@/lib/session";

export interface AdminSessionContextValue {
  user: SessionPayload;
  isSuperAdmin: boolean;
  isManager: boolean;
  isManagerOrAdmin: boolean;
  isOperator: boolean;
  scopedWarehouseId: string | null;
  scopedWarehouseCode: string | null;
  warehouseScopeLabel: string;
}

const AdminSessionContext = createContext<AdminSessionContextValue | null>(null);

export function AdminSessionProvider({
  user,
  children,
}: {
  user: SessionPayload;
  children: React.ReactNode;
}) {
  const isSuperAdmin = user.role === "SUPER_ADMIN";
  const isManager = user.role === "WAREHOUSE_MANAGER";
  const isOperator = user.role === "INVENTORY_OPERATOR";
  const isManagerOrAdmin = isSuperAdmin || isManager;

  const scopedWarehouseId =
    isSuperAdmin ? null : user.defaultWarehouseId || null;
  const scopedWarehouseCode =
    isSuperAdmin ? null : user.defaultWarehouseCode || null;

  const warehouseScopeLabel = scopedWarehouseCode
    ? `${scopedWarehouseCode} ONLY`
    : "ALL WAREHOUSES";

  return (
    <AdminSessionContext.Provider
      value={{
        user,
        isSuperAdmin,
        isManager,
        isManagerOrAdmin,
        isOperator,
        scopedWarehouseId,
        scopedWarehouseCode,
        warehouseScopeLabel,
      }}
    >
      {children}
    </AdminSessionContext.Provider>
  );
}

export function useAdminSession(): AdminSessionContextValue {
  const ctx = useContext(AdminSessionContext);
  if (!ctx) {
    throw new Error("useAdminSession must be used inside AdminSessionProvider");
  }
  return ctx;
}
