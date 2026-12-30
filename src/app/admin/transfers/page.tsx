"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeftRight, CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import {
  StickerItem,
  StickerPrintSheet,
} from "@/components/admin/sticker-print-sheet";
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
  fromWarehouse: { code: string };
  toWarehouse: { code: string };
  sourceBox: { barcode: string };
  transitBox: { barcode: string; product: { sku: string; title: string } };
}

export default function TransfersPage() {
  const [warehouses, setWarehouses] = useState<WarehouseOpt[]>([]);
  const [activeBoxes, setActiveBoxes] = useState<ActiveBoxOpt[]>([]);
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [fromWhId, setFromWhId] = useState("");
  const [toWhId, setToWhId] = useState("");
  const [boxId, setBoxId] = useState("");
  const [qty, setQty] = useState(1);
  const [transitSticker, setTransitSticker] = useState<StickerItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadTransfers = useCallback(async () => {
    try {
      const res = await fetch("/api/transfers", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load transfers");
      setWarehouses(json.warehouses || []);
      setActiveBoxes(json.activeBoxes || []);
      setTransfers(json.transfers || []);
      if (json.warehouses?.length >= 2 && !fromWhId) {
        setFromWhId(json.warehouses[0].id);
        setToWhId(json.warehouses[1].id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Load error");
    }
  }, [fromWhId]);

  useEffect(() => {
    void loadTransfers();
  }, [loadTransfers]);

  const boxesInSource = activeBoxes.filter((b) => b.warehouseId === fromWhId);

  useEffect(() => {
    if (boxesInSource.length > 0 && !boxesInSource.some((b) => b.id === boxId)) {
      setBoxId(boxesInSource[0].id);
      setQty(boxesInSource[0].availableQty);
    }
  }, [boxesInSource, boxId]);

  async function handleInitiate(e: React.FormEvent) {
    e.preventDefault();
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
      await loadTransfers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleReceive(payload: { transferId?: string; barcode?: string }) {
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
        `Received ${json.transfer.transferNo} into ${json.transfer.toWarehouse.code}`
      );
      await loadTransfers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Receive error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          Module 4: Inter-Warehouse Transfers (IN_TRANSIT Gate)
        </h1>
        <p className="text-xs text-zinc-500">
          Full-box or partial-split transfers lock units as <span className="font-mono">IN_TRANSIT</span> (excluded from Medusa sellable stock) until destination scan confirms receipt.
        </p>
      </div>

      <div className="no-print grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold">
              Initiate Outbound Transfer
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleInitiate} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-600">From WH</label>
                  <select
                    value={fromWhId}
                    onChange={(e) => setFromWhId(e.target.value)}
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-600">To WH</label>
                  <select
                    value={toWhId}
                    onChange={(e) => setToWhId(e.target.value)}
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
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
                  className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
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
                  Transfer Qty (Full or Partial Split)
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
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-base tabular-nums"
                />
              </div>

              <button
                type="submit"
                disabled={!boxId || fromWhId === toWhId || busyId !== null}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-violet-700 text-sm font-medium text-white hover:bg-violet-800 disabled:opacity-50"
              >
                <ArrowLeftRight className="h-4 w-4" />
                {busyId === "initiate"
                  ? "Dispatching..."
                  : "Dispatch IN_TRANSIT Transfer"}
              </button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold">
              Destination Scan-to-Receive
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-zinc-600">
              Scan the arriving transit box sticker (<span className="font-mono">BX-...</span>) at the destination warehouse to confirm physical receipt into <span className="font-mono">AVAILABLE</span>.
            </p>
            <BarcodeScanner
              autoFocus={false}
              placeholder="Scan arriving transit box BX-..."
              onScan={(barcode) => void handleReceive({ barcode })}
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

      <div className="no-print space-y-2">
        <h2 className="text-sm font-semibold text-zinc-900">
          Warehouse Transfer Ledger ({transfers.length})
        </h2>
        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Transfer No</th>
                <th className="px-4 py-2.5 font-semibold">Route</th>
                <th className="px-4 py-2.5 font-semibold">Box / SKU</th>
                <th className="px-4 py-2.5 text-right font-semibold">Qty</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {transfers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-xs text-zinc-500">
                    No warehouse transfers recorded yet.
                  </td>
                </tr>
              ) : (
                transfers.map((tr) => (
                  <tr key={tr.id} className="hover:bg-zinc-50">
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold">
                      {tr.transferNo}
                      {tr.isPartial ? (
                        <span className="ml-1.5 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600">
                          SPLIT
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
                        <span className="text-xs text-zinc-400">Completed</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
