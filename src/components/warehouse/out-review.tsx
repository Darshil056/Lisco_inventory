"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowUpFromLine,
  CheckCircle2,
  Package,
  Pencil,
  Users,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { StepIndicator } from "@/components/shared/step-indicator";
import { EmptyState } from "@/components/shared/empty-state";
import {
  OutFlowState,
  clearOutFlow,
  emptyFlow,
  readOutFlow,
  writeOutFlow,
} from "@/lib/out-flow";
import { cn } from "@/lib/utils";

export function OutReview({ mode }: { mode: "invoice" | "mechanic" }) {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  const [flow, setFlow] = useState<OutFlowState>(() => emptyFlow(mode));
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setFlow(readOutFlow(mode));
    setHydrated(true);
  }, [mode]);

  const stepHref =
    mode === "invoice" ? "/warehouse/out/invoice" : "/warehouse/out/mechanic";
  const boxesHref =
    mode === "invoice" ? "/warehouse/out/invoice/boxes" : "/warehouse/out/mechanic/boxes";
  const title =
    mode === "invoice" ? "Review Invoice Stock Out" : "Review Mechanic Handover";

  const ready =
    flow.cart.length > 0 &&
    (mode === "invoice" ? Boolean(flow.invoice) : Boolean(flow.mechanicId));
  const totalUnits = flow.cart.reduce((s, c) => s + c.qty, 0);

  async function handleConfirm() {
    setSubmitting(true);
    try {
      if (mode === "invoice") {
        if (!flow.invoice) throw new Error("Invoice is missing");
        const res = await fetch("/api/warehouse/out", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            invoiceRef: flow.invoice.refNo,
            items: flow.cart.map((c) => ({ boxId: c.boxId, qty: c.qty })),
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Could not complete Stock Out");
        clearOutFlow();
        toast.success(
          `Done. ${json.items.length} item(s) sent out for ${json.invoiceRef}.`
        );
        router.push("/warehouse");
      } else {
        const res = await fetch("/api/warehouse/mechanic/assign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mechanicId: flow.mechanicId,
            notes: flow.notes.trim() || undefined,
            items: flow.cart.map((c) => ({ boxId: c.boxId, qty: c.qty })),
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Could not hand over to mechanic");
        clearOutFlow();
        toast.success(
          `Sent ${json.draft.draftNo} to ${json.draft.mechanic.name}. Waiting for their confirmation.`
        );
        router.push("/warehouse/mechanics");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title={title} subtitle="Check the list before confirming." backHref={boxesHref} />

      <StepIndicator
        steps={[
          mode === "invoice" ? "Choose invoice" : "Choose mechanic",
          "Pick boxes",
          "Review & confirm",
        ]}
        current={2}
      />

      {!hydrated ? null : !ready ? (
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title="Nothing to review"
          description="Pick a bill or mechanic and add boxes first."
          action={
            <Link
              href={stepHref}
              className="inline-flex min-h-11 items-center rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white"
            >
              Go back
            </Link>
          }
        />
      ) : (
        <>
          <div
            className={cn(
              "rounded-xl border p-3",
              mode === "invoice"
                ? "border-blue-200 bg-blue-50/60"
                : "border-amber-200 bg-amber-50/60"
            )}
          >
            {mode === "invoice" && flow.invoice ? (
              <>
                <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                  Going against invoice
                </p>
                <p className="mt-1 font-mono text-base font-bold text-blue-950">
                  {flow.invoice.refNo}
                </p>
                <p className="truncate text-sm text-blue-900">
                  {flow.invoice.partyName}
                </p>
                <p className="text-xs text-blue-700">{flow.invoice.date}</p>
              </>
            ) : (
              <>
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-700">
                  <Users className="h-3.5 w-3.5" />
                  Handing over to mechanic
                </p>
                <p className="mt-1 text-base font-bold text-amber-950">
                  {flow.mechanicName || "Mechanic"}
                </p>
                <p className="font-mono text-xs text-amber-800">
                  {flow.mechanicEmpCode || "MECH"}
                </p>
              </>
            )}
          </div>

          {mode === "mechanic" && (
            <div className="space-y-1">
              <label
                htmlFor="review-mechanic-note"
                className="block text-sm font-semibold text-zinc-700"
              >
                Note for mechanic (optional)
              </label>
              <textarea
                id="review-mechanic-note"
                rows={2}
                value={flow.notes}
                onChange={(e) => {
                  const next = { ...flow, notes: e.target.value };
                  setFlow(next);
                  writeOutFlow(next);
                }}
                placeholder="Site visit, customer name, etc."
                className="w-full rounded-md border border-zinc-300 bg-white p-2.5 text-sm"
              />
            </div>
          )}

          <Card className="gap-2 py-4">
            <CardHeader className="px-4 pb-0">
              <CardTitle className="flex items-center justify-between gap-2 text-base">
                <span>Product list ({flow.cart.length} box{flow.cart.length === 1 ? "" : "es"})</span>
                <Link
                  href={boxesHref}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 text-xs font-semibold text-zinc-700"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Link>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 px-4">
              {flow.cart.map((item) => (
                <div
                  key={item.boxId}
                  className="flex items-center gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5"
                >
                  {item.imageDataUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={item.imageDataUrl}
                      alt={item.title}
                      className="h-12 w-12 shrink-0 rounded border border-zinc-200 bg-white object-contain"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-zinc-200 bg-white text-zinc-400">
                      <Package className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-zinc-900">
                      {item.title}
                    </p>
                    <p className="truncate font-mono text-xs text-zinc-600">
                      {item.sku} • {item.barcode}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-md bg-white px-2.5 py-1.5 font-mono text-base font-bold tabular-nums text-zinc-900 ring-1 ring-zinc-200">
                    ×{item.qty}
                  </span>
                </div>
              ))}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-center">
                  <p className="font-mono text-xl font-bold tabular-nums text-zinc-900">
                    {flow.cart.length}
                  </p>
                  <p className="text-[11px] text-zinc-500">Boxes</p>
                </div>
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-center">
                  <p className="font-mono text-xl font-bold tabular-nums text-zinc-900">
                    {totalUnits}
                  </p>
                  <p className="text-[11px] text-zinc-500">Total units</p>
                </div>
              </div>

              <p className="text-xs text-zinc-500">
                {mode === "invoice"
                  ? "Confirming marks these units SOLD and updates Medusa."
                  : "The mechanic must confirm on their phone before stock is reserved."}
              </p>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirm()}
                className={cn(
                  "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-white disabled:opacity-50",
                  mode === "invoice"
                    ? "bg-blue-700 hover:bg-blue-800"
                    : "bg-amber-500 hover:bg-amber-600"
                )}
              >
                {mode === "invoice" ? (
                  <ArrowUpFromLine className="h-4 w-4" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                {submitting
                  ? "Please wait..."
                  : mode === "invoice"
                  ? "Confirm & Complete Stock Out"
                  : "Confirm & Send to Mechanic"}
              </button>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
