"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CheckCircle2,
  FileText,
  Package,
  Pencil,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  StickerItem,
  StickerPrintSheet,
} from "@/components/admin/sticker-print-sheet";
import { PageHeader } from "@/components/shared/page-header";
import { StepIndicator } from "@/components/shared/step-indicator";
import { EmptyState } from "@/components/shared/empty-state";
import { ListSkeleton } from "@/components/shared/list-skeleton";
import {
  BoxRow,
  ExistingProduct,
  InvoiceOption,
  NewProductDraft,
  buildInPayloadItems,
  validateBoxSheet,
} from "@/components/warehouse/in-stock-grid";
import { clearInFlow, readInFlow } from "@/lib/in-flow";

export default function WarehouseInReviewPage() {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  const [invoice, setInvoice] = useState<InvoiceOption | null>(null);
  const [rows, setRows] = useState<BoxRow[]>([]);
  const [newProducts, setNewProducts] = useState<Record<string, NewProductDraft>>({});
  const [existingBySku, setExistingBySku] = useState<Record<string, ExistingProduct>>({});
  const [existingLoaded, setExistingLoaded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [stickers, setStickers] = useState<StickerItem[]>([]);

  useEffect(() => {
    const flow = readInFlow();
    setInvoice(flow.invoice);
    setRows(flow.rows);
    setNewProducts(flow.newProducts);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!invoice) {
      setExistingLoaded(true);
      return;
    }
    const skus = invoice.items.map((i) => i.sku).join(",");
    if (!skus) {
      setExistingLoaded(true);
      return;
    }
    let cancelled = false;
    fetch(`/api/products/search?skus=${encodeURIComponent(skus)}`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : { products: [] }))
      .then((json: { products?: ExistingProduct[] }) => {
        if (cancelled) return;
        const map: Record<string, ExistingProduct> = {};
        for (const p of json.products ?? []) {
          map[p.sku.trim().toUpperCase()] = p;
        }
        setExistingBySku(map);
      })
      .catch(() => {
        if (!cancelled) setExistingBySku({});
      })
      .finally(() => {
        if (!cancelled) setExistingLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [invoice]);

  const validation = useMemo(
    () => validateBoxSheet(rows, invoice, existingBySku, newProducts),
    [rows, invoice, existingBySku, newProducts]
  );

  const productCount = validation.allocations.filter((a) => a.boxesCount > 0).length;

  async function handleConfirm() {
    if (!invoice) return;
    const items = buildInPayloadItems(rows, invoice, existingBySku, newProducts);
    setSubmitting(true);
    try {
      const res = await fetch("/api/warehouse/in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purchaseInvoiceRef: invoice.refNo,
          items,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not receive stock");

      setStickers(json.stickers || []);
      const partials = (json.stickers || []).filter((s: StickerItem) => s.isPartial).length;
      toast.success(
        `Received ${json.boxes.length} box(es)${partials > 0 ? ` (${partials} partial)` : ""}. Labels are ready to print.`
      );
      clearInFlow();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not receive stock");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Review & Receive"
        subtitle="Check products and boxes before receiving."
        backHref="/warehouse/in/boxes"
      />

      <StepIndicator
        steps={["Choose bill", "Add boxes", "Review & receive"]}
        current={2}
      />

      {stickers.length > 0 ? (
        <>
          <StickerPrintSheet
            stickers={stickers}
            heading="Box QR & Barcode Labels Ready"
          />
          <button
            type="button"
            onClick={() => router.push("/warehouse/in")}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            <CheckCircle2 className="h-4 w-4" />
            Receive another bill
          </button>
        </>
      ) : !hydrated ? null : !invoice ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="Nothing to review"
          description="Choose a purchase bill first."
          action={
            <Link
              href="/warehouse/in"
              className="inline-flex min-h-11 items-center rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white"
            >
              Choose bill
            </Link>
          }
        />
      ) : !existingLoaded ? (
        <ListSkeleton rows={3} />
      ) : !validation.ready ? (
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title="Boxes are not complete yet"
          description={
            validation.errors[0] || "Go back and finish adding boxes."
          }
          action={
            <Link
              href="/warehouse/in/boxes"
              className="inline-flex min-h-11 items-center rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white"
            >
              Go back to boxes
            </Link>
          }
        />
      ) : (
        <Card className="gap-3 py-4">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="flex items-center justify-between gap-2 text-base">
              <span>Stock list</span>
              <Link
                href="/warehouse/in/boxes"
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 text-xs font-semibold text-zinc-700"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit boxes
              </Link>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 px-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
              <p className="font-mono text-sm font-bold text-emerald-900">
                {invoice.refNo}
              </p>
              <p className="truncate text-sm text-emerald-900">
                {invoice.partyName}
              </p>
              <p className="text-xs text-emerald-700">{invoice.date}</p>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2">
                <p className="font-mono text-lg font-bold tabular-nums">
                  {productCount}
                </p>
                <p className="text-[11px] text-zinc-500">Products</p>
              </div>
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2">
                <p className="font-mono text-lg font-bold tabular-nums">
                  {validation.totalBoxes}
                </p>
                <p className="text-[11px] text-zinc-500">Boxes</p>
              </div>
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2">
                <p className="font-mono text-lg font-bold tabular-nums">
                  {validation.totalUnits}
                </p>
                <p className="text-[11px] text-zinc-500">Units</p>
              </div>
            </div>

            <div className="space-y-2">
              {validation.allocations.map((a) => {
                const boxes = rows
                  .filter(
                    (r) =>
                      r.sku.trim().toUpperCase() ===
                        a.invoiceLine.sku.trim().toUpperCase() &&
                      Number(r.boxQty) >= 1
                  )
                  .map((r) => Number(r.boxQty));
                return (
                  <div
                    key={a.invoiceLine.sku}
                    className="rounded-lg border border-zinc-200 bg-white p-2.5 text-xs"
                  >
                    <p className="truncate text-sm font-semibold text-zinc-900">
                      {a.newProduct?.title ||
                        a.existing?.title ||
                        a.invoiceLine.title}
                    </p>
                    <p className="font-mono text-[11px] text-zinc-500">
                      {a.invoiceLine.sku} • Bill Qty {a.invoiceLine.qty}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-zinc-700">
                      {boxes.length} box{boxes.length === 1 ? "" : "es"}:{" "}
                      {boxes.map((q, i) => `Box ${i + 1} = ${q}`).join(", ")}
                    </p>
                  </div>
                );
              })}
            </div>

            <p className="text-xs text-zinc-500">
              Boxes and labels will be created and synced to Medusa.
            </p>

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirm()}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? "Receiving & syncing..." : "Confirm & Receive Stock"}
            </button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
