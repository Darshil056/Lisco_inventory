"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Search,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import {
  StickerItem,
  StickerPrintSheet,
} from "@/components/admin/sticker-print-sheet";
import { useAdminSession } from "@/components/admin/admin-session-context";
import { StatusBadge } from "@/components/status-badge";

interface WarehouseOpt {
  id: string;
  code: string;
  name: string;
}

interface ActiveBoxOpt {
  id: string;
  barcode: string;
  warehouseId: string;
  availableQty: number;
  warehouse: { code: string };
  product: { sku: string; title: string };
}

interface TransferRow {
  id: string;
  transferNo: string;
  qty: number;
  isPartial: boolean;
  status: string;
  createdAt: string;
  fromWarehouse: { id?: string; code: string };
  toWarehouse: { id?: string; code: string };
  sourceBox: { barcode: string };
  transitBox: { barcode: string; product: { sku: string; title: string } };
}

const PAGE_SIZE = 20;

export default function TransfersPage() {
  const { scopedWarehouseId } = useAdminSession();
  const [warehouses, setWarehouses] = useState<WarehouseOpt[]>([]);
  const [activeBoxes, setActiveBoxes] = useState<ActiveBoxOpt[]>([]);
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [transfersTotal, setTransfersTotal] = useState(0);
  const [inTransitCount, setInTransitCount] = useState(0);
  const [receivedCount, setReceivedCount] = useState(0);

  const [statusFilter, setStatusFilter] = useState<"ALL" | "IN_TRANSIT" | "RECEIVED">(
    "ALL"
  );
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);

  const [fromWhId, setFromWhId] = useState("");
  const [toWhId, setToWhId] = useState("");
  const [boxId, setBoxId] = useState("");
  const [qty, setQty] = useState(1);
  const [transitSticker, setTransitSticker] = useState<StickerItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const loadTransfers = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        page: String(page),
        take: String(PAGE_SIZE),
      });
      if (search.trim()) qs.set("search", search.trim());

      const res = await fetch(`/api/transfers?${qs.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load transfers");

      const loadedWh: WarehouseOpt[] = json.warehouses || [];
      setWarehouses(loadedWh);
      setActiveBoxes(json.activeBoxes || []);
      setTransfers(json.transfers || []);
      setTransfersTotal(json.transfersTotal ?? 0);
      setInTransitCount(json.inTransitCount ?? 0);
      setReceivedCount(json.receivedCount ?? 0);

      if (scopedWarehouseId) {
        setFromWhId(scopedWarehouseId);
        const other = loadedWh.find((w) => w.id !== scopedWarehouseId);
        if (other) setToWhId((prev) => (prev && prev !== scopedWarehouseId ? prev : other.id));
      } else if (loadedWh.length >= 2) {
        setFromWhId((prev) => prev || loadedWh[0].id);
        setToWhId((prev) => prev || loadedWh[1].id);
      } else if (loadedWh.length === 1) {
        setFromWhId((prev) => prev || loadedWh[0].id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Load error");
    }
  }, [page, scopedWarehouseId, search, statusFilter]);

  useEffect(() => {
    void loadTransfers();
  }, [loadTransfers]);

  const boxesInSource = useMemo(
    () => activeBoxes.filter((b) => b.warehouseId === fromWhId),
    [activeBoxes, fromWhId]
  );

  useEffect(() => {
    if (boxesInSource.length > 0 && !boxesInSource.some((b) => b.id === boxId)) {
      setBoxId(boxesInSource[0].id);
      setQty(boxesInSource[0].availableQty);
    } else if (boxesInSource.length === 0 && boxId) {
      setBoxId("");
    }
  }, [boxesInSource, boxId]);

  async function handleInitiate(e: React.FormEvent) {
    e.preventDefault();
    setErrorBanner(null);
    setBusyId("initiate");
    try {
      const res = await fetch("/api/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "INITIATE",
          fromWarehouseId: fromWhId,
          toWarehouseId: toWhId,
          boxId,
          qty,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to initiate transfer");
      toast.success(
        `Transfer ${json.transfer.transferNo} dispatched (${json.transfer.qty} units IN_TRANSIT)`
      );
      if (json.transitSticker) {
        setTransitSticker(json.transitSticker);
      }
      setPage(0);
      await loadTransfers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error initiating transfer";
      setErrorBanner(msg);
      toast.error(msg);
    } finally {
      setBusyId(null);
    }
  }

  async function handleReceive(payload: { transferId?: string; barcode?: string }) {
    setErrorBanner(null);
    setBusyId(payload.transferId ? `recv-${payload.transferId}` : "recv-scan");
    try {
      const res = await fetch("/api/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "RECEIVE", ...payload }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to receive transfer");
      toast.success(
        `Received ${json.transfer.transferNo} (${json.transfer.transitBox.barcode}) into ${json.transfer.toWarehouse.code}`
      );
      await loadTransfers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Receive error";
      setErrorBanner(msg);
      toast.error(msg);
    } finally {
      setBusyId(null);
    }
  }

  const totalPages = Math.max(1, Math.ceil(transfersTotal / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          Warehouse Transfers
        </h1>
        <p className="text-xs text-zinc-500">
          Move a full box or part of a box between warehouses. Stock stays paused until the receiving warehouse confirms it.
        </p>
      </div>

      {errorBanner && (
        <div
          role="alert"
          className="no-print flex items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-900"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-700" />
            {errorBanner}
          </span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="rounded px-2 py-1 text-rose-800 hover:bg-rose-100"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="no-print grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold">
              Send Stock to Another Warehouse
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleInitiate} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-600">From Warehouse</label>
                  <select
                    value={fromWhId}
                    disabled={Boolean(scopedWarehouseId)}
                    onChange={(e) => setFromWhId(e.target.value)}
                    aria-label="Source Warehouse"
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base sm:text-sm disabled:bg-zinc-100 disabled:text-zinc-600"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-600">To Warehouse</label>
                  <select
                    value={toWhId}
                    onChange={(e) => setToWhId(e.target.value)}
                    aria-label="Destination Warehouse"
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base sm:text-sm"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-600">Source Box</label>
                <select
                  required
                  value={boxId}
                  onChange={(e) => {
                    setBoxId(e.target.value);
                    const found = boxesInSource.find((b) => b.id === e.target.value);
                    if (found) setQty(found.availableQty);
                  }}
                  aria-label="Source Box"
                  className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base sm:text-sm"
                >
                  <option value="">Select active box in source WH...</option>
                  {boxesInSource.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.barcode} • {b.product.sku} (Avail: {b.availableQty})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-600">
                  Quantity to Send
                </label>
                <input
                  required
                  type="number"
                  min={1}
                  max={
                    boxesInSource.find((b) => b.id === boxId)?.availableQty ?? 1000
                  }
                  value={qty}
                  onChange={(e) => setQty(Number(e.target.value))}
                  aria-label="Transfer Quantity"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-base tabular-nums"
                />
              </div>

              <button
                type="submit"
                disabled={!boxId || fromWhId === toWhId || busyId !== null}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <ArrowLeftRight className="h-4 w-4" />
                {busyId === "initiate"
                  ? "Sending..."
                  : "Send Transfer"}
              </button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold">
              Confirm Incoming Transfer
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-zinc-600">
              Scan the arriving box label or enter the Transfer ID (<span className="font-mono">TRF-...</span>) at the receiving warehouse to add the items into available stock.
            </p>
            <BarcodeScanner
              autoFocus={false}
              loading={busyId === "recv-scan"}
              buttonLabel="Receive Scan"
              placeholder="Scan BX-... or TRF-... transfer no"
              onScan={(code) => void handleReceive({ barcode: code })}
            />
          </CardContent>
        </Card>
      </div>

      {transitSticker && (
        <StickerPrintSheet
          stickers={[transitSticker]}
          heading="Transit Split Box Sticker"
        />
      )}

      <div className="no-print space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            value={statusFilter}
            onValueChange={(v) => {
              setStatusFilter(v as "ALL" | "IN_TRANSIT" | "RECEIVED");
              setPage(0);
            }}
          >
            <TabsList>
              <TabsTrigger value="ALL" className="min-h-11">
                All ({inTransitCount + receivedCount})
              </TabsTrigger>
              <TabsTrigger value="IN_TRANSIT" className="min-h-11">
                In Transit ({inTransitCount})
              </TabsTrigger>
              <TabsTrigger value="RECEIVED" className="min-h-11">
                Received ({receivedCount})
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Search transfer ID, box, or product"
              aria-label="Search Transfers"
              className="min-h-11 w-full rounded-md border border-zinc-300 bg-white pl-8 pr-3 font-mono text-base sm:text-xs"
            />
          </div>
        </div>

        {/* Mobile Transfer Cards (<640px) */}
        <div className="space-y-2.5 sm:hidden">
          {transfers.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-xs text-zinc-500">
                No warehouse transfers match the selected filter.
              </CardContent>
            </Card>
          ) : (
            transfers.map((tr) => (
              <Card key={tr.id}>
                <CardContent className="space-y-2.5 pt-4 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono font-semibold text-zinc-950">
                        {tr.transferNo}
                        {tr.isPartial ? (
                          <span className="ml-1.5 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600">
                            Partial
                          </span>
                        ) : null}
                      </p>
                      <p className="font-mono text-[11px] text-zinc-500">
                        {tr.fromWarehouse.code} → {tr.toWarehouse.code}
                      </p>
                    </div>
                    <StatusBadge status={tr.status} />
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded border border-zinc-200 bg-zinc-50 p-2.5">
                    <div className="min-w-0">
                      <p className="font-mono font-semibold">{tr.transitBox.barcode}</p>
                      <p className="truncate text-[11px] text-zinc-500">
                        {tr.transitBox.product.sku} — {tr.transitBox.product.title}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <span className="block text-[10px] text-zinc-500">QTY</span>
                      <strong className="text-sm">{tr.qty}</strong>
                    </div>
                  </div>
                  {tr.status === "IN_TRANSIT" &&
                    (!scopedWarehouseId || tr.toWarehouse.id === scopedWarehouseId) && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleReceive({ transferId: tr.id })}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-md bg-emerald-700 px-3 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {busyId === `recv-${tr.id}` ? "Receiving..." : "Receive"}
                    </button>
                  )}
                  {tr.status === "IN_TRANSIT" &&
                    scopedWarehouseId &&
                    tr.toWarehouse.id !== scopedWarehouseId && (
                      <p className="text-center text-[11px] font-medium text-amber-700">
                        Awaiting {tr.toWarehouse.code}
                      </p>
                    )}
                </CardContent>
              </Card>
            ))
          )}
        </div>

        {/* Desktop Transfer Table (>=640px) */}
        <div className="hidden overflow-x-auto rounded-lg border border-zinc-200 bg-white sm:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Transfer ID</th>
                <th className="px-4 py-2.5 font-semibold">Route</th>
                <th className="px-4 py-2.5 font-semibold">Box / Product</th>
                <th className="px-4 py-2.5 text-right font-semibold">Qty</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {transfers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-xs text-zinc-500">
                    No warehouse transfers match the selected filter.
                  </td>
                </tr>
              ) : (
                transfers.map((tr) => (
                  <tr key={tr.id} className="hover:bg-zinc-50">
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold">
                      {tr.transferNo}
                      {tr.isPartial ? (
                        <span className="ml-1.5 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600">
                          Partial
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs">
                      {tr.fromWarehouse.code} → {tr.toWarehouse.code}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-mono text-xs font-semibold">
                        {tr.transitBox.barcode}
                      </p>
                      <p className="text-xs text-zinc-500">
                        {tr.transitBox.product.sku} — {tr.transitBox.product.title}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                      {tr.qty}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={tr.status} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {tr.status === "IN_TRANSIT" ? (
                        !scopedWarehouseId || tr.toWarehouse.id === scopedWarehouseId ? (
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void handleReceive({ transferId: tr.id })}
                            className="inline-flex min-h-9 items-center gap-1 rounded-md bg-emerald-700 px-3 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {busyId === `recv-${tr.id}` ? "Receiving..." : "Receive"}
                          </button>
                        ) : (
                          <span className="text-xs font-medium text-amber-700">
                            Awaiting {tr.toWarehouse.code}
                          </span>
                        )
                      ) : (
                        <span className="text-xs text-zinc-400">Completed</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between text-xs text-zinc-500">
          <span>
            Showing page {page + 1} of {totalPages} ({transfersTotal} transfer(s))
          </span>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="inline-flex min-h-9 items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex min-h-9 items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
