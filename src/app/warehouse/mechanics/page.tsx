"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, FileCheck2, Pencil, RefreshCw, Save, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExportMenu, downloadCsv } from "@/components/export-menu";
import { StatusBadge } from "@/components/status-badge";
import { QtyStepper } from "@/components/ui/qty-stepper";
import { cn } from "@/lib/utils";

interface DraftItem {
  id: string;
  qty: number;
  unitPrice: string;
  product: {
    id: string;
    sku: string;
    title: string;
    imageDataUrl?: string | null;
  };
  boxBatch: { barcode: string };
}

interface DraftOrder {
  id: string;
  draftNo: string;
  status: string;
  medusaDraftOrderId: string | null;
  externalInvoiceNo: string | null;
  ackNote: string | null;
  notes: string | null;
  createdAt: string;
  mechanic: { id?: string; name: string; empCode: string | null };
  warehouse: { code: string };
  items: DraftItem[];
}

function isActiveStatus(status: string) {
  return (
    status === "PENDING_ACK" ||
    status === "RESERVED" ||
    status === "DISPUTED"
  );
}

function statusLabel(status: string) {
  if (status === "PENDING_ACK") return "Waiting Ack";
  if (status === "RESERVED") return "Reserved";
  if (status === "INVOICED") return "Invoiced";
  if (status === "DISPUTED") return "Rejected";
  if (status === "CANCELLED") return "Cancelled";
  return status;
}

export default function WarehouseMechanicsDraftsPage() {
  const [drafts, setDrafts] = useState<DraftOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQty, setEditQty] = useState<Record<string, number>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedMechKey, setExpandedMechKey] = useState<string | null>(null);

  const loadDrafts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/warehouse/mechanics", { cache: "no-store" });
      const json = await res.json();
      if (res.ok) setDrafts(json.drafts || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDrafts();
  }, [loadDrafts]);

  const activeDrafts = useMemo(
    () => drafts.filter((d) => isActiveStatus(d.status)),
    [drafts]
  );

  const mechanicsGrouped = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        empCode: string | null;
        drafts: DraftOrder[];
        activeCount: number;
      }
    >();
    for (const d of drafts) {
      const key = d.mechanic.id || d.mechanic.empCode || d.mechanic.name;
      const existing = map.get(key);
      if (existing) {
        existing.drafts.push(d);
        if (isActiveStatus(d.status)) existing.activeCount += 1;
      } else {
        map.set(key, {
          key,
          name: d.mechanic.name,
          empCode: d.mechanic.empCode,
          drafts: [d],
          activeCount: isActiveStatus(d.status) ? 1 : 0,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [drafts]);

  function startEdit(draft: DraftOrder) {
    const map: Record<string, number> = {};
    for (const item of draft.items) {
      map[item.id] = item.qty;
    }
    setEditQty(map);
    setEditingId(draft.id);
  }

  async function saveDraftEdit(draft: DraftOrder) {
    setBusyId(`save-${draft.id}`);
    try {
      const res = await fetch(`/api/warehouse/mechanics/${draft.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: draft.items.map((item) => ({
            itemId: item.id,
            qty: Number(editQty[item.id] ?? item.qty),
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Update failed");
      toast.success(
        `Draft ${draft.draftNo} updated in Medusa & unused stock returned!`
      );
      setEditingId(null);
      await loadDrafts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function requestFinalInvoice(draft: DraftOrder) {
    setBusyId(`inv-${draft.id}`);
    try {
      const res = await fetch(`/api/warehouse/mechanics/${draft.id}/invoice`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Invoice request failed");
      toast.success(
        `Final invoice ${json.invoiceNo} generated for ${draft.draftNo}!`
      );
      await loadDrafts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  function handleExportCsv() {
    const today = new Date().toISOString().slice(0, 10);
    const headers = [
      "Draft No",
      "Status",
      "Mechanic Name",
      "Mechanic Code",
      "Warehouse",
      "SKU",
      "Product Title",
      "Box Barcode",
      "Qty",
      "Unit Price",
      "Medusa Draft ID",
      "Final Invoice No",
      "Created At",
    ];
    const rows: Array<Array<string | number | null>> = [];
    for (const d of drafts) {
      if (d.items.length === 0) {
        rows.push([
          d.draftNo,
          d.status,
          d.mechanic.name,
          d.mechanic.empCode ?? "",
          d.warehouse.code,
          "",
          "",
          "",
          0,
          0,
          d.medusaDraftOrderId ?? "",
          d.externalInvoiceNo ?? "",
          d.createdAt,
        ]);
      } else {
        for (const item of d.items) {
          rows.push([
            d.draftNo,
            d.status,
            d.mechanic.name,
            d.mechanic.empCode ?? "",
            d.warehouse.code,
            item.product.sku,
            item.product.title,
            item.boxBatch.barcode,
            item.qty,
            item.unitPrice,
            d.medusaDraftOrderId ?? "",
            d.externalInvoiceNo ?? "",
            d.createdAt,
          ]);
        }
      }
    }
    downloadCsv(`lisco-mechanic-drafts-${today}.csv`, headers, rows);
  }

  function renderDraftCard(draft: DraftOrder, compact = false) {
    const isEditing = editingId === draft.id;
    return (
      <Card
        key={draft.id}
        className={cn(
          "gap-2 py-3",
          compact && "border-zinc-200 bg-white shadow-none"
        )}
      >
        <CardHeader className="px-3.5 pb-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="font-mono text-xs font-bold text-zinc-950">
                {draft.draftNo}
              </CardTitle>
              {!compact && (
                <p className="text-xs font-medium text-zinc-700">
                  {draft.mechanic.name} ({draft.mechanic.empCode || "MECH"})
                </p>
              )}
              {draft.medusaDraftOrderId && (
                <p className="truncate font-mono text-[10px] text-zinc-400">
                  Medusa: {draft.medusaDraftOrderId}
                </p>
              )}
            </div>
            <StatusBadge
              status={draft.status}
              label={statusLabel(draft.status)}
            />
          </div>
        </CardHeader>
        <CardContent className="space-y-2 px-3.5">
          {draft.items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2">
                {item.product.imageDataUrl && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={item.product.imageDataUrl}
                    alt={item.product.title}
                    className="h-8 w-8 shrink-0 rounded border border-zinc-200 bg-white object-contain"
                  />
                )}
                <div className="min-w-0">
                  <p className="font-mono font-bold text-zinc-900">
                    {item.product.sku}
                  </p>
                  <p className="truncate text-[11px] text-zinc-500">
                    {item.boxBatch.barcode}
                  </p>
                </div>
              </div>

              {isEditing ? (
                <QtyStepper
                  size="sm"
                  value={editQty[item.id] ?? item.qty}
                  min={0}
                  max={item.qty}
                  ariaLabel={`Quantity for ${item.product.sku}`}
                  onChange={(q) =>
                    setEditQty((prev) => ({
                      ...prev,
                      [item.id]: q,
                    }))
                  }
                />
              ) : (
                <span className="font-mono text-sm font-bold tabular-nums text-zinc-900">
                  ×{item.qty}
                </span>
              )}
            </div>
          ))}

          {draft.ackNote && (
            <p className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800">
              Issue Note: {draft.ackNote}
            </p>
          )}

          {draft.externalInvoiceNo && (
            <p className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-emerald-800">
              Final Invoice: {draft.externalInvoiceNo}
            </p>
          )}

          {draft.status === "PENDING_ACK" && (
            <p className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
              Waiting for {draft.mechanic.name} to confirm on their phone. Once accepted, stock moves to <strong>Reserved</strong>.
            </p>
          )}

          {(draft.status === "RESERVED" || draft.status === "PENDING_ACK") && (
            <div className="no-print flex gap-2 pt-0.5">
              {isEditing ? (
                <>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void saveDraftEdit(draft)}
                    className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-700 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {busyId === `save-${draft.id}` ? "Saving..." : "Save Draft"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="inline-flex min-h-9 items-center justify-center rounded-lg border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => startEdit(draft)}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  {draft.status === "RESERVED" && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void requestFinalInvoice(draft)}
                      className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                    >
                      <FileCheck2 className="h-4 w-4" />
                      {busyId === `inv-${draft.id}`
                        ? "Requesting..."
                        : "Request Final Invoice"}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-zinc-950">Mechanic Drafts</h1>
          <p className="text-[11px] text-zinc-500">
            Active requests &amp; per-mechanic history.
          </p>
        </div>
        <div className="no-print flex shrink-0 items-center gap-1.5">
          <ExportMenu onExportCsv={handleExportCsv} />
          <button
            type="button"
            onClick={() => void loadDrafts()}
            className="inline-flex h-9 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 text-xs font-medium"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Section 1: Active Requests */}
      <section className="space-y-2.5">
        <p className="px-0.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          Active Requests ({activeDrafts.length})
        </p>
        {activeDrafts.length === 0 ? (
          <Card className="gap-0 py-0">
            <CardContent className="py-6 text-center text-xs text-zinc-500">
              No active requests waiting right now.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2.5">
            {activeDrafts.map((draft) => renderDraftCard(draft, false))}
          </div>
        )}
      </section>

      {/* Section 2: Mechanics List (accordion like Products) */}
      <section className="space-y-2.5">
        <p className="px-0.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          Mechanics ({mechanicsGrouped.length})
        </p>
        {mechanicsGrouped.length === 0 ? (
          <Card className="gap-0 py-0">
            <CardContent className="py-6 text-center text-xs text-zinc-500">
              No mechanic records yet. Use{" "}
              <strong>Assign Part to Mechanic</strong> on Home.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2">
            {mechanicsGrouped.map((mech) => {
              const isOpen = expandedMechKey === mech.key;
              return (
                <Card
                  key={mech.key}
                  className="gap-0 overflow-hidden border-zinc-200 py-0"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedMechKey(isOpen ? null : mech.key)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-zinc-50/70"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="truncate text-sm font-semibold text-zinc-950">
                        {mech.name}
                      </p>
                      <p className="font-mono text-[11px] text-zinc-500">
                        {mech.empCode || "MECH"} • {mech.drafts.length} draft
                        {mech.drafts.length === 1 ? "" : "s"}
                        {mech.activeCount > 0 ? ` • ${mech.activeCount} active` : ""}
                      </p>
                    </div>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200",
                        isOpen && "rotate-180 text-blue-700"
                      )}
                    />
                  </button>

                  {isOpen && (
                    <CardContent className="space-y-2 border-t border-zinc-100 bg-zinc-50/60 p-3">
                      {mech.drafts.map((draft) => renderDraftCard(draft, true))}
                    </CardContent>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
