"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertOctagon,
  ArrowLeftRight,
  ClipboardCheck,
  Printer,
  ShoppingCart,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import {
  StickerItem,
  StickerPrintSheet,
} from "@/components/admin/sticker-print-sheet";
import { useAdminSession } from "@/components/admin/admin-session-context";
import { StatusBadge } from "@/components/status-badge";

interface BoxDossier {
  id: string;
  barcode: string;
  warehouseId: string;
  initialQty: number;
  availableQty: number;
  reservedMechanicQty: number;
  reservedOrderQty: number;
  inTransitQty: number;
  soldQty: number;
  damagedQty: number;
  status: string;
  lotNo: string | null;
  warehouse: { id: string; code: string; name: string };
  product: { id: string; sku: string; title: string };
  ledgers: Array<{
    id: string;
    movementType: string;
    qtyDelta: number;
    availableAfter: number;
    note: string | null;
    createdAt: string;
    actor: { name: string };
  }>;
}

interface WarehouseOpt {
  id: string;
  code: string;
  name: string;
}

interface TicketOpt {
  id: string;
  ticketNo: string;
  customerName: string;
  warehouseId: string;
  mechanic: { name: string; empCode: string | null };
}

function ScannerContent() {
  const { isManagerOrAdmin } = useAdminSession();
  const searchParams = useSearchParams();
  const initialBarcode = searchParams.get("barcode") || "";

  const [loading, setLoading] = useState(false);
  const [box, setBox] = useState<BoxDossier | null>(null);
  const [sticker, setSticker] = useState<StickerItem | null>(null);
  const [showPrint, setShowPrint] = useState(false);
  const [warehouses, setWarehouses] = useState<WarehouseOpt[]>([]);
  const [openTickets, setOpenTickets] = useState<TicketOpt[]>([]);

  // Contextual quick action forms
  const [activeAction, setActiveAction] = useState<
    null | "ISSUE_MECH" | "TRANSFER" | "DAMAGED" | "ADJUST_STOCK"
  >(null);
  const [issueTicketId, setIssueTicketId] = useState("");
  const [issueQty, setIssueQty] = useState(1);
  const [transferToWhId, setTransferToWhId] = useState("");
  const [transferQty, setTransferQty] = useState(1);
  const [damageQty, setDamageQty] = useState(1);
  const [damageReason, setDamageReason] = useState("");
  const [adjustMode, setAdjustMode] = useState<"ADD" | "REMOVE" | "SET_EXACT">("ADD");
  const [adjustValue, setAdjustValue] = useState(1);
  const [adjustLotNo, setAdjustLotNo] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  const lookupBox = useCallback(async (barcode: string) => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/boxes/scan?barcode=${encodeURIComponent(barcode)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unknown box barcode");
      setBox(json.box);
      setSticker(json.sticker);
      setWarehouses(json.warehouses || []);
      setOpenTickets(json.openTickets || []);
      setShowPrint(false);
      setActiveAction(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Scan failed");
      setBox(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialBarcode) {
      void lookupBox(initialBarcode);
    }
  }, [initialBarcode, lookupBox]);

  async function handleIssueMechanic(e: React.FormEvent) {
    e.preventDefault();
    if (!box) return;
    setActionBusy("ISSUE_MECH");
    try {
      const res = await fetch("/api/boxes/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "DIRECT_ISSUE_MECHANIC",
          boxId: box.id,
          ticketId: issueTicketId,
          qty: issueQty,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to issue parts");
      toast.success(`Issued ${issueQty} unit(s) to mechanic custody`);
      await lookupBox(box.barcode);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setActionBusy(null);
    }
  }

  async function handleQuickTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!box) return;
    setActionBusy("TRANSFER");
    try {
      const res = await fetch("/api/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "INITIATE",
          fromWarehouseId: box.warehouseId,
          toWarehouseId: transferToWhId,
          boxId: box.id,
          qty: transferQty,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Transfer failed");
      toast.success(
        `Transfer ${json.transfer.transferNo} is now IN_TRANSIT`
      );
      await lookupBox(box.barcode);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setActionBusy(null);
    }
  }

  async function handleMarkDamaged(e: React.FormEvent) {
    e.preventDefault();
    if (!box) return;
    setActionBusy("DAMAGED");
    try {
      const res = await fetch("/api/boxes/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "MARK_DAMAGED",
          boxId: box.id,
          qty: damageQty,
          reason: damageReason,
          idempotencyKey: `dmg-${box.id}-${Date.now()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to mark damaged");
      toast.success(`Marked ${damageQty} unit(s) damaged`);
      setDamageReason("");
      await lookupBox(box.barcode);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setActionBusy(null);
    }
  }

  async function handleAdjustStock(e: React.FormEvent) {
    e.preventDefault();
    if (!box) return;
    setActionBusy("ADJUST_STOCK");
    try {
      const res = await fetch("/api/boxes/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ADJUST_STOCK",
          boxId: box.id,
          mode: adjustMode,
          ...(adjustMode === "SET_EXACT"
            ? { targetAvailableQty: adjustValue }
            : { qty: adjustValue }),
          lotNo: adjustLotNo,
          reason: adjustReason,
          idempotencyKey: `adj-${box.id}-${Date.now()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to adjust stock");
      toast.success(
        `Box ${box.barcode} available stock updated to ${json.box.availableQty}`
      );
      setAdjustReason("");
      await lookupBox(box.barcode);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Adjustment failed");
    } finally {
      setActionBusy(null);
    }
  }

  const isBoxDepleted =
    box !== null &&
    box.availableQty === 0 &&
    box.reservedMechanicQty === 0 &&
    box.reservedOrderQty === 0 &&
    box.inTransitQty === 0;

  const matchingWarehouseTickets = box
    ? openTickets.filter((t) => t.warehouseId === box.warehouseId)
    : [];

  const otherWarehouses = box
    ? warehouses.filter((w) => w.id !== box.warehouseId)
    : [];

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          Scan Box &amp; Manage Stock
        </h1>
        <p className="text-xs text-zinc-500">
          Scan a box barcode or use your camera to check live stock counts and take quick actions.
        </p>
      </div>

      <Card className="no-print">
        <CardContent className="pt-5">
          <BarcodeScanner onScan={(b) => void lookupBox(b)} loading={loading} />
        </CardContent>
      </Card>

      {box && (
        <div className="space-y-6">
          {isBoxDepleted && (
            <div className="no-print rounded-lg border border-zinc-300 bg-zinc-100 p-4 text-sm font-medium text-zinc-700">
              This box is empty. You can still view its activity history or reprint its label.
            </div>
          )}

          {/* Live Box Dossier */}
          <Card className="no-print">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5">
                  <CardTitle className="font-mono text-xl font-bold tabular-nums">
                    {box.barcode}
                  </CardTitle>
                  <StatusBadge status={box.status} />
                </div>
                <p className="mt-1 text-sm font-medium text-zinc-800">
                  <span className="font-mono font-semibold">{box.product.sku}</span> —{" "}
                  {box.product.title}
                </p>
                <p className="text-xs text-zinc-500">
                  Warehouse: <span className="font-mono font-semibold">{box.warehouse.code}</span> ({box.warehouse.name})
                  {box.lotNo ? ` • Lot: ${box.lotNo}` : ""}
                </p>
              </div>
              <p className="font-mono text-xs text-zinc-500 tabular-nums">
                Total Check: {box.initialQty} items accounted for
              </p>
            </CardHeader>

            <CardContent className="space-y-5">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
                {[
                  { label: "Starting", val: box.initialQty, cls: "text-zinc-900" },
                  { label: "In Stock", val: box.availableQty, cls: "text-emerald-700" },
                  { label: "Mechanic", val: box.reservedMechanicQty, cls: "text-amber-700" },
                  { label: "Order", val: box.reservedOrderQty, cls: "text-sky-700" },
                  { label: "In Transit", val: box.inTransitQty, cls: "text-violet-700" },
                  { label: "Sold", val: box.soldQty, cls: "text-indigo-700" },
                  { label: "Damaged", val: box.damagedQty, cls: "text-rose-700" },
                ].map((bucket) => (
                  <div
                    key={bucket.label}
                    className="rounded-md border border-zinc-200 bg-zinc-50 p-3"
                  >
                    <p className="text-[11px] font-medium uppercase text-zinc-500">
                      {bucket.label}
                    </p>
                    <p className={`font-mono text-xl font-bold tabular-nums ${bucket.cls}`}>
                      {bucket.val}
                    </p>
                  </div>
                ))}
              </div>

              {/* 7 Contextual Quick Actions */}
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Quick Actions
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  <button
                    type="button"
                    disabled={box.availableQty < 1 || box.status !== "ACTIVE"}
                    onClick={() => {
                      setActiveAction("ISSUE_MECH");
                      setIssueQty(1);
                      setIssueTicketId(matchingWarehouseTickets[0]?.id || "");
                    }}
                    className="inline-flex min-h-11 items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 text-sm font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-40"
                  >
                    <Wrench className="h-4 w-4" />
                    1. Issue to Mechanic
                  </button>

                  <Link
                    href={`/admin/orders?barcode=${encodeURIComponent(box.barcode)}`}
                    className="inline-flex min-h-11 items-center gap-2 rounded-md border border-sky-200 bg-sky-50 px-3 text-sm font-medium text-sky-900 hover:bg-sky-100"
                  >
                    <ShoppingCart className="h-4 w-4" />
                    2. Dispatch Customer Order
                  </Link>

                  <Link
                    href={`/admin/mechanics/returns?barcode=${encodeURIComponent(box.barcode)}`}
                    className="inline-flex min-h-11 items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
                  >
                    <ClipboardCheck className="h-4 w-4" />
                    3. Verify Mechanic Return
                  </Link>

                  <button
                    type="button"
                    disabled={box.availableQty < 1 || box.status !== "ACTIVE"}
                    onClick={() => {
                      setActiveAction("TRANSFER");
                      setTransferQty(box.availableQty);
                      setTransferToWhId(otherWarehouses[0]?.id || "");
                    }}
                    className="inline-flex min-h-11 items-center gap-2 rounded-md border border-violet-200 bg-violet-50 px-3 text-sm font-medium text-violet-900 hover:bg-violet-100 disabled:opacity-40"
                  >
                    <ArrowLeftRight className="h-4 w-4" />
                    4. Transfer Warehouse
                  </button>

                  {isManagerOrAdmin && (
                    <button
                      type="button"
                      disabled={box.availableQty < 1 || box.status !== "ACTIVE"}
                      onClick={() => {
                        setActiveAction("DAMAGED");
                        setDamageQty(1);
                      }}
                      className="inline-flex min-h-11 items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 text-sm font-medium text-rose-900 hover:bg-rose-100 disabled:opacity-40"
                    >
                      <AlertOctagon className="h-4 w-4" />
                      5. Mark Damaged
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowPrint((v) => !v)}
                    className="inline-flex min-h-11 items-center gap-2 rounded-md border border-zinc-300 bg-white px-3 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
                  >
                    <Printer className="h-4 w-4" />
                    6. Reprint Sticker
                  </button>

                  {isManagerOrAdmin && (
                    <button
                      type="button"
                      disabled={box.status === "IN_TRANSIT"}
                      onClick={() => {
                        setActiveAction("ADJUST_STOCK");
                        setAdjustMode("ADD");
                        setAdjustValue(1);
                        setAdjustLotNo(box.lotNo || "");
                      }}
                      className="inline-flex min-h-11 items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 text-sm font-medium text-blue-900 hover:bg-blue-100 disabled:opacity-40 sm:col-span-2 lg:col-span-3"
                    >
                      <SlidersHorizontal className="h-4 w-4" />
                      Adjust Stock
                    </button>
                  )}
                </div>
              </div>

              {/* Action Forms */}
              {activeAction === "ISSUE_MECH" && (
                matchingWarehouseTickets.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/50 p-4 text-xs text-amber-900">
                    <span>
                      No open Service Tickets found in warehouse{" "}
                      <strong className="font-mono">{box.warehouse.code}</strong>.
                    </span>
                    <Link
                      href="/admin/mechanics/requests"
                      className="font-semibold underline"
                    >
                      Create Service Ticket →
                    </Link>
                  </div>
                ) : (
                  <form
                    onSubmit={handleIssueMechanic}
                    className="grid gap-3 rounded-lg border border-amber-200 bg-amber-50/50 p-4 sm:grid-cols-4"
                  >
                    <select
                      required
                      value={issueTicketId}
                      onChange={(e) => setIssueTicketId(e.target.value)}
                      className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 text-sm sm:col-span-2"
                    >
                      <option value="">Select Open Service Ticket...</option>
                      {matchingWarehouseTickets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.ticketNo} — {t.mechanic.name} ({t.customerName})
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      type="number"
                      min={1}
                      max={box.availableQty}
                      value={issueQty}
                      onChange={(e) => setIssueQty(Number(e.target.value))}
                      className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base"
                    />
                    <button
                      type="submit"
                      disabled={actionBusy !== null}
                      className="min-h-11 rounded-md bg-amber-700 px-4 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-50"
                    >
                      {actionBusy === "ISSUE_MECH" ? "Issuing..." : "Confirm Issue"}
                    </button>
                  </form>
                )
              )}

              {activeAction === "TRANSFER" && (
                <form
                  onSubmit={handleQuickTransfer}
                  className="grid gap-3 rounded-lg border border-violet-200 bg-violet-50/50 p-4 sm:grid-cols-4"
                >
                  <select
                    required
                    value={transferToWhId}
                    onChange={(e) => setTransferToWhId(e.target.value)}
                    className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 text-sm sm:col-span-2"
                  >
                    <option value="">Target Warehouse...</option>
                    {otherWarehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    type="number"
                    min={1}
                    max={box.availableQty}
                    value={transferQty}
                    onChange={(e) => setTransferQty(Number(e.target.value))}
                    className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base"
                  />
                  <button
                    type="submit"
                    disabled={actionBusy !== null}
                    className="min-h-11 rounded-md bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    {actionBusy === "TRANSFER" ? "Dispatching..." : "Dispatch Transfer"}
                  </button>
                </form>
              )}

              {activeAction === "DAMAGED" && (
                <form
                  onSubmit={handleMarkDamaged}
                  className="grid gap-3 rounded-lg border border-rose-200 bg-rose-50/50 p-4 sm:grid-cols-4"
                >
                  <input
                    required
                    type="number"
                    min={1}
                    max={box.availableQty}
                    value={damageQty}
                    onChange={(e) => setDamageQty(Number(e.target.value))}
                    className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base"
                  />
                  <input
                    required
                    value={damageReason}
                    onChange={(e) => setDamageReason(e.target.value)}
                    placeholder="Reason (e.g. Cracked seal during rack move)"
                    className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 text-sm sm:col-span-2"
                  />
                  <button
                    type="submit"
                    disabled={actionBusy !== null}
                    className="min-h-11 rounded-md bg-rose-700 px-4 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50"
                  >
                    {actionBusy === "DAMAGED" ? "Saving..." : "Confirm Damaged"}
                  </button>
                </form>
              )}

              {activeAction === "ADJUST_STOCK" && (
                <form
                  onSubmit={handleAdjustStock}
                  className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/50 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-blue-950">
                      Update Stock Count
                    </span>
                    <span className="font-mono tabular-nums text-blue-900">
                      New In-Stock Count:{" "}
                      <strong>{box.availableQty}</strong> →{" "}
                      <strong>
                        {adjustMode === "ADD"
                          ? box.availableQty + Math.max(0, adjustValue)
                          : adjustMode === "REMOVE"
                          ? Math.max(0, box.availableQty - Math.max(0, adjustValue))
                          : Math.max(0, adjustValue)}
                      </strong>
                    </span>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-5">
                    <select
                      value={adjustMode}
                      onChange={(e) => {
                        const mode = e.target.value as "ADD" | "REMOVE" | "SET_EXACT";
                        setAdjustMode(mode);
                        setAdjustValue(mode === "SET_EXACT" ? box.availableQty : 1);
                      }}
                      aria-label="Adjustment Mode"
                      className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 text-base font-medium sm:text-sm"
                    >
                      <option value="ADD">Add Stock (+)</option>
                      <option value="REMOVE">Remove Stock (-)</option>
                      <option value="SET_EXACT">Set Exact Count</option>
                    </select>
                    <input
                      required
                      type="number"
                      min={adjustMode === "SET_EXACT" ? 0 : 1}
                      max={adjustMode === "REMOVE" ? box.availableQty : 10000}
                      value={adjustValue}
                      onChange={(e) => setAdjustValue(Number(e.target.value))}
                      aria-label="Adjustment Quantity"
                      className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base tabular-nums"
                    />
                    <input
                      value={adjustLotNo}
                      onChange={(e) => setAdjustLotNo(e.target.value)}
                      placeholder="Lot No (optional)"
                      aria-label="Adjustment Lot No"
                      className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base sm:text-sm"
                    />
                    <input
                      required
                      minLength={3}
                      value={adjustReason}
                      onChange={(e) => setAdjustReason(e.target.value)}
                      placeholder="Reason for change (required)"
                      aria-label="Adjustment Reason"
                      className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 text-base sm:col-span-2 sm:text-sm"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={actionBusy !== null}
                      className="min-h-11 rounded-md bg-blue-700 px-5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                    >
                      {actionBusy === "ADJUST_STOCK"
                        ? "Applying Adjustment..."
                        : "Apply Stock Adjustment"}
                    </button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>

          {showPrint && sticker && <StickerPrintSheet stickers={[sticker]} heading="Reprint Box Sticker" />}

          {/* Box Audit Timeline */}
          <Card className="no-print">
            <CardHeader>
              <CardTitle className="text-sm font-semibold">
                Box Activity History ({box.ledgers.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 text-zinc-500">
                  <tr>
                    <th className="py-2 pr-3">Action</th>
                    <th className="py-2 pr-3 text-right">Change</th>
                    <th className="py-2 pr-3 text-right">In Stock After</th>
                    <th className="py-2 pr-3">Note</th>
                    <th className="py-2">Updated By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {box.ledgers.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 pr-3">
                        <StatusBadge status={l.movementType} />
                      </td>
                      <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">
                        {l.qtyDelta > 0 ? `+${l.qtyDelta}` : l.qtyDelta}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">
                        {l.availableAfter}
                      </td>
                      <td className="py-2 pr-3 text-zinc-700">{l.note || "—"}</td>
                      <td className="py-2 text-zinc-500">{l.actor.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function ScannerPage() {
  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-lg bg-zinc-200" />}>
      <ScannerContent />
    </Suspense>
  );
}
