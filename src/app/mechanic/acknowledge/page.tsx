"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Package,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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

export default function MechanicAcknowledgePage() {
  const [drafts, setDrafts] = useState<PendingDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [issueDraftId, setIssueDraftId] = useState<string | null>(null);
  const [issueNote, setIssueNote] = useState("");

  const loadDrafts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/mechanic/drafts", { cache: "no-store" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Failed to load handoffs");
      }
      const data = await res.json();
      setDrafts(data.pendingAck || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load handoffs");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDrafts();
  }, [loadDrafts]);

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
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not confirm receipt");
      toast.success("Receipt confirmed — parts reserved under your account");
      await loadDrafts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Confirmation failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleReportIssue(draftOrderId: string) {
    const trimmed = issueNote.trim();
    if (trimmed.length < 2) {
      toast.error("Please enter a short note describing the issue");
      return;
    }
    setBusyId(draftOrderId);
    try {
      const res = await fetch("/api/mechanic/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REPORT_ISSUE",
          draftOrderId,
          note: trimmed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not report issue");
      toast.success("Issue reported to warehouse operator");
      setIssueDraftId(null);
      setIssueNote("");
      await loadDrafts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to report issue");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-zinc-950">Acknowledge</h1>
          <p className="text-xs text-zinc-500">
            Confirm parts handed to you by the warehouse.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadDrafts()}
          disabled={loading}
          className="h-9 shrink-0 gap-1.5"
        >
          <RefreshCw className={loading ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
          Refresh
        </Button>
      </div>

      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-zinc-500">
            Loading assigned parts...
          </CardContent>
        </Card>
      ) : drafts.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <ClipboardCheck className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium text-zinc-900">All caught up</p>
            <p className="text-xs text-zinc-500">
              No pending part handoffs waiting for your confirmation.
            </p>
          </CardContent>
        </Card>
      ) : (
        drafts.map((draft) => {
          const isBusy = busyId === draft.id;
          const reporting = issueDraftId === draft.id;

          return (
            <Card key={draft.id} className="overflow-hidden border-zinc-200">
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-blue-700">
                      {draft.draftNo}
                    </p>
                    <p className="truncate text-xs text-zinc-500">
                      {draft.warehouse.name} ({draft.warehouse.code})
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                    Pending Ack
                  </span>
                </div>

                <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-100 bg-zinc-50/70">
                  {draft.items.map((item) => (
                    <div key={item.id} className="flex items-center gap-3 p-2.5">
                      {item.product.imageDataUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.product.imageDataUrl}
                          alt={item.product.title}
                          className="h-11 w-11 shrink-0 rounded-md border border-zinc-200 bg-white object-cover"
                        />
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-400">
                          <Package className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-zinc-900">
                          {item.product.title}
                        </p>
                        <p className="truncate font-mono text-[11px] text-zinc-500">
                          {item.product.sku} • Box {item.boxBatch.barcode}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-md bg-white px-2 py-1 text-xs font-semibold tabular-nums text-zinc-900 ring-1 ring-zinc-200">
                        Qty {item.qty}
                      </span>
                    </div>
                  ))}
                </div>

                {reporting ? (
                  <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50/60 p-3">
                    <label
                      htmlFor={`issue-${draft.id}`}
                      className="block text-xs font-medium text-rose-900"
                    >
                      What is wrong with this handoff?
                    </label>
                    <Input
                      id={`issue-${draft.id}`}
                      placeholder="e.g. Wrong quantity or damaged item"
                      value={issueNote}
                      onChange={(e) => setIssueNote(e.target.value)}
                      className="h-9 bg-white text-sm"
                    />
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleReportIssue(draft.id)}
                        className="flex-1"
                      >
                        {isBusy ? "Sending..." : "Submit Issue"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => {
                          setIssueDraftId(null);
                          setIssueNote("");
                        }}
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
                      className="h-10 gap-1.5 bg-blue-700 text-white hover:bg-blue-800"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      {isBusy ? "Saving..." : "Yes, Received"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => {
                        setIssueDraftId(draft.id);
                        setIssueNote("");
                      }}
                      className="h-10 gap-1.5 border-rose-200 text-rose-700 hover:bg-rose-50"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      Report Issue
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
