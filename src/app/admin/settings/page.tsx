"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  DownloadCloud,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusBadge } from "@/components/status-badge";

interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  stateCode: string;
  gstin: string | null;
  address: string | null;
  medusaStockLocationId: string | null;
  isActive: boolean;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  empCode: string | null;
  phone: string | null;
  defaultWarehouseId: string | null;
  isActive: boolean;
}

interface SyncRow {
  id: string;
  direction: string;
  eventType: string;
  entityId: string;
  status: string;
  retryCount: number;
  errorMessage: string | null;
  createdAt: string;
}

export default function AdminSettingsPage() {
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Warehouse form
  const [whCode, setWhCode] = useState("");
  const [whName, setWhName] = useState("");
  const [whState, setWhState] = useState("24");
  const [whGstin, setWhGstin] = useState("24AABCL1234F1Z5");
  const [whLocId, setWhLocId] = useState("");

  // Edit Warehouse dialog
  const [editWh, setEditWh] = useState<WarehouseRow | null>(null);

  // User form
  const [uName, setUName] = useState("");
  const [uEmail, setUEmail] = useState("");
  const [uPassword, setUPassword] = useState("Lisco@2026");
  const [uRole, setURole] = useState("INVENTORY_OPERATOR");
  const [uEmpCode, setUEmpCode] = useState("");
  const [uPhone, setUPhone] = useState("");
  const [uWhId, setUWhId] = useState("");

  // Edit User & Password Reset dialogs
  const [editUser, setEditUser] = useState<UserRow | null>(null);
  const [resetUser, setResetUser] = useState<UserRow | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState("");

  // Config form
  const [medusaBaseUrl, setMedusaBaseUrl] = useState("internal://mock-medusa");
  const [medusaApiKey, setMedusaApiKey] = useState("");
  const [medusaWebhookSecret, setMedusaWebhookSecret] = useState("");
  const [stickerFormat, setStickerFormat] = useState("50x25");
  const [companyName, setCompanyName] = useState("Lisco Systems Pvt. Ltd.");
  const [companyGstin, setCompanyGstin] = useState("24AABCL1234F1Z5");
  const [companyStateCode, setCompanyStateCode] = useState("24");
  const [companyAddress, setCompanyAddress] = useState("");

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/settings", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load settings");
      setWarehouses(json.warehouses || []);
      setUsers(json.users || []);
      setSyncLogs(json.syncLogs || []);
      if (json.warehouses?.[0]?.id) {
        setUWhId((prev) => prev || json.warehouses[0].id);
      }
      if (json.config) {
        setMedusaBaseUrl(json.config.medusaBaseUrl);
        setStickerFormat(json.config.stickerFormat);
        setCompanyName(json.config.companyName);
        setCompanyGstin(json.config.companyGstin);
        setCompanyStateCode(json.config.companyStateCode);
        setCompanyAddress(json.config.companyAddress);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Load failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  async function handleCreateWarehouse(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("create-wh");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_WAREHOUSE",
          code: whCode,
          name: whName,
          stateCode: whState,
          gstin: whGstin,
          medusaStockLocationId: whLocId,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create warehouse");
      toast.success(`Warehouse ${json.warehouse.code} created`);
      setWhCode("");
      setWhName("");
      setWhLocId("");
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveWarehouse(e: React.FormEvent) {
    e.preventDefault();
    if (!editWh) return;
    setBusyId(`save-wh-${editWh.id}`);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_WAREHOUSE",
          warehouseId: editWh.id,
          name: editWh.name,
          stateCode: editWh.stateCode,
          gstin: editWh.gstin || "",
          medusaStockLocationId: editWh.medusaStockLocationId || "",
          isActive: editWh.isActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Update failed");
      toast.success(`Warehouse ${json.warehouse.code} updated`);
      setEditWh(null);
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleWarehouseActive(w: WarehouseRow) {
    setBusyId(`toggle-wh-${w.id}`);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_WAREHOUSE",
          warehouseId: w.id,
          name: w.name,
          stateCode: w.stateCode,
          gstin: w.gstin || "",
          medusaStockLocationId: w.medusaStockLocationId || "",
          isActive: !w.isActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Toggle failed");
      toast.success(
        `${w.code} marked ${!w.isActive ? "ACTIVE" : "INACTIVE"}`
      );
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("create-user");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_USER",
          name: uName,
          email: uEmail,
          password: uPassword,
          role: uRole,
          empCode: uEmpCode || undefined,
          phone: uPhone || undefined,
          defaultWarehouseId: uWhId || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create user");
      toast.success(`Created ${json.user.role} (${json.user.email})`);
      setUName("");
      setUEmail("");
      setUEmpCode("");
      setUPhone("");
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    if (!editUser) return;
    setBusyId(`save-user-${editUser.id}`);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_USER",
          userId: editUser.id,
          name: editUser.name,
          role: editUser.role,
          empCode: editUser.empCode || "",
          phone: editUser.phone || "",
          defaultWarehouseId: editUser.defaultWarehouseId || "",
          isActive: editUser.isActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update user");
      toast.success(`Updated ${json.user.name}`);
      setEditUser(null);
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleUserActive(u: UserRow) {
    setBusyId(`toggle-user-${u.id}`);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_USER",
          userId: u.id,
          name: u.name,
          role: u.role,
          empCode: u.empCode || "",
          phone: u.phone || "",
          defaultWarehouseId: u.defaultWarehouseId || "",
          isActive: !u.isActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Toggle failed");
      toast.success(`${u.name} ${!u.isActive ? "activated" : "deactivated"}`);
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetUser) return;
    setBusyId(`reset-pwd-${resetUser.id}`);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RESET_USER_PASSWORD",
          userId: resetUser.id,
          newPassword: resetPwdValue,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Password reset failed");
      toast.success(`Password reset for ${resetUser.email}`);
      setResetUser(null);
      setResetPwdValue("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("save-config");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_CONFIG",
          medusaBaseUrl,
          medusaApiKey: medusaApiKey || undefined,
          medusaWebhookSecret: medusaWebhookSecret || undefined,
          stickerFormat,
          companyName,
          companyGstin,
          companyStateCode,
          companyAddress,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save config");
      toast.success("Medusa API & GST settings encrypted & saved");
      setMedusaApiKey("");
      setMedusaWebhookSecret("");
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSyncAction(
    action: "PROCESS_OUTBOX" | "RETRY_SYNC" | "PULL_MEDUSA",
    syncLogId?: string
  ) {
    setBusyId(syncLogId ? `retry-${syncLogId}` : action);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, syncLogId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Sync action failed");
      if (action === "PULL_MEDUSA") {
        toast.success(
          json.message ||
            `Pulled ${json.productsPulled ?? 0} product(s) from Medusa`
        );
      } else {
        toast.success("Outbox sync cycle executed");
      }
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          Module 1: Multi-Warehouse Master, RBAC &amp; Medusa Sync
        </h1>
        <p className="text-xs text-zinc-500">
          Manage warehouses mapped to Medusa stock locations, staff/mechanic RBAC, encrypted secrets, and outbox retries.
        </p>
      </div>

      <Tabs defaultValue="warehouses" className="space-y-4">
        <TabsList className="flex flex-wrap h-auto gap-1">
          <TabsTrigger value="warehouses" className="min-h-10">Warehouses</TabsTrigger>
          <TabsTrigger value="users" className="min-h-10">Staff &amp; Mechanics</TabsTrigger>
          <TabsTrigger value="medusa" className="min-h-10">Medusa &amp; GST Config</TabsTrigger>
          <TabsTrigger value="sync" className="min-h-10">Sync Console</TabsTrigger>
        </TabsList>

        <TabsContent value="warehouses" className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold">Add Warehouse</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateWarehouse} className="space-y-3">
                <input
                  required
                  value={whCode}
                  onChange={(e) => setWhCode(e.target.value)}
                  placeholder="Code (e.g. WH-BLR)"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm uppercase"
                />
                <input
                  required
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  placeholder="Warehouse Name"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    maxLength={2}
                    value={whState}
                    onChange={(e) => setWhState(e.target.value)}
                    placeholder="State (24)"
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                  />
                  <input
                    value={whLocId}
                    onChange={(e) => setWhLocId(e.target.value)}
                    placeholder="medusaStockLocationId"
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-xs"
                  />
                </div>
                <input
                  value={whGstin}
                  onChange={(e) => setWhGstin(e.target.value)}
                  placeholder="Branch GSTIN"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                />
                <button
                  type="submit"
                  disabled={busyId !== null}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  {busyId === "create-wh" ? "Creating..." : "Create Warehouse"}
                </button>
              </form>
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-sm font-semibold">
                Configured Warehouses ({warehouses.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2.5 sm:hidden">
                {warehouses.map((w) => (
                  <div key={`mw-${w.id}`} className="rounded-md border border-zinc-200 p-3 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold">{w.code}</span>
                      <StatusBadge status={w.isActive ? "ACTIVE" : "EMPTY"} />
                    </div>
                    <p className="font-medium text-zinc-900">{w.name}</p>
                    <p className="font-mono text-[11px] text-zinc-500">
                      State {w.stateCode} • {w.medusaStockLocationId || "—"}
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => setEditWh({ ...w })}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded border border-zinc-300 text-xs hover:bg-zinc-100 disabled:opacity-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void toggleWarehouseActive(w)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center rounded border border-zinc-300 text-xs hover:bg-zinc-100 disabled:opacity-50"
                      >
                        {w.isActive ? "Disable" : "Enable"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs text-zinc-500">
                  <tr>
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">State</th>
                    <th className="py-2 pr-3">Medusa Location ID</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {warehouses.map((w) => (
                    <tr key={w.id}>
                      <td className="py-2.5 pr-3 font-mono font-semibold">{w.code}</td>
                      <td className="py-2.5 pr-3">{w.name}</td>
                      <td className="py-2.5 pr-3 font-mono">{w.stateCode}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-zinc-600">
                        {w.medusaStockLocationId || "—"}
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge status={w.isActive ? "ACTIVE" : "EMPTY"} />
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => setEditWh({ ...w })}
                            className="inline-flex min-h-8 items-center gap-1 rounded border border-zinc-300 px-2 text-xs hover:bg-zinc-100 disabled:opacity-50"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void toggleWarehouseActive(w)}
                            className="inline-flex min-h-8 items-center rounded border border-zinc-300 px-2 text-xs hover:bg-zinc-100 disabled:opacity-50"
                          >
                            {w.isActive ? "Disable" : "Enable"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="users" className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold">Create Staff / Mechanic</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateUser} className="space-y-3">
                <input
                  required
                  value={uName}
                  onChange={(e) => setUName(e.target.value)}
                  placeholder="Full Name"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
                />
                <input
                  required
                  type="email"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  placeholder="Email"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
                />
                <input
                  required
                  type="password"
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                  placeholder="Password"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
                />
                <select
                  value={uRole}
                  onChange={(e) => setURole(e.target.value)}
                  className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
                >
                  <option value="INVENTORY_OPERATOR">INVENTORY_OPERATOR</option>
                  <option value="WAREHOUSE_MANAGER">WAREHOUSE_MANAGER</option>
                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                  <option value="MECHANIC">MECHANIC (Zero-Trust Mobile PWA)</option>
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={uEmpCode}
                    onChange={(e) => setUEmpCode(e.target.value)}
                    placeholder="Emp Code"
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm uppercase"
                  />
                  <input
                    value={uPhone}
                    onChange={(e) => setUPhone(e.target.value)}
                    placeholder="Phone"
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                  />
                </div>
                <select
                  value={uWhId}
                  onChange={(e) => setUWhId(e.target.value)}
                  className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      Default WH: {w.code}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={busyId !== null}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  {busyId === "create-user" ? "Creating..." : "Create User"}
                </button>
              </form>
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-sm font-semibold">
                Staff &amp; Mechanics ({users.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2.5 sm:hidden">
                {users.map((u) => (
                  <div key={`mu-${u.id}`} className="rounded-md border border-zinc-200 p-3 text-xs space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-zinc-950">{u.name}</p>
                        <p className="text-[11px] text-zinc-500">{u.email}</p>
                      </div>
                      <StatusBadge status={u.isActive ? "ACTIVE" : "EMPTY"} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={u.role} />
                      {u.empCode && <span className="font-mono text-[11px] text-zinc-600">{u.empCode}</span>}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => setEditUser({ ...u })}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded border border-zinc-300 text-xs hover:bg-zinc-100 disabled:opacity-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => {
                          setResetUser(u);
                          setResetPwdValue("");
                        }}
                        className="inline-flex min-h-11 items-center justify-center gap-1 rounded border border-zinc-300 px-3 text-xs hover:bg-zinc-100 disabled:opacity-50"
                        title="Reset Password"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void toggleUserActive(u)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center rounded border border-zinc-300 text-xs hover:bg-zinc-100 disabled:opacity-50"
                      >
                        {u.isActive ? "Disable" : "Enable"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs text-zinc-500">
                  <tr>
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">Email</th>
                    <th className="py-2 pr-3">Emp</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 pr-3 font-medium">{u.name}</td>
                      <td className="py-2.5 pr-3 text-xs text-zinc-600">{u.email}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{u.empCode || "—"}</td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge status={u.role} />
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge status={u.isActive ? "ACTIVE" : "EMPTY"} />
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => setEditUser({ ...u })}
                            className="inline-flex min-h-8 items-center gap-1 rounded border border-zinc-300 px-2 text-xs hover:bg-zinc-100 disabled:opacity-50"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => {
                              setResetUser(u);
                              setResetPwdValue("");
                            }}
                            className="inline-flex min-h-8 items-center gap-1 rounded border border-zinc-300 px-2 text-xs hover:bg-zinc-100 disabled:opacity-50"
                            title="Reset Password"
                          >
                            <KeyRound className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void toggleUserActive(u)}
                            className="inline-flex min-h-8 items-center rounded border border-zinc-300 px-2 text-xs hover:bg-zinc-100 disabled:opacity-50"
                          >
                            {u.isActive ? "Disable" : "Enable"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="medusa">
          <Card className="max-w-2xl">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="h-4 w-4 text-blue-700" />
                Medusa v2 API &amp; Encrypted Credentials (AES-256-GCM)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveConfig} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-600">Medusa Base URL</label>
                  <input
                    required
                    value={medusaBaseUrl}
                    onChange={(e) => setMedusaBaseUrl(e.target.value)}
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-zinc-600">
                      Medusa API Key (leave blank to keep existing)
                    </label>
                    <input
                      type="password"
                      value={medusaApiKey}
                      onChange={(e) => setMedusaApiKey(e.target.value)}
                      placeholder="sk_medusa_..."
                      className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-zinc-600">
                      Webhook HMAC Secret
                    </label>
                    <input
                      type="password"
                      value={medusaWebhookSecret}
                      onChange={(e) => setMedusaWebhookSecret(e.target.value)}
                      placeholder="whsec_..."
                      className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-zinc-600">Sticker Size</label>
                    <select
                      value={stickerFormat}
                      onChange={(e) => setStickerFormat(e.target.value)}
                      className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
                    >
                      <option value="50x25">50 × 25 mm Thermal</option>
                      <option value="100x50">100 × 50 mm Carton</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-zinc-600">Company GSTIN</label>
                    <input
                      required
                      value={companyGstin}
                      onChange={(e) => setCompanyGstin(e.target.value)}
                      className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-zinc-600">State Code</label>
                    <input
                      required
                      maxLength={2}
                      value={companyStateCode}
                      onChange={(e) => setCompanyStateCode(e.target.value)}
                      className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-600">Legal Entity Name</label>
                  <input
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-600">Registered Address</label>
                  <input
                    required
                    value={companyAddress}
                    onChange={(e) => setCompanyAddress(e.target.value)}
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyId !== null}
                  className="inline-flex min-h-11 items-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {busyId === "save-config" ? "Saving..." : "Save Encrypted Config"}
                </button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sync" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-zinc-600">
              Medusa Outbox &amp; Webhook Anti-Loop Log ({syncLogs.length} entries)
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void handleSyncAction("PULL_MEDUSA")}
                className="inline-flex min-h-10 items-center gap-2 rounded-md border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-900 hover:bg-zinc-50 disabled:opacity-50"
              >
                <DownloadCloud className="h-3.5 w-3.5 text-blue-700" />
                {busyId === "PULL_MEDUSA"
                  ? "Pulling..."
                  : "Pull Products & Orders from Medusa Now"}
              </button>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void handleSyncAction("PROCESS_OUTBOX")}
                className="inline-flex min-h-10 items-center gap-2 rounded-md bg-blue-700 px-3 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    loading || busyId === "PROCESS_OUTBOX" ? "animate-spin" : ""
                  }`}
                />
                {busyId === "PROCESS_OUTBOX" ? "Draining..." : "Drain Outbox Now"}
              </button>
            </div>
          </div>
          <div className="space-y-2 sm:hidden">
            {syncLogs.map((log) => (
              <Card key={`ms-${log.id}`}>
                <CardContent className="space-y-2 pt-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold">{log.direction} • {log.eventType}</span>
                    <StatusBadge status={log.status} />
                  </div>
                  <p className="font-mono text-[11px] text-zinc-600">{log.entityId}</p>
                  {log.errorMessage && <p className="text-[11px] text-rose-600">{log.errorMessage}</p>}
                  {log.direction === "PUSH" && log.status !== "SYNCED" && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleSyncAction("RETRY_SYNC", log.id)}
                      className="min-h-11 w-full rounded border border-zinc-300 text-xs font-medium hover:bg-zinc-100 disabled:opacity-50"
                    >
                      {busyId === `retry-${log.id}` ? "Retrying..." : "Retry"}
                    </button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-zinc-200 bg-white sm:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Direction</th>
                  <th className="px-3 py-2.5 font-semibold">Event</th>
                  <th className="px-3 py-2.5 font-semibold">Entity</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold">Error</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Retry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {syncLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-3 py-2 font-mono font-semibold">{log.direction}</td>
                    <td className="px-3 py-2">{log.eventType}</td>
                    <td className="px-3 py-2 font-mono">{log.entityId}</td>
                    <td className="px-3 py-2">
                      <StatusBadge status={log.status} />
                    </td>
                    <td className="px-3 py-2 text-rose-600">{log.errorMessage || "—"}</td>
                    <td className="px-3 py-2 text-right">
                      {log.direction === "PUSH" && log.status !== "SYNCED" ? (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void handleSyncAction("RETRY_SYNC", log.id)}
                          className="rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 disabled:opacity-50"
                        >
                          {busyId === `retry-${log.id}` ? "Retrying..." : "Retry"}
                        </button>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>
      </Tabs>

      {/* Edit Warehouse Modal */}
      <Dialog open={Boolean(editWh)} onOpenChange={(o) => !o && setEditWh(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Warehouse ({editWh?.code})</DialogTitle>
          </DialogHeader>
          {editWh && (
            <form onSubmit={handleSaveWarehouse} className="space-y-3">
              <input
                required
                value={editWh.name}
                onChange={(e) => setEditWh({ ...editWh, name: e.target.value })}
                placeholder="Warehouse Name"
                className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  maxLength={2}
                  value={editWh.stateCode}
                  onChange={(e) =>
                    setEditWh({ ...editWh, stateCode: e.target.value })
                  }
                  placeholder="State Code"
                  className="min-h-11 rounded-md border border-zinc-300 px-3 font-mono text-sm"
                />
                <input
                  value={editWh.medusaStockLocationId ?? ""}
                  onChange={(e) =>
                    setEditWh({
                      ...editWh,
                      medusaStockLocationId: e.target.value,
                    })
                  }
                  placeholder="medusaStockLocationId"
                  className="min-h-11 rounded-md border border-zinc-300 px-3 font-mono text-xs"
                />
              </div>
              <input
                value={editWh.gstin ?? ""}
                onChange={(e) => setEditWh({ ...editWh, gstin: e.target.value })}
                placeholder="GSTIN"
                className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
              />
              <button
                type="submit"
                disabled={busyId !== null}
                className="min-h-11 w-full rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                Save Warehouse Changes
              </button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit User Modal */}
      <Dialog open={Boolean(editUser)} onOpenChange={(o) => !o && setEditUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit User ({editUser?.email})</DialogTitle>
          </DialogHeader>
          {editUser && (
            <form onSubmit={handleSaveUser} className="space-y-3">
              <input
                required
                value={editUser.name}
                onChange={(e) =>
                  setEditUser({ ...editUser, name: e.target.value })
                }
                placeholder="Full Name"
                className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
              />
              <select
                value={editUser.role}
                onChange={(e) =>
                  setEditUser({ ...editUser, role: e.target.value })
                }
                className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
              >
                <option value="INVENTORY_OPERATOR">INVENTORY_OPERATOR</option>
                <option value="WAREHOUSE_MANAGER">WAREHOUSE_MANAGER</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                <option value="MECHANIC">MECHANIC</option>
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={editUser.empCode ?? ""}
                  onChange={(e) =>
                    setEditUser({ ...editUser, empCode: e.target.value })
                  }
                  placeholder="Emp Code"
                  className="min-h-11 rounded-md border border-zinc-300 px-3 font-mono text-sm uppercase"
                />
                <input
                  value={editUser.phone ?? ""}
                  onChange={(e) =>
                    setEditUser({ ...editUser, phone: e.target.value })
                  }
                  placeholder="Phone"
                  className="min-h-11 rounded-md border border-zinc-300 px-3 font-mono text-sm"
                />
              </div>
              <select
                value={editUser.defaultWarehouseId ?? ""}
                onChange={(e) =>
                  setEditUser({
                    ...editUser,
                    defaultWarehouseId: e.target.value,
                  })
                }
                className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
              >
                <option value="">No Default Warehouse</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busyId !== null}
                className="min-h-11 w-full rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                Save User Changes
              </button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Reset Password Modal */}
      <Dialog
        open={Boolean(resetUser)}
        onOpenChange={(o) => !o && setResetUser(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset Password ({resetUser?.email})</DialogTitle>
          </DialogHeader>
          {resetUser && (
            <form onSubmit={handleResetPassword} className="space-y-3">
              <input
                required
                minLength={6}
                type="password"
                value={resetPwdValue}
                onChange={(e) => setResetPwdValue(e.target.value)}
                placeholder="New Password (min 6 chars)"
                className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
              />
              <button
                type="submit"
                disabled={busyId !== null}
                className="min-h-11 w-full rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                Update Password
              </button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
