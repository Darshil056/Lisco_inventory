"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  FileText,
  PackagePlus,
  Trash2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { StepIndicator } from "@/components/shared/step-indicator";
import { EmptyState } from "@/components/shared/empty-state";
import {
  BoxRow,
  ColumnLabels,
  DEFAULT_COLUMN_LABELS,
  ExistingProduct,
  InStockGrid,
  NewProductDraft,
  createEmptyBoxRow,
  validateBoxSheet,
} from "@/components/warehouse/in-stock-grid";
import { clearInFlow, readInFlow, writeInFlow } from "@/lib/in-flow";

const COLUMNS_KEY = "lisco_in_column_labels_v2";

export default function WarehouseInBoxesPage() {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  const [invoice, setInvoice] = useState<ReturnType<typeof readInFlow>["invoice"]>(null);
  const [rows, setRows] = useState<BoxRow[]>([]);
  const [newProducts, setNewProducts] = useState<Record<string, NewProductDraft>>({});
  const [existingBySku, setExistingBySku] = useState<Record<string, ExistingProduct>>({});
  const [columns, setColumns] = useState<ColumnLabels>(DEFAULT_COLUMN_LABELS);

  useEffect(() => {
    const flow = readInFlow();
    setInvoice(flow.invoice);
    setRows(flow.rows.length > 0 ? flow.rows : [createEmptyBoxRow()]);
    setNewProducts(flow.newProducts);
    try {
      const savedCols = localStorage.getItem(COLUMNS_KEY);
      if (savedCols) {
        const parsed = JSON.parse(savedCols) as Partial<ColumnLabels>;
        setColumns({ ...DEFAULT_COLUMN_LABELS, ...parsed });
      }
    } catch {
      // ignore
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated || !invoice) return;
    writeInFlow({ invoice, rows, newProducts });
  }, [invoice, rows, newProducts, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(COLUMNS_KEY, JSON.stringify(columns));
    } catch {
      // ignore
    }
  }, [columns, hydrated]);

  useEffect(() => {
    if (!invoice) return;
    const skus = invoice.items.map((i) => i.sku).join(",");
    if (!skus) return;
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

  function saveNewProduct(draft: NewProductDraft) {
    setNewProducts((prev) => ({
      ...prev,
      [draft.sku.trim().toUpperCase()]: draft,
    }));
  }

  function changeBill() {
    clearInFlow();
    router.push("/warehouse/in");
  }

  if (!hydrated) return null;

  if (!invoice) {
    return (
      <div className="space-y-4">
        <PageHeader title="Add Boxes" backHref="/warehouse/in" />
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="Choose a purchase bill first"
          description="Select a bill, then add one row for each box."
          action={
            <Link
              href="/warehouse/in"
              className="inline-flex min-h-11 items-center rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white"
            >
              Choose bill
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Add Boxes"
        subtitle="One row = one box. Put how many pieces are inside each box."
        backHref="/warehouse/in"
      />

      <StepIndicator
        steps={["Choose bill", "Add boxes", "Review & receive"]}
        current={1}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5">
        <div className="min-w-0">
          <p className="font-mono text-sm font-bold text-emerald-900">
            {invoice.refNo}
          </p>
          <p className="truncate text-xs text-emerald-800">
            {invoice.partyName} • {invoice.date} • {invoice.items.length} product
            {invoice.items.length === 1 ? "" : "s"} •{" "}
            {invoice.items.reduce((s, i) => s + i.qty, 0)} units
          </p>
        </div>
        <button
          type="button"
          onClick={changeBill}
          className="min-h-9 shrink-0 rounded-lg border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
        >
          Change bill
        </button>
      </div>

      <Card className="gap-3 py-4">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <PackagePlus className="h-4 w-4 text-emerald-700" />
            Box Sheet
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 px-4">
          <InStockGrid
            rows={rows}
            onChange={setRows}
            invoice={invoice}
            existingBySku={existingBySku}
            newProducts={newProducts}
            onNewProductChange={saveNewProduct}
            columns={columns}
            onColumnsChange={setColumns}
          />

          <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-2.5 text-center">
            <div>
              <p className="font-mono text-lg font-bold tabular-nums text-zinc-900">
                {productCount}
              </p>
              <p className="text-[11px] text-zinc-500">Products</p>
            </div>
            <div>
              <p className="font-mono text-lg font-bold tabular-nums text-zinc-900">
                {validation.totalBoxes}
              </p>
              <p className="text-[11px] text-zinc-500">Boxes</p>
            </div>
            <div>
              <p className="font-mono text-lg font-bold tabular-nums text-zinc-900">
                {validation.totalUnits}
              </p>
              <p className="text-[11px] text-zinc-500">Units</p>
            </div>
          </div>

          {validation.errors.length > 0 && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <p className="font-semibold">
                Fix {validation.errors.length} point
                {validation.errors.length === 1 ? "" : "s"}:
              </p>
              <ul className="mt-1 list-disc pl-4">
                {validation.errors.slice(0, 3).map((msg, i) => (
                  <li key={i}>{msg}</li>
                ))}
              </ul>
            </div>
          )}

          <button
            type="button"
            disabled={!validation.ready}
            onClick={() => router.push("/warehouse/in/review")}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            Done — Review &amp; Receive
          </button>

          {rows.some((r) => r.sku) && (
            <button
              type="button"
              onClick={() => setRows([createEmptyBoxRow()])}
              className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear all rows
            </button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
