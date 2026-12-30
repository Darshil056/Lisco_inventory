"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  PackageCheck,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  ShoppingCart,
  Truck,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/admin/data-table";
import { useAdminSession } from "@/components/admin/admin-session-context";
import { StatusBadge } from "@/components/status-badge";
import { formatInr } from "@/lib/utils";
import type { WarehouseChartPoint } from "@/components/admin/stock-distribution-chart";

const StockDistributionChart = dynamic(
  () => import("@/components/admin/stock-distribution-chart"),
  {
    ssr: false,
    loading: () => (
      <div className="h-full w-full animate-pulse rounded bg-zinc-100" />
    ),
  }
);

interface WarehouseOpt {
  id: string;
  code: string;
  name: string;
}

interface StockMatrixRow {
  warehouseCode: string;
  warehouseName: string;
  sku: string;
  title: string;
  boxes: number;
  available: number;
  reservedMechanic: number;
  reservedOrder: number;
  inTransit: number;
  sold: number;
  damaged: number;
}

interface MechanicDueRow {
  mechanicId: string;
  name: string;
  empCode: string | null;
  phone: string | null;
  openUnits: number;
  soldUnits: number;
  damagedUnits: number;
  penaltyTotal: number;
}

interface LedgerRow {
  id: string;
  movementType: string;
  qtyDelta: number;
  availableAfter: number;
  referenceType: string;
  referenceId: string;
  note: string | null;
  createdAt: string;
  boxBatch: { barcode: string };
  warehouse: { code: string };
  product: { sku: string; title: string };
  actor: { name: string; role: string };
}

interface SyncLogRow {
  id: string;
  direction: string;
  eventType: string;
  entityType: string;
  entityId: string;
  status: string;
  retryCount: number;
  errorMessage: string | null;
  createdAt: string;
  warehouse: { code: string } | null;
}

interface DashboardResponse {
  warehouses: WarehouseOpt[];
  totals: {
    available: number;
    reservedMechanic: number;
    reservedOrder: number;
    inTransit: number;
    sold: number;
    damaged: number;
  };
  openRequestsCount: number;
  openBillingCount: number;
  stockMatrix: StockMatrixRow[];
  mechanicDues: MechanicDueRow[];
  recentLedger: LedgerRow[];
  ledgerTotal: number;
  syncLogs: SyncLogRow[];
}

const LEDGER_PAGE_SIZE = 20;

export default function AdminDashboardPage() {
  const { isOperator } = useAdminSession();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [searchText, setSearchText] = useState("");
  const [ledgerPage, setLedgerPage] = useState(0);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (warehouseFilter) qs.set("warehouseId", warehouseFilter);
      if (searchText.trim()) qs.set("search", searchText.trim());
      qs.set("ledgerTake", String(LEDGER_PAGE_SIZE));
      qs.set("ledgerSkip", String(ledgerPage * LEDGER_PAGE_SIZE));

      const res = await fetch(`/api/admin/dashboard?${qs.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load dashboard");
      setData(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, [warehouseFilter, searchText, ledgerPage]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  async function retrySync(syncLogId: string) {
    setRetryingId(syncLogId);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "RETRY_SYNC", syncLogId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Retry failed");
      toast.success(`Sync log status: ${json.log?.status ?? "UPDATED"}`);
      await loadDashboard();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Retry failed");
    } finally {
      setRetryingId(null);
    }
  }

  const chartData = useMemo<WarehouseChartPoint[]>(() => {
    if (!data) return [];
    const byWh = new Map<string, WarehouseChartPoint>();
    for (const row of data.stockMatrix) {
      const entry = byWh.get(row.warehouseCode) ?? {
        warehouse: row.warehouseCode,
        available: 0,
        reserved: 0,
        inTransit: 0,
        sold: 0,
      };
      entry.available += row.available;
      entry.reserved += row.reservedMechanic + row.reservedOrder;
      entry.inTransit += row.inTransit;
      entry.sold += row.sold;
      byWh.set(row.warehouseCode, entry);
    }
    return Array.from(byWh.values());
  }, [data]);

  const stockColumns: ColumnDef<StockMatrixRow>[] = [
    {
      accessorKey: "warehouseCode",
      header: "Warehouse",
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">
          {row.original.warehouseCode}
        </span>
      ),
    },
    {
      accessorKey: "sku",
      header: "Product",
      cell: ({ row }) => (
        <div>
          <p className="font-mono text-xs font-semibold text-zinc-900">
            {row.original.sku}
          </p>
          <p className="text-xs text-zinc-500">{row.original.title}</p>
        </div>
      ),
    },
    {
      accessorKey: "boxes",
      header: "Boxes",
      cell: ({ row }) => (
        <span className="font-mono tabular-nums">{row.original.boxes}</span>
      ),
    },
    {
      accessorKey: "available",
      header: "In Stock",
      cell: ({ row }) => (
        <span className="font-mono font-semibold text-emerald-700 tabular-nums">
          {row.original.available}
        </span>
      ),
    },
    {
      accessorKey: "reservedMechanic",
      header: "With Mechanics",
      cell: ({ row }) => (
        <span className="font-mono text-amber-700 tabular-nums">
          {row.original.reservedMechanic}
        </span>
      ),
    },
    {
      accessorKey: "reservedOrder",
      header: "For Orders",
      cell: ({ row }) => (
        <span className="font-mono text-sky-700 tabular-nums">
          {row.original.reservedOrder}
        </span>
      ),
    },
    {
      accessorKey: "inTransit",
      header: "In-Transit",
      cell: ({ row }) => (
        <span className="font-mono text-violet-700 tabular-nums">
          {row.original.inTransit}
        </span>
      ),
    },
    {
      accessorKey: "sold",
      header: "Sold",
      cell: ({ row }) => (
        <span className="font-mono text-indigo-700 tabular-nums">
          {row.original.sold}
        </span>
      ),
    },
    {
      accessorKey: "damaged",
      header: "Damaged",
      cell: ({ row }) => (
        <span className="font-mono text-rose-700 tabular-nums">
          {row.original.damaged}
        </span>
      ),
    },
  ];

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 animate-pulse rounded bg-zinc-200" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-lg border border-zinc-200 bg-white"
            />
          ))}
        </div>
      </div>
    );
  }

  const totalLedger = data?.ledgerTotal ?? 0;
  const hasNextLedger = (ledgerPage + 1) * LEDGER_PAGE_SIZE < totalLedger;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-950 sm:text-2xl">
            Operations Overview
          </h1>
          <p className="text-xs text-zinc-500">
            Live stock levels, issued parts, stock history, and online store sync status.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/mechanics/requests"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <Wrench className="h-3.5 w-3.5" />
            Part Requests ({data?.openRequestsCount ?? 0})
          </Link>
          {!isOperator && (
            <Link
              href="/admin/invoices"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-900 hover:bg-blue-100"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Pending Invoices ({data?.openBillingCount ?? 0})
            </Link>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadDashboard()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-zinc-200 bg-white p-3">
        {!isOperator && (
          <select
            value={warehouseFilter}
            onChange={(e) => {
              setWarehouseFilter(e.target.value);
              setLedgerPage(0);
            }}
            aria-label="Filter by Warehouse"
            className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base font-medium sm:w-auto sm:text-xs"
          >
            <option value="">All Warehouses</option>
            {(data?.warehouses ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
        )}

        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            value={searchText}
            onChange={(e) => {
              setSearchText(e.target.value);
              setLedgerPage(0);
            }}
            placeholder="Search by product, box ID, or reference..."
            className="min-h-11 w-full rounded-md border border-zinc-300 bg-white pl-8 pr-3 font-mono text-base sm:text-xs"
          />
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          {
            label: "In Stock",
            value: data?.totals.available ?? 0,
            hint: "Ready to ship",
            icon: PackageCheck,
            iconCls: "bg-emerald-50 text-emerald-700 border-emerald-200/70",
            accentCls: "border-t-emerald-600",
          },
          {
            label: "With Mechanics",
            value: data?.totals.reservedMechanic ?? 0,
            hint: "Issued to field",
            icon: Wrench,
            iconCls: "bg-amber-50 text-amber-700 border-amber-200/70",
            accentCls: "border-t-amber-500",
          },
          {
            label: "Reserved",
            value: data?.totals.reservedOrder ?? 0,
            hint: "On open orders",
            icon: ShoppingCart,
            iconCls: "bg-sky-50 text-sky-700 border-sky-200/70",
            accentCls: "border-t-sky-600",
          },
          {
            label: "In Transit",
            value: data?.totals.inTransit ?? 0,
            hint: "Between sites",
            icon: Truck,
            iconCls: "bg-slate-100 text-slate-700 border-slate-200",
            accentCls: "border-t-slate-600",
          },
          {
            label: "Sold",
            value: data?.totals.sold ?? 0,
            hint: "Invoiced units",
            icon: Receipt,
            iconCls: "bg-blue-50 text-blue-700 border-blue-200/70",
            accentCls: "border-t-blue-700",
          },
          {
            label: "Damaged / Lost",
            value: data?.totals.damaged ?? 0,
            hint: "Needs review",
            icon: AlertTriangle,
            iconCls: "bg-rose-50 text-rose-700 border-rose-200/70",
            accentCls: "border-t-rose-600",
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className={`rounded-xl border border-zinc-200 border-t-[3px] ${kpi.accentCls} bg-white p-4 shadow-2xs transition hover:border-zinc-300 hover:shadow-xs`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-medium text-zinc-600">{kpi.label}</p>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${kpi.iconCls}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tracking-tight tabular-nums text-zinc-950">
                {kpi.value.toLocaleString("en-IN")}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400">{kpi.hint}</p>
            </div>
          );
        })}
      </div>

      {/* Multi-Warehouse Matrix + Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-2">
          <h2 className="text-sm font-semibold text-zinc-900">
            Multi-Warehouse Stock Breakdown
          </h2>
          {/* Mobile Stock Cards (<640px) */}
          <div className="space-y-2 sm:hidden">
            {(data?.stockMatrix ?? []).length === 0 ? (
              <Card>
                <CardContent className="py-6 text-center text-xs text-zinc-500">
                  No boxes in stock yet. Start by adding incoming boxes in Receive Stock.
                </CardContent>
              </Card>
            ) : (
              data?.stockMatrix.map((r) => (
                <Card key={`${r.warehouseCode}:${r.sku}`}>
                  <CardContent className="space-y-2 pt-3.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono font-semibold text-zinc-950">
                          {r.sku} • {r.warehouseCode}
                        </p>
                        <p className="text-[11px] text-zinc-500">{r.title}</p>
                      </div>
                      <span className="font-mono text-[11px] text-zinc-500">
                        {r.boxes} box(es)
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px] tabular-nums">
                      <div className="rounded bg-emerald-50 p-1.5 text-emerald-800">
                        In Stock: <strong>{r.available}</strong>
                      </div>
                      <div className="rounded bg-amber-50 p-1.5 text-amber-800">
                        Mechanic: <strong>{r.reservedMechanic}</strong>
                      </div>
                      <div className="rounded bg-sky-50 p-1.5 text-sky-800">
                        Order: <strong>{r.reservedOrder}</strong>
                      </div>
                      <div className="rounded bg-violet-50 p-1.5 text-violet-800">
                        Transit: <strong>{r.inTransit}</strong>
                      </div>
                      <div className="rounded bg-indigo-50 p-1.5 text-indigo-800">
                        Sold: <strong>{r.sold}</strong>
                      </div>
                      <div className="rounded bg-rose-50 p-1.5 text-rose-800">
                        Damaged: <strong>{r.damaged}</strong>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
          <div className="hidden sm:block">
            <DataTable
              columns={stockColumns}
              data={data?.stockMatrix ?? []}
              emptyTitle="No boxes in stock yet"
              emptyDescription="Start by adding incoming boxes in Receive Stock."
            />
          </div>
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">
              Stock Distribution by Warehouse
            </CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <StockDistributionChart data={chartData} />
          </CardContent>
        </Card>
      </div>

      {/* Mechanic Custody & Penalty Dues (Hidden for WH Operators) */}
      {!isOperator && (
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-zinc-900">
          Mechanic Parts &amp; Damage Charges
        </h2>
        <div className="space-y-2 sm:hidden">
          {(data?.mechanicDues ?? []).length === 0 ? (
            <Card>
              <CardContent className="py-6 text-center text-xs text-zinc-500">
                No active or historical mechanic custody records yet.
              </CardContent>
            </Card>
          ) : (
            data?.mechanicDues.map((m) => (
              <Card key={m.mechanicId}>
                <CardContent className="space-y-2 pt-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-zinc-950">{m.name}</span>
                    <span className="font-mono text-[11px] text-zinc-500">
                      {m.empCode || "—"}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 font-mono text-[11px] tabular-nums">
                    <div className="rounded bg-amber-50 p-1.5 text-amber-800">
                      Bag: <strong>{m.openUnits}</strong>
                    </div>
                    <div className="rounded bg-indigo-50 p-1.5 text-indigo-800">
                      Sold: <strong>{m.soldUnits}</strong>
                    </div>
                    <div className="rounded bg-rose-50 p-1.5 text-rose-800">
                      Lost: <strong>{m.damagedUnits}</strong>
                    </div>
                    <div className="rounded bg-zinc-100 p-1.5 text-right text-rose-700 font-semibold">
                      {formatInr(m.penaltyTotal)}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
        <div className="hidden overflow-x-auto rounded-lg border border-zinc-200 bg-white sm:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Mechanic</th>
                <th className="px-4 py-2.5 font-semibold">Staff Code</th>
                <th className="px-4 py-2.5 text-right font-semibold">Parts Held</th>
                <th className="px-4 py-2.5 text-right font-semibold">Sold</th>
                <th className="px-4 py-2.5 text-right font-semibold">Damaged / Lost</th>
                <th className="px-4 py-2.5 text-right font-semibold">Damage Charges</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {(data?.mechanicDues ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-xs text-zinc-500">
                    No active or historical mechanic custody records yet.
                  </td>
                </tr>
              ) : (
                data?.mechanicDues.map((m) => (
                  <tr key={m.mechanicId} className="hover:bg-zinc-50">
                    <td className="px-4 py-2.5 font-medium">{m.name}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{m.empCode || "—"}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-700 font-semibold">
                      {m.openUnits}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-indigo-700">
                      {m.soldUnits}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-rose-700">
                      {m.damagedUnits}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-rose-700">
                      {formatInr(m.penaltyTotal)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Audit Ledger + Medusa Sync Health */}
      <div className={isOperator ? "grid grid-cols-1 gap-6" : "grid grid-cols-1 gap-6 lg:grid-cols-2"}>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-900">
              Recent Stock Activity ({totalLedger})
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={ledgerPage === 0 || loading}
                onClick={() => setLedgerPage((p) => Math.max(0, p - 1))}
                className="inline-flex h-8 w-8 items-center justify-center rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                aria-label="Previous ledger page"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="font-mono text-xs text-zinc-600 tabular-nums">
                Pg {ledgerPage + 1}
              </span>
              <button
                type="button"
                disabled={!hasNextLedger || loading}
                onClick={() => setLedgerPage((p) => p + 1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                aria-label="Next ledger page"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="max-h-96 overflow-auto rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Box</th>
                  <th className="px-3 py-2 font-semibold">Action</th>
                  <th className="px-3 py-2 text-right font-semibold">Change</th>
                  <th className="px-3 py-2 text-right font-semibold">In Stock</th>
                  <th className="px-3 py-2 font-semibold">Updated By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {(data?.recentLedger ?? []).map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-3 py-2">
                      <Link
                        href={`/admin/inventory/scanner?barcode=${encodeURIComponent(
                          entry.boxBatch.barcode
                        )}`}
                        className="font-mono font-semibold text-blue-700 hover:underline"
                      >
                        {entry.boxBatch.barcode}
                      </Link>
                      <p className="text-[11px] text-zinc-500">
                        {entry.warehouse.code} • {entry.product.sku}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={entry.movementType} />
                      <p className="mt-0.5 text-[11px] text-zinc-500 line-clamp-1">
                        {entry.note}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                      {entry.qtyDelta > 0 ? `+${entry.qtyDelta}` : entry.qtyDelta}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {entry.availableAfter}
                    </td>
                    <td className="px-3 py-2 text-zinc-600">{entry.actor.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {!isOperator && (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-zinc-900">
            Online Store Sync Status
          </h2>
          <div className="max-h-96 overflow-auto rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Type / Action</th>
                  <th className="px-3 py-2 font-semibold">Item</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {(data?.syncLogs ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center text-zinc-500">
                      No store sync events recorded yet.
                    </td>
                  </tr>
                ) : (
                  data?.syncLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="px-3 py-2">
                        <span className="font-mono font-semibold">{log.direction}</span>
                        <p className="text-[11px] text-zinc-500">{log.eventType}</p>
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {log.entityId}
                        {log.errorMessage ? (
                          <p className="text-[11px] text-rose-600">{log.errorMessage}</p>
                        ) : null}
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge status={log.status} />
                        {log.retryCount > 0 ? (
                          <span className="ml-1 font-mono text-[10px] text-zinc-500">
                            (#{log.retryCount})
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {log.direction === "PUSH" && log.status !== "SYNCED" ? (
                          <button
                            type="button"
                            disabled={retryingId === log.id}
                            onClick={() => void retrySync(log.id)}
                            className="rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 disabled:opacity-50"
                          >
                            {retryingId === log.id ? "Retrying..." : "Retry"}
                          </button>
                        ) : (
                          <span className="text-zinc-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
