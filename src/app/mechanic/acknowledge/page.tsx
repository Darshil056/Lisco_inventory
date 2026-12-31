"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Package,
  RefreshCw,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ListSkeleton } from "@/components/shared/list-skeleton";
import { usePaginatedList } from "@/hooks/use-paginated-list";
import { QUICK_ISSUE_REASONS } from "@/lib/labels";
import { cn } from "@/lib/utils";

interface DraftItem {
  id: string;
  qty: number;
  product: {
    id: string;
    sku: string;
    title: string;
    imageDataUrl: string | null;
    description: string | null;
  };
  boxBatch: {
    id: string;
    barcode: string;
  };
}

interface PendingDraft {
  id: string;
  draftNo: string;
  createdAt: string;
  warehouse: { id: string; code: string; name: string };
  items: DraftItem[];
}

interface DraftsResponse {
  pendingAck: PendingDraft[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export default function MechanicAcknowledgePage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [issueDraftId, setIssueDraftId] = useState<string | null>(null);
  const [issueReason, setIssueReason] = useState<string>("");
  const [issueNote, setIssueNote] = useState("");

  const url = `/api/mechanic/drafts?page=${page}&pageSize=${pageSize}`;
  const { data, loading, error, refresh } =
    usePaginatedList<DraftsResponse>(url);

  const drafts = data?.pendingAck ?? [];
  const pagination = data?.pagination ?? {
    page,
    pageSize,
    total: 0,
    totalPages: 1,
  };

  async function handleAccept(draftOrderId: string) {
    setBusyId(draftOrderId);
    try {
      const res = await fetch("/api/mechanic/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ACKNOWLEDGE_RECEIPT",
          draftOrderId,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not confirm receipt");
      toast.success("Confirmed. These parts are now with you.");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not confirm receipt");
    } finally {
      setBusyId(null);
    }
  }

  async function handleReportIssue(draftOrderId: string) {
    const reason = issueReason.trim();
    const extra = issueNote.trim();
    if (!reason) {
      toast.error("Tap what is wrong");
      return;
    }
    if (reason === "Other" && extra.length < 2) {
      toast.error("Please write what is wrong");
      return;
    }
    const note = extra ? `${reason}: ${extra}` : reason;
    setBusyId(draftOrderId);
    try {
      const res = await fetch("/api/mechanic/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REPORT_ISSUE",
          draftOrderId,
          note,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not report problem");
      toast.success("Problem reported to warehouse");
      setIssueDraftId(null);
      setIssueReason("");
      setIssueNote("");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not report problem");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Received Parts"
        subtitle="Confirm the parts that warehouse gave you."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refresh()}
            disabled={loading}
            className="h-10 shrink-0 gap-1.5"
          >
            <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            Refresh
          </Button>
        }
      />

      {loading && drafts.length === 0 ? (
        <ListSkeleton rows={3} />
      ) : error ? (
        <EmptyState
          icon={<X className="h-5 w-5" />}
          title="Could not load parts"
          description={error}
          action={
            <button
              type="button"
              onClick={() => void refresh()}
              className="min-h-11 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white"
            >
              Try again
            </button>
          }
        />
      ) : drafts.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="h-6 w-6" />}
          title="All caught up"
          description="No parts are waiting for your confirmation right now."
        />
      ) : (
        <>
          {drafts.map((draft) => {
            const isBusy = busyId === draft.id;
            const reporting = issueDraftId === draft.id;
            const totalQty = draft.items.reduce((s, i) => s + i.qty, 0);
            return (
              <Card key={draft.id} className="overflow-hidden border-zinc-200">
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-base font-bold text-zinc-950">
                        {draft.warehouse.name} ({draft.warehouse.code})
                      </p>
                      <p className="text-xs text-zinc-500">
                        {new Date(draft.createdAt).toLocaleString("en-IN")} •{" "}
                        {draft.items.length} item{draft.items.length === 1 ? "" : "s"} •{" "}
                        {totalQty} pcs
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                      Please confirm
                    </span>
                  </div>

                  <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-100 bg-zinc-50/70">
                    {draft.items.map((item) => (
                      <div key={item.id} className="flex items-center gap-3 p-3">
                        {item.product.imageDataUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.product.imageDataUrl}
                            alt={item.product.title}
                            className="h-14 w-14 shrink-0 rounded-md border border-zinc-200 bg-white object-cover"
                          />
                        ) : (
                          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-400">
                            <Package className="h-6 w-6" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-base font-medium text-zinc-900">
                            {item.product.title}
                          </p>
                          <p className="truncate font-mono text-xs text-zinc-500">
                            {item.product.sku} • Box {item.boxBatch.barcode}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-md bg-white px-3 py-1.5 text-base font-bold tabular-nums text-zinc-900 ring-1 ring-zinc-200">
                          {item.qty}
                        </span>
                      </div>
                    ))}
                  </div>

                  {reporting ? (
                    <div className="space-y-3 rounded-lg border border-rose-200 bg-rose-50/60 p-3">
                      <p className="text-sm font-semibold text-rose-900">
                        What is wrong?
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {QUICK_ISSUE_REASONS.map((reason) => (
                          <button
                            key={reason}
                            type="button"
                            onClick={() => setIssueReason(reason)}
                            className={cn(
                              "min-h-10 rounded-full border px-3 text-sm font-medium transition",
                              issueReason === reason
                                ? "border-rose-600 bg-rose-600 text-white"
                                : "border-rose-200 bg-white text-rose-800"
                            )}
                          >
                            {reason}
                          </button>
                        ))}
                      </div>
                      <Input
                        id={`issue-${draft.id}`}
                        placeholder={
                          issueReason === "Other"
                            ? "Write what is wrong"
                            : "Add a note (optional)"
                        }
                        value={issueNote}
                        onChange={(e) => setIssueNote(e.target.value)}
                        className="h-11 bg-white text-base"
                      />
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleReportIssue(draft.id)}
                          className="h-11 flex-1 text-sm"
                        >
                          {isBusy ? "Sending..." : "Send problem"}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => {
                            setIssueDraftId(null);
                            setIssueReason("");
                            setIssueNote("");
                          }}
                          className="h-11"
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <Button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAccept(draft.id)}
                        className="h-12 gap-1.5 bg-blue-700 text-base text-white hover:bg-blue-800"
                      >
                        <CheckCircle2 className="h-5 w-5 shrink-0" />
                        {isBusy ? "Saving..." : "Yes, I got it"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => {
                          setIssueDraftId(draft.id);
                          setIssueReason("");
                          setIssueNote("");
                        }}
                        className="h-12 gap-1.5 border-rose-200 text-base text-rose-700 hover:bg-rose-50"
                      >
                        <AlertTriangle className="h-5 w-5 shrink-0" />
                        Something is wrong
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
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
