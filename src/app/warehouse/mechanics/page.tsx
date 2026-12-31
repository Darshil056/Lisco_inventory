"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  ClipboardList,
  FileCheck2,
  Pencil,
  RefreshCw,
  Save,
  Search,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExportMenu, downloadCsv } from "@/components/export-menu";
import { StatusBadge } from "@/components/status-badge";
import { QtyStepper } from "@/components/ui/qty-stepper";
import { Pagination } from "@/components/ui/pagination";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ListSkeleton } from "@/components/shared/list-skeleton";
import { usePaginatedList } from "@/hooks/use-paginated-list";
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

interface DraftsResponse {
  drafts: DraftOrder[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export default function WarehouseMechanicsDraftsPage() {
  const [tab, setTab] = useState<"active" | "history">("active");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQty, setEditQty] = useState<Record<string, number>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const url = `/api/warehouse/mechanics?tab=${tab}&page=${page}&pageSize=${pageSize}&search=${encodeURIComponent(
    debouncedSearch
  )}`;
  const { data, loading, error, refresh } = usePaginatedList<DraftsResponse>(url);

  const drafts = data?.drafts ?? [];
  const pagination = data?.pagination ?? {
    page,
    pageSize,
    total: 0,
    totalPages: 1,
  };

  function startEdit(draft: DraftOrder) {
    const map: Record<string, number> = {};
    for (const item of draft.items) map[item.id] = item.qty;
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
      if (!res.ok) throw new Error(json.error || "Could not save changes");
      toast.success(`Saved. Unused parts are back in stock.`);
      setEditingId(null);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save changes");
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
      if (!res.ok) throw new Error(json.error || "Could not request bill");
      toast.success(`Bill ${json.invoiceNo} is ready. Now send it out from Stock Out.`);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not request bill");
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
      "Final Bill No",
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
            d.externalInvoiceNo ?? "",
            d.createdAt,
          ]);
        }
      }
    }
    downloadCsv(`lisco-mechanic-handovers-${today}.csv`, headers, rows);
  }

  function renderDraftCard(draft: DraftOrder, compact = false) {
    const isEditing = editingId === draft.id;
    const canEdit =
      tab === "active" &&
      (draft.status === "RESERVED" || draft.status === "PENDING_ACK");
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
              <CardTitle className="font-mono text-sm font-bold text-zinc-950">
                {draft.draftNo}
              </CardTitle>
              <p className="text-sm font-medium text-zinc-700">
                {draft.mechanic.name} ({draft.mechanic.empCode || "MECH"})
              </p>
              <p className="text-xs text-zinc-500">
                {new Date(draft.createdAt).toLocaleString("en-IN")}
              </p>
            </div>
            <StatusBadge status={draft.status} />
          </div>
        </CardHeader>
        <CardContent className="space-y-2 px-3.5">
          {draft.items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-sm"
            >
              <div className="flex min-w-0 items-center gap-2">
                {item.product.imageDataUrl && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={item.product.imageDataUrl}
                    alt={item.product.title}
                    className="h-9 w-9 shrink-0 rounded border border-zinc-200 bg-white object-contain"
                  />
                )}
                <div className="min-w-0">
                  <p className="truncate font-medium text-zinc-900">
                    {item.product.title}
                  </p>
                  <p className="truncate font-mono text-xs text-zinc-500">
                    {item.product.sku} • {item.boxBatch.barcode}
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
                    setEditQty((prev) => ({ ...prev, [item.id]: q }))
                  }
                />
              ) : (
                <span className="shrink-0 font-mono text-base font-bold tabular-nums text-zinc-900">
                  ×{item.qty}
                </span>
              )}
            </div>
          ))}

          {draft.ackNote && (
            <p className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800">
              Problem reported: {draft.ackNote}
            </p>
          )}

          {draft.externalInvoiceNo && (
            <p className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-emerald-800">
              Bill number: {draft.externalInvoiceNo}
            </p>
          )}

          {draft.status === "PENDING_ACK" && (
            <p className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
              Waiting for {draft.mechanic.name} to confirm on their phone.
            </p>
          )}
          {draft.status === "RESERVED" && (
            <p className="rounded border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs text-blue-800">
              Parts are with the mechanic. Reduce quantity or request the bill.
            </p>
          )}
          {draft.status === "INVOICED" && (
            <p className="rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs text-indigo-800">
              Bill is ready. Send it out from Stock Out / Hand Over to mark it sold.
            </p>
          )}

          {canEdit && (
            <div className="no-print flex gap-2 pt-0.5">
              {isEditing ? (
                <>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void saveDraftEdit(draft)}
                    className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-700 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" />
                    {busyId === `save-${draft.id}` ? "Saving..." : "Save changes"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    aria-label="Cancel edit"
                    className="inline-flex min-h-11 items-center justify-center rounded-lg border border-zinc-300 bg-white px-3 text-sm font-medium text-zinc-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => startEdit(draft)}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"
                  >
                    <Pencil className="h-4 w-4" />
                    Reduce qty
                  </button>
                  {draft.status === "RESERVED" && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void requestFinalInvoice(draft)}
                      className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                    >
                      <FileCheck2 className="h-4 w-4" />
                      {busyId === `inv-${draft.id}`
                        ? "Requesting..."
                        : "Request bill"}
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
      <PageHeader
        title="Parts with Mechanics"
        subtitle="What mechanics have taken and what is ready to bill."
        actions={
          <>
            <ExportMenu onExportCsv={handleExportCsv} />
            <button
              type="button"
              onClick={() => void refresh()}
              aria-label="Refresh list"
              className="inline-flex h-10 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 text-sm font-medium"
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            </button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-2 rounded-xl border border-zinc-200 bg-white p-1">
        <button
          type="button"
          onClick={() => {
            setTab("active");
            setPage(1);
            setEditingId(null);
          }}
          className={cn(
            "min-h-11 rounded-lg text-sm font-semibold transition",
            tab === "active"
              ? "bg-blue-700 text-white"
              : "text-zinc-600 hover:bg-zinc-50"
          )}
        >
          Active
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("history");
            setPage(1);
            setEditingId(null);
          }}
          className={cn(
            "min-h-11 rounded-lg text-sm font-semibold transition",
            tab === "history"
              ? "bg-blue-700 text-white"
              : "text-zinc-600 hover:bg-zinc-50"
          )}
        >
          History
        </button>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search handover no, mechanic name or code"
          className="min-h-11 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 text-sm"
        />
      </div>

      {loading && drafts.length === 0 ? (
        <ListSkeleton rows={3} />
      ) : error ? (
        <EmptyState
          icon={<X className="h-5 w-5" />}
          title="Could not load handovers"
          description={error}
          action={
            <button
              type="button"
              onClick={() => void refresh()}
              className="min-h-10 rounded-lg bg-blue-700 px-3 text-sm font-semibold text-white"
            >
              Try again
            </button>
          }
        />
      ) : drafts.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-5 w-5" />}
          title={
            debouncedSearch
              ? "No handovers match your search"
              : tab === "active"
              ? "No active handovers"
              : "No past handovers yet"
          }
          description={
            debouncedSearch
              ? "Try another handover number or mechanic name."
              : tab === "active"
              ? "Use Stock Out / Hand Over to give parts to a mechanic."
              : "Completed and cancelled handovers will appear here."
          }
        />
      ) : (
        <>
          <div className="space-y-2.5">
            {drafts.map((draft) => renderDraftCard(draft))}
          </div>
          <Pagination
            page={pagination.page}
            pageSize={pagination.pageSize}
            total={pagination.total}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </>
      )}
    </div>
  );
}
