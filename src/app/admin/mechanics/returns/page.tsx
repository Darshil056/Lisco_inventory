"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  FilterX,
  Receipt,
  RotateCcw,
  ScanBarcode,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import { useAdminSession } from "@/components/admin/admin-session-context";
import { StatusBadge } from "@/components/status-badge";
import { formatInr } from "@/lib/utils";

interface CustodyRow {
  id: string;
  qtyIssued: number;
  qtyReturned: number;
  qtySold: number;
  qtyDamaged: number;
  penaltyAmount: string;
  invoiceNumber: string | null;
  status: string;
  ticket: { ticketNo: string; customerName: string; status: string };
  mechanic: { name: string; empCode: string | null };
  warehouse: { code: string };
  product: { sku: string; title: string; unitPrice: string };
  boxBatch: { barcode: string };
}

function MechanicReturnsContent() {
  const { isManagerOrAdmin } = useAdminSession();
  const searchParams = useSearchParams();
  const queryBarcode = (searchParams.get("barcode") || "").trim().toUpperCase();

  const [view, setView] = useState<"OPEN" | "RECONCILED" | "ALL">("OPEN");
  const [items, setItems] = useState<CustodyRow[]>([]);
  const [barcodeFilter, setBarcodeFilter] = useState(queryBarcode);
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});
  const [barcodeMap, setBarcodeMap] = useState<Record<string, string>>({});
  const [invoiceMap, setInvoiceMap] = useState<Record<string, string>>({});
  const [penaltyMap, setPenaltyMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setBarcodeFilter(queryBarcode);
  }, [queryBarcode]);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch(`/api/mechanics/reconcile?view=${view}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load custody items");
      setItems(json.custodyItems || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Load error");
    }
  }, [view]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const visibleItems = useMemo(() => {
    if (!barcodeFilter) return items;
    return items.filter(
      (item) => item.boxBatch.barcode.toUpperCase() === barcodeFilter
    );
  }, [items, barcodeFilter]);

  function handleTopBoxScan(raw: string) {
    const code = raw.trim().toUpperCase();
    setBarcodeFilter(code);
    const matching = items.filter(
      (item) => item.boxBatch.barcode.toUpperCase() === code
    );
    if (matching.length > 0) {
      setBarcodeMap((prev) => {
        const next = { ...prev };
        for (const m of matching) {
          next[m.id] = code;
        }
        return next;
      });
      toast.success(`Filtered ${matching.length} custody item(s) for ${code}`);
    } else {
      toast.info(`No custody items in current tab for ${code}`);
    }
  }

  async function reconcile(
    item: CustodyRow,
    action: "RETURN_UNUSED" | "MARK_DAMAGED" | "RECONCILE_SOLD"
  ) {
    const pending =
      item.qtyIssued - item.qtyReturned - item.qtySold - item.qtyDamaged;
    const qty = qtyMap[item.id] ?? 1;
    if (qty < 1 || qty > pending) {
      toast.error(`Qty must be between 1 and ${pending}`);
      return;
    }

    setBusyId(`${action}-${item.id}`);
    try {
      const res = await fetch("/api/mechanics/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          custodyItemId: item.id,
          action,
          qty,
          scanBarcode:
            action === "RETURN_UNUSED"
              ? barcodeMap[item.id] || barcodeFilter || item.boxBatch.barcode
              : undefined,
          invoiceNumber:
            action === "RECONCILE_SOLD" ? invoiceMap[item.id] : undefined,
          penaltyAmount:
            action === "MARK_DAMAGED"
              ? Number(penaltyMap[item.id] ?? item.product.unitPrice)
              : undefined,
          damageNote:
            action === "MARK_DAMAGED" ? "Damaged/missing in field custody" : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Reconciliation failed");
      toast.success(
        json.ticketPendingCount === 0
          ? "Reconciled! Ticket pending = 0 → ServiceTicket CLOSED"
          : `Reconciled (${json.ticketPendingCount} pending on ticket)`
      );
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Reconciliation error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          Part Returns &amp; Daily Settlement
        </h1>
        <p className="text-xs text-zinc-500">
          Close out parts issued to mechanics: return unused items to a box, mark sold with an invoice, or record lost/damaged items.
        </p>
      </div>

      <Card>
        <CardContent className="pt-4 space-y-3">
          <BarcodeScanner
            autoFocus={false}
            buttonLabel="Filter Box"
            placeholder="Scan source box BX-... to verify return"
            onScan={handleTopBoxScan}
          />
          <Tabs
            value={view}
            onValueChange={(v) => setView(v as "OPEN" | "RECONCILED" | "ALL")}
          >
            <TabsList>
              <TabsTrigger value="OPEN" className="min-h-10">
                Pending Return
              </TabsTrigger>
              <TabsTrigger value="RECONCILED" className="min-h-10">
                Completed
              </TabsTrigger>
              <TabsTrigger value="ALL" className="min-h-10">
                All Items
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </CardContent>
      </Card>

      {barcodeFilter && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
          <div className="flex items-center gap-2">
            <ScanBarcode className="h-4 w-4 text-emerald-700" />
            <span>
              Filtered by Box:{" "}
              <strong className="font-mono">{barcodeFilter}</strong> (
              {visibleItems.length} matching custody item(s))
            </span>
          </div>
          <button
            type="button"
            onClick={() => setBarcodeFilter("")}
            className="inline-flex min-h-9 items-center gap-1 rounded-md border border-emerald-300 bg-white px-2.5 font-medium text-emerald-900 hover:bg-emerald-100"
          >
            <FilterX className="h-3.5 w-3.5" />
            Show All Custody Items
          </button>
        </div>
      )}

      <div className="space-y-4">
        {visibleItems.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-zinc-500">
              {barcodeFilter
                ? `No mechanic custody items issued from box ${barcodeFilter} in this tab.`
                : "No mechanic custody items in this view."}
            </CardContent>
          </Card>
        ) : (
          visibleItems.map((item) => {
            const pending =
              item.qtyIssued - item.qtyReturned - item.qtySold - item.qtyDamaged;
            const isHighlighted = Boolean(
              barcodeFilter &&
                item.boxBatch.barcode.toUpperCase() === barcodeFilter
            );
            return (
              <Card
                key={item.id}
                className={
                  isHighlighted ? "border-emerald-400 ring-1 ring-emerald-300" : undefined
                }
              >
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm font-semibold">
                        <span className="font-mono">{item.ticket.ticketNo}</span> •{" "}
                        {item.ticket.customerName} • {item.mechanic.name} (
                        {item.mechanic.empCode || "MECH"})
                      </CardTitle>
                      <p className="text-xs text-zinc-500">
                        <span className="font-mono font-semibold">{item.product.sku}</span>{" "}
                        ({item.product.title}) • Box:{" "}
                        <span className="font-mono font-semibold">
                          {item.boxBatch.barcode}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={item.status} />
                      <StatusBadge status={item.ticket.status} />
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 font-mono text-xs tabular-nums">
                    <div className="rounded border border-zinc-200 bg-zinc-50 p-2">
                      <span className="text-zinc-500 block">Issued</span>
                      <strong>{item.qtyIssued}</strong>
                    </div>
                    <div className="rounded border border-zinc-200 bg-zinc-50 p-2">
                      <span className="text-emerald-700 block">Returned</span>
                      <strong>{item.qtyReturned}</strong>
                    </div>
                    <div className="rounded border border-zinc-200 bg-zinc-50 p-2">
                      <span className="text-indigo-700 block">Sold</span>
                      <strong>{item.qtySold}</strong>
                    </div>
                    <div className="rounded border border-zinc-200 bg-zinc-50 p-2">
                      <span className="text-rose-700 block">Damaged</span>
                      <strong>{item.qtyDamaged}</strong>
                    </div>
                    <div className="rounded border border-amber-200 bg-amber-50 p-2">
                      <span className="text-amber-800 block">Pending</span>
                      <strong>{pending}</strong>
                    </div>
                    <div className="rounded border border-rose-200 bg-rose-50 p-2">
                      <span className="text-rose-800 block">Damage Charge</span>
                      <strong>{formatInr(item.penaltyAmount)}</strong>
                    </div>
                  </div>

                  {pending > 0 && (
                    <div className="grid gap-2.5 rounded-md border border-zinc-200 bg-zinc-50 p-3 sm:grid-cols-4">
                      <input
                        type="number"
                        min={1}
                        max={pending}
                        value={qtyMap[item.id] ?? 1}
                        onChange={(e) =>
                          setQtyMap((m) => ({
                            ...m,
                            [item.id]: Number(e.target.value),
                          }))
                        }
                        aria-label="Reconcile Qty"
                        className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base sm:text-sm"
                      />

                      {/* Return Unused */}
                      <div className="flex gap-1.5">
                        <input
                          value={
                            barcodeMap[item.id] ??
                            (barcodeFilter || item.boxBatch.barcode)
                          }
                          onChange={(e) =>
                            setBarcodeMap((m) => ({
                              ...m,
                              [item.id]: e.target.value,
                            }))
                          }
                          placeholder="Scan Box BX-..."
                          aria-label={`Return Box Barcode for ${item.ticket.ticketNo}`}
                          className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-2.5 font-mono text-base uppercase sm:text-xs"
                        />
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void reconcile(item, "RETURN_UNUSED")}
                          className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md bg-emerald-700 px-3 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {busyId === `RETURN_UNUSED-${item.id}` ? "..." : "Return"}
                        </button>
                      </div>

                      {/* Sold via Verified Invoice (Manager / Admin only) */}
                      {isManagerOrAdmin && (
                        <div className="flex gap-1.5">
                          <input
                            value={invoiceMap[item.id] ?? ""}
                            onChange={(e) =>
                              setInvoiceMap((m) => ({
                                ...m,
                                [item.id]: e.target.value,
                              }))
                            }
                            placeholder="INV/26-27/0001"
                            className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-2.5 font-mono text-base uppercase sm:text-xs"
                          />
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void reconcile(item, "RECONCILE_SOLD")}
                            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md bg-indigo-700 px-3 text-xs font-medium text-white hover:bg-indigo-800 disabled:opacity-50"
                          >
                            <Receipt className="h-3.5 w-3.5" />
                            {busyId === `RECONCILE_SOLD-${item.id}` ? "..." : "Sold"}
                          </button>
                        </div>
                      )}

                      {/* Lost / Damaged Penalty (Manager / Admin only) */}
                      {isManagerOrAdmin && (
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            min={0}
                            value={penaltyMap[item.id] ?? item.product.unitPrice}
                            onChange={(e) =>
                              setPenaltyMap((m) => ({
                                ...m,
                                [item.id]: e.target.value,
                              }))
                            }
                            placeholder="Penalty ₹"
                            aria-label={`Penalty Amount for ${item.ticket.ticketNo}`}
                            className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-2.5 font-mono text-base sm:text-xs"
                          />
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void reconcile(item, "MARK_DAMAGED")}
                            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md bg-rose-700 px-3 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-50"
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {busyId === `MARK_DAMAGED-${item.id}` ? "..." : "Lost"}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}

export default function MechanicReturnsPage() {
  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-lg bg-zinc-200" />}>
      <MechanicReturnsContent />
    </Suspense>
  );
}
