"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ChevronRight,
  ImagePlus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export type ProductCategory = "PRINTER" | "INK" | "SPARE_PART";

export interface SpecRow {
  item: string;
  specification: string;
}

export interface InvoiceLine {
  sku: string;
  title: string;
  qty: number;
  unitPrice: number;
}

export interface InvoiceOption {
  refNo: string;
  partyName: string;
  date: string;
  warehouseCode?: string;
  items: InvoiceLine[];
}

export interface ExistingProduct {
  id: string;
  sku: string;
  title: string;
  productType: ProductCategory;
  description: string | null;
  specifications: unknown;
  imageDataUrl: string | null;
  hsn?: string;
  gstRate?: number;
  uom?: string;
  unitPrice?: number;
}

export interface NewProductDraft {
  sku: string;
  title: string;
  productType: ProductCategory;
  description: string;
  hsn: string;
  gstRate: string;
  uom: string;
  unitPrice: string;
  specifications: SpecRow[];
  imageDataUrl: string | null;
}

export interface BoxRow {
  id: string;
  sku: string;
  productText: string;
  boxQty: string;
}

export interface ColumnLabels {
  boxNo: string;
  product: string;
  qty: string;
}

export const DEFAULT_COLUMN_LABELS: ColumnLabels = {
  boxNo: "Box No.",
  product: "Product",
  qty: "Qty in this Box",
};

export interface ProductAllocation {
  invoiceLine: InvoiceLine;
  existing: ExistingProduct | null;
  newProduct: NewProductDraft | null;
  allocated: number;
  remaining: number;
  boxesCount: number;
  complete: boolean;
  over: boolean;
}

export interface BoxRowValidation {
  rowId: string;
  invoiceLine: InvoiceLine | null;
  qty: number;
  errors: string[];
}

export interface BoxSheetValidation {
  rows: BoxRowValidation[];
  allocations: ProductAllocation[];
  errors: string[];
  ready: boolean;
  totalBoxes: number;
  totalUnits: number;
}

export function createEmptyBoxRow(): BoxRow {
  return {
    id: `box-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    sku: "",
    productText: "",
    boxQty: "",
  };
}

export function isBoxRowEmpty(row: BoxRow): boolean {
  return !row.sku.trim() && !row.productText.trim() && !row.boxQty.trim();
}

export function defaultCategoryForSku(sku: string): ProductCategory {
  const s = sku.toUpperCase();
  if (s.startsWith("INK")) return "INK";
  if (s.startsWith("PRT-LP")) return "PRINTER";
  return "SPARE_PART";
}

export function parseSpecs(raw: unknown): SpecRow[] {
  if (!Array.isArray(raw)) return [{ item: "", specification: "" }];
  const rows = raw
    .map((r) => {
      const obj = r as { item?: unknown; specification?: unknown };
      return {
        item: String(obj?.item ?? ""),
        specification: String(obj?.specification ?? ""),
      };
    })
    .filter((r) => r.item || r.specification);
  return rows.length > 0 ? rows : [{ item: "", specification: "" }];
}

export function createNewProductDraft(
  line: InvoiceLine,
  existing?: ExistingProduct | null
): NewProductDraft {
  return {
    sku: line.sku.trim().toUpperCase(),
    title: existing?.title || line.title,
    productType: existing?.productType || defaultCategoryForSku(line.sku),
    description: existing?.description || "",
    hsn: existing?.hsn || "84439959",
    gstRate: String(existing?.gstRate ?? 18),
    uom: existing?.uom || "NOS",
    unitPrice: String(existing?.unitPrice ?? line.unitPrice ?? 0),
    specifications:
      existing && parseSpecs(existing.specifications).length > 0
        ? parseSpecs(existing.specifications)
        : [{ item: "", specification: "" }],
    imageDataUrl:
      existing?.imageDataUrl && existing.imageDataUrl.startsWith("data:")
        ? existing.imageDataUrl
        : null,
  };
}

export function validateBoxSheet(
  rows: BoxRow[],
  invoice: InvoiceOption | null,
  existingBySku: Record<string, ExistingProduct>,
  newProducts: Record<string, NewProductDraft>
): BoxSheetValidation {
  const lineBySku = new Map<string, InvoiceLine>();
  for (const item of invoice?.items ?? []) {
    lineBySku.set(item.sku.trim().toUpperCase(), item);
  }

  const nonEmptyRows = rows.filter((r) => !isBoxRowEmpty(r));
  const allocatedBySku = new Map<string, { qty: number; boxes: number }>();

  const rowValidations: BoxRowValidation[] = nonEmptyRows.map((row) => {
    const errors: string[] = [];
    const skuKey = row.sku.trim().toUpperCase();
    const line = skuKey ? lineBySku.get(skuKey) ?? null : null;
    const qty = Number(row.boxQty);

    if (!skuKey) {
      errors.push("Choose a product");
    } else if (!line) {
      errors.push("This product is not in the selected bill");
    } else {
      const existing = existingBySku[skuKey];
      const draft = newProducts[skuKey];
      if (!existing && !draft) {
        errors.push("Add product details first");
      } else if (!existing && draft && !draft.title.trim()) {
        errors.push("Enter product name in details");
      }
    }

    if (!Number.isFinite(qty) || qty < 1 || !Number.isInteger(qty)) {
      errors.push("Enter quantity in this box");
    }

    if (line && Number.isFinite(qty) && qty >= 1) {
      const cur = allocatedBySku.get(skuKey) ?? { qty: 0, boxes: 0 };
      cur.qty += qty;
      cur.boxes += 1;
      allocatedBySku.set(skuKey, cur);
    }

    return { rowId: row.id, invoiceLine: line, qty: Number.isFinite(qty) ? qty : 0, errors };
  });

  const allocations: ProductAllocation[] = (invoice?.items ?? []).map((line) => {
    const skuKey = line.sku.trim().toUpperCase();
    const alloc = allocatedBySku.get(skuKey) ?? { qty: 0, boxes: 0 };
    return {
      invoiceLine: line,
      existing: existingBySku[skuKey] ?? null,
      newProduct: newProducts[skuKey] ?? null,
      allocated: alloc.qty,
      remaining: Math.max(0, line.qty - alloc.qty),
      boxesCount: alloc.boxes,
      complete: alloc.qty === line.qty,
      over: alloc.qty > line.qty,
    };
  });

  const errors: string[] = [];
  for (const row of rowValidations) {
    if (row.errors.length > 0) errors.push(row.errors[0]);
  }
  for (const alloc of allocations) {
    if (alloc.over) {
      errors.push(
        `${alloc.invoiceLine.sku}: ${alloc.allocated} exceeds bill qty ${alloc.invoiceLine.qty}`
      );
    } else if (alloc.allocated > 0 && !alloc.complete) {
      errors.push(
        `${alloc.invoiceLine.sku}: ${alloc.remaining} qty still to put in boxes`
      );
    }
  }

  const nonEmptyValidRows = nonEmptyRows.filter(
    (r) => !rowValidations.find((v) => v.rowId === r.id)?.errors.length
  );
  const ready =
    Boolean(invoice) &&
    nonEmptyRows.length > 0 &&
    rowValidations.every((r) => r.errors.length === 0) &&
    allocations.length > 0 &&
    allocations.every((a) => a.complete);

  return {
    rows: rowValidations,
    allocations,
    errors,
    ready,
    totalBoxes: nonEmptyValidRows.length,
    totalUnits: nonEmptyValidRows.reduce((s, r) => s + Number(r.boxQty || 0), 0),
  };
}

export function buildInPayloadItems(
  rows: BoxRow[],
  invoice: InvoiceOption,
  existingBySku: Record<string, ExistingProduct>,
  newProducts: Record<string, NewProductDraft>
) {
  const grouped = new Map<string, number[]>();
  for (const row of rows) {
    if (isBoxRowEmpty(row)) continue;
    const skuKey = row.sku.trim().toUpperCase();
    const qty = Number(row.boxQty);
    if (!skuKey || !Number.isInteger(qty) || qty < 1) continue;
    const list = grouped.get(skuKey) ?? [];
    list.push(qty);
    grouped.set(skuKey, list);
  }

  return invoice.items
    .map((line) => {
      const skuKey = line.sku.trim().toUpperCase();
      const boxes = grouped.get(skuKey) ?? [];
      if (boxes.length === 0) return null;
      const draft = newProducts[skuKey];
      const existing = existingBySku[skuKey];
      const specs = draft?.specifications.filter(
        (s) => s.item.trim() && s.specification.trim()
      );
      return {
        sku: line.sku,
        totalQty: boxes.reduce((s, b) => s + b, 0),
        boxes: boxes.map((qty) => ({ qty })),
        ...(!existing && draft
          ? {
              customTitle: draft.title.trim() || line.title,
              productType: draft.productType,
              ...(draft.description.trim()
                ? { description: draft.description.trim() }
                : {}),
              ...(draft.hsn.trim() ? { hsn: draft.hsn.trim() } : {}),
              ...(draft.gstRate.trim() && Number.isFinite(Number(draft.gstRate))
                ? { gstRate: Number(draft.gstRate) }
                : {}),
              ...(draft.uom.trim() ? { uom: draft.uom.trim() } : {}),
              ...(draft.unitPrice.trim() &&
              Number.isFinite(Number(draft.unitPrice))
                ? { unitPrice: Number(draft.unitPrice) }
                : {}),
              ...(draft.productType === "PRINTER" && specs && specs.length > 0
                ? { specifications: specs }
                : {}),
              ...(draft.imageDataUrl?.startsWith("data:")
                ? { imageDataUrl: draft.imageDataUrl }
                : {}),
            }
          : {}),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}

const PICKER_PAGE_SIZE = 25;

export function InStockGrid({
  rows,
  onChange,
  invoice,
  existingBySku,
  newProducts,
  onNewProductChange,
  columns,
  onColumnsChange,
  disabled = false,
}: {
  rows: BoxRow[];
  onChange: (rows: BoxRow[]) => void;
  invoice: InvoiceOption | null;
  existingBySku: Record<string, ExistingProduct>;
  newProducts: Record<string, NewProductDraft>;
  onNewProductChange: (draft: NewProductDraft) => void;
  columns: ColumnLabels;
  onColumnsChange: (labels: ColumnLabels) => void;
  disabled?: boolean;
}) {
  const [picker, setPicker] = useState<{ rowId: string; search: string } | null>(null);
  const [catalog, setCatalog] = useState<ExistingProduct[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [newForm, setNewForm] = useState<{
    rowId: string;
    draft: NewProductDraft;
  } | null>(null);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [columnDraft, setColumnDraft] = useState<ColumnLabels>(columns);

  const validation = useMemo(
    () => validateBoxSheet(rows, invoice, existingBySku, newProducts),
    [rows, invoice, existingBySku, newProducts]
  );
  const rowErrorMap = useMemo(
    () => new Map(validation.rows.map((v) => [v.rowId, v])),
    [validation.rows]
  );
  const allocationBySku = useMemo(
    () =>
      new Map(
        validation.allocations.map((a) => [
          a.invoiceLine.sku.trim().toUpperCase(),
          a,
        ])
      ),
    [validation.allocations]
  );

  useEffect(() => {
    setColumnDraft(columns);
  }, [columns]);

  // Load existing warehouse products for the picker (searchable)
  useEffect(() => {
    if (!picker) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCatalogLoading(true);
      try {
        const res = await fetch(
          `/api/products/search?q=${encodeURIComponent(
            picker.search.trim()
          )}&limit=${PICKER_PAGE_SIZE}`,
          { cache: "no-store" }
        );
        const json = await res.json();
        if (!cancelled) setCatalog(res.ok ? json.products || [] : []);
      } catch {
        if (!cancelled) setCatalog([]);
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [picker]);

  function updateRow(id: string, patch: Partial<BoxRow>) {
    let next = rows.map((r) => (r.id === id ? { ...r, ...patch } : r));
    const last = next[next.length - 1];
    if (last && !isBoxRowEmpty(last)) {
      next = [...next, createEmptyBoxRow()];
    }
    onChange(next);
  }

  function focusQty(rowId: string) {
    window.setTimeout(() => {
      const el = document.getElementById(`box-qty-${rowId}`) as HTMLInputElement | null;
      el?.focus();
      el?.select();
    }, 60);
  }

  function assignProduct(rowId: string, sku: string, productText: string) {
    updateRow(rowId, { sku, productText });
    setPicker(null);
    focusQty(rowId);
  }

  function pickInvoiceLine(rowId: string, line: InvoiceLine) {
    const skuKey = line.sku.trim().toUpperCase();
    const existing = existingBySku[skuKey];
    if (existing) {
      assignProduct(rowId, existing.sku, existing.title);
      return;
    }
    const draft = newProducts[skuKey];
    if (draft) {
      assignProduct(rowId, draft.sku, draft.title);
      return;
    }
    setPicker(null);
    openNewProductForm(rowId, line);
  }

  function openNewProductForm(rowId: string, line?: InvoiceLine) {
    if (!invoice || invoice.items.length === 0) return;
    const candidates = invoice.items.filter(
      (it) => !existingBySku[it.sku.trim().toUpperCase()]
    );
    const preferred = line && candidates.find(
      (it) => it.sku.trim().toUpperCase() === line.sku.trim().toUpperCase()
    );
    const targetLine = preferred ?? candidates[0];
    if (!targetLine) {
      toast.info("All products in this bill already exist. Choose from the list.");
      return;
    }
    setNewForm({
      rowId,
      draft: createNewProductDraft(
        targetLine,
        existingBySku[targetLine.sku.trim().toUpperCase()]
      ),
    });
  }

  function saveNewProduct() {
    if (!newForm) return;
    const draft = newForm.draft;
    if (!draft.sku.trim()) {
      toast.error("Choose the bill item for this product");
      return;
    }
    if (!draft.title.trim()) {
      toast.error("Enter product name");
      return;
    }
    const normalized: NewProductDraft = {
      ...draft,
      sku: draft.sku.trim().toUpperCase(),
      title: draft.title.trim(),
    };
    onNewProductChange(normalized);
    assignProduct(newForm.rowId, normalized.sku, normalized.title);
    setNewForm(null);
  }

  function handlePhotoPick(file?: File) {
    if (!file || !newForm) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      setNewForm((prev) =>
        prev
          ? { ...prev, draft: { ...prev.draft, imageDataUrl: reader.result as string } }
          : prev
      );
    };
    reader.readAsDataURL(file);
  }

  function applyColumns() {
    onColumnsChange({
      boxNo: columnDraft.boxNo.trim() || DEFAULT_COLUMN_LABELS.boxNo,
      product: columnDraft.product.trim() || DEFAULT_COLUMN_LABELS.product,
      qty: columnDraft.qty.trim() || DEFAULT_COLUMN_LABELS.qty,
    });
    setColumnsOpen(false);
  }

  const invoiceLines = invoice?.items ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="max-w-[230px] text-xs text-zinc-600">
          One row = one box. Bill quantity is fixed. Put each box qty below.
        </p>
        <button
          type="button"
          onClick={() => setColumnsOpen(true)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
        >
          <Pencil className="h-4 w-4" />
          Rename columns
        </button>
      </div>

      {/* Fixed bill quantity summary */}
      {invoice && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Bill products — quantity is fixed
          </p>
          <div className="space-y-1.5">
            {validation.allocations.map((a) => (
              <div
                key={a.invoiceLine.sku}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs",
                  a.complete
                    ? "border-emerald-200 bg-emerald-50"
                    : a.over
                    ? "border-rose-200 bg-rose-50"
                    : a.allocated > 0
                    ? "border-amber-200 bg-amber-50"
                    : "border-zinc-200 bg-zinc-50"
                )}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-zinc-900">
                    {a.newProduct?.title || a.existing?.title || a.invoiceLine.title}
                  </p>
                  <p className="truncate font-mono text-[11px] text-zinc-500">
                    {a.invoiceLine.sku}
                  </p>
                </div>
                <div className="shrink-0 text-right font-mono">
                  <p className="text-sm font-bold tabular-nums text-zinc-900">
                    Bill Qty {a.invoiceLine.qty}
                  </p>
                  <p
                    className={cn(
                      "text-[11px] font-semibold",
                      a.complete
                        ? "text-emerald-700"
                        : a.over
                        ? "text-rose-700"
                        : "text-amber-700"
                    )}
                  >
                    {a.complete
                      ? `Done in ${a.boxesCount} box${a.boxesCount === 1 ? "" : "es"}`
                      : a.over
                      ? `Over by ${a.allocated - a.invoiceLine.qty}`
                      : `Filled ${a.allocated} / ${a.invoiceLine.qty}`}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Box rows table */}
      <div className="overflow-x-auto rounded-xl border border-zinc-300 bg-white">
        <table className="w-full min-w-[560px] border-collapse text-sm">
          <thead className="bg-zinc-100 text-left text-xs font-semibold uppercase tracking-wide text-zinc-600">
            <tr>
              <th className="w-20 border-b border-zinc-200 px-2 py-3 text-center">
                {columns.boxNo}
              </th>
              <th className="min-w-[210px] border-b border-zinc-200 px-2 py-3">
                {columns.product}
              </th>
              <th className="w-36 border-b border-zinc-200 px-2 py-3">
                {columns.qty}
              </th>
              <th className="w-12 border-b border-zinc-200 px-2 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => {
              const empty = isBoxRowEmpty(row);
              const rowError = rowErrorMap.get(row.id);
              const skuKey = row.sku.trim().toUpperCase();
              const alloc = allocationBySku.get(skuKey);
              const isExisting = Boolean(existingBySku[skuKey]);
              const isNew = Boolean(newProducts[skuKey]);
              const qtyNum = Number(row.boxQty);
              const leftAfterThis =
                alloc && Number.isFinite(qtyNum) && qtyNum > 0
                  ? Math.max(0, alloc.invoiceLine.qty - alloc.allocated)
                  : null;
              const firstError = rowError?.errors[0];
              return (
                <tr
                  key={row.id}
                  data-row-id={row.id}
                  className="border-b border-zinc-200"
                >
                  <td className="px-2 py-2 text-center font-mono text-xs font-semibold text-zinc-500">
                    {idx + 1}
                  </td>
                  <td className="px-2 py-2 align-top">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => setPicker({ rowId: row.id, search: "" })}
                      className={cn(
                        "flex min-h-11 w-full items-center justify-between gap-2 rounded-md border px-2.5 text-left text-sm transition disabled:opacity-60",
                        row.sku
                          ? "border-zinc-300 bg-white hover:border-blue-400"
                          : "border-dashed border-zinc-400 bg-zinc-50 text-zinc-500"
                      )}
                    >
                      {row.sku ? (
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-zinc-900">
                            {row.productText}
                          </span>
                          <span className="block truncate font-mono text-[11px] text-blue-700">
                            {row.sku}
                            {isExisting
                              ? " • Existing"
                              : isNew
                              ? " • New product"
                              : ""}
                          </span>
                        </span>
                      ) : (
                        <span>Choose product</span>
                      )}
                      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
                    </button>
                    {firstError && !empty && (
                      <p className="mt-1 text-[11px] font-medium text-rose-700">
                        {firstError}
                      </p>
                    )}
                  </td>
                  <td className="px-2 py-2 align-top">
                    <input
                      id={`box-qty-${row.id}`}
                      inputMode="numeric"
                      value={row.boxQty}
                      disabled={disabled || !row.sku}
                      onChange={(e) =>
                        updateRow(row.id, {
                          boxQty: e.target.value.replace(/[^\d]/g, ""),
                        })
                      }
                      placeholder="0"
                      className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-2 text-right font-mono text-base tabular-nums outline-none focus:border-blue-600 disabled:bg-zinc-100 disabled:opacity-60"
                    />
                    {alloc && (
                      <p
                        className={cn(
                          "mt-1 text-[11px] font-medium",
                          leftAfterThis === 0
                            ? "text-emerald-700"
                            : "text-zinc-500"
                        )}
                      >
                        {leftAfterThis === 0
                          ? "Bill qty complete"
                          : leftAfterThis !== null
                          ? `${leftAfterThis} left to put`
                          : `Bill qty ${alloc.invoiceLine.qty}`}
                      </p>
                    )}
                  </td>
                  <td className="px-2 py-2 align-top">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        const next = rows.filter((r) => r.id !== row.id);
                        onChange(
                          next.length > 0 ? next : [createEmptyBoxRow()]
                        );
                      }}
                      aria-label="Remove box row"
                      className="flex h-11 w-9 items-center justify-center rounded-md border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange([...rows, createEmptyBoxRow()])}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-300 bg-white text-sm font-semibold text-zinc-700 hover:border-blue-300 hover:bg-blue-50/40 disabled:opacity-50"
      >
        <Plus className="h-4 w-4" />
        Add one more box
      </button>

      {/* Product picker modal */}
      {picker && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Choose product"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0"
          onClick={() => setPicker(null)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
              <div>
                <h2 className="text-base font-bold text-zinc-950">
                  Choose product for box
                </h2>
                <p className="text-xs text-zinc-500">
                  Pick from this bill, existing stock, or add a new product.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPicker(null)}
                aria-label="Close"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 text-zinc-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-3">
              {/* Bill products */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                  In this bill (fixed quantity)
                </p>
                {invoiceLines.map((line) => {
                  const skuKey = line.sku.trim().toUpperCase();
                  const existing = existingBySku[skuKey];
                  const draft = newProducts[skuKey];
                  const alloc = allocationBySku.get(skuKey);
                  return (
                    <button
                      key={line.sku}
                      type="button"
                      onClick={() => pickInvoiceLine(picker.rowId, line)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white p-2.5 text-left hover:border-blue-300 hover:bg-blue-50/40"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-zinc-900">
                          {draft?.title || existing?.title || line.title}
                        </span>
                        <span className="block truncate font-mono text-[11px] text-zinc-500">
                          {line.sku} • Bill Qty {line.qty}
                          {alloc
                            ? ` • filled ${alloc.allocated}/${line.qty}`
                            : ""}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          existing
                            ? "bg-emerald-50 text-emerald-800"
                            : draft
                            ? "bg-blue-50 text-blue-800"
                            : "bg-amber-50 text-amber-800"
                        )}
                      >
                        {existing ? "Existing" : draft ? "New" : "Add details"}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  const rowId = picker.rowId;
                  setPicker(null);
                  openNewProductForm(rowId);
                }}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 text-sm font-semibold text-blue-800 hover:bg-blue-100"
              >
                <Plus className="h-4 w-4" />
                Add a new product
              </button>

              {/* Existing warehouse products */}
              <div className="space-y-2 border-t border-zinc-100 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                  All existing products in warehouse
                </p>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                  <input
                    value={picker.search}
                    onChange={(e) =>
                      setPicker((prev) =>
                        prev ? { ...prev, search: e.target.value } : prev
                      )
                    }
                    placeholder="Search product name or code"
                    className="min-h-11 w-full rounded-lg border border-zinc-300 bg-zinc-50 pl-9 pr-3 text-sm"
                  />
                </div>
                {catalogLoading && catalog.length === 0 ? (
                  <p className="py-4 text-center text-xs text-zinc-500">
                    Loading products...
                  </p>
                ) : catalog.length === 0 ? (
                  <p className="py-4 text-center text-xs text-zinc-500">
                    No existing product found. Use &quot;Add a new product&quot;.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {catalog.map((p) => {
                      const inBill = invoiceLines.some(
                        (l) =>
                          l.sku.trim().toUpperCase() ===
                          p.sku.trim().toUpperCase()
                      );
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            if (!inBill) {
                              toast.error(
                                `${p.sku} is not in this purchase bill.`
                              );
                              return;
                            }
                            assignProduct(picker.rowId, p.sku, p.title);
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-lg border p-2.5 text-left",
                            inBill
                              ? "border-zinc-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/40"
                              : "border-zinc-100 bg-zinc-50 opacity-70"
                          )}
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-zinc-900">
                              {p.title}
                            </span>
                            <span className="block truncate font-mono text-[11px] text-zinc-500">
                              {p.sku}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold",
                              inBill
                                ? "bg-emerald-50 text-emerald-800"
                                : "bg-zinc-200 text-zinc-600"
                            )}
                          >
                            {inBill ? "In bill" : "Not in bill"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add new product form */}
      {newForm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add new product"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0"
          onClick={() => setNewForm(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
              <div>
                <h2 className="text-base font-bold text-zinc-950">
                  Add new product
                </h2>
                <p className="text-xs text-zinc-500">
                  These details also go to Medusa inventory.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewForm(null)}
                aria-label="Close"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 text-zinc-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-zinc-700">
                  Bill item (fixed quantity)
                </label>
                <select
                  value={newForm.draft.sku}
                  onChange={(e) => {
                    const line = invoice?.items.find(
                      (it) =>
                        it.sku.trim().toUpperCase() ===
                        e.target.value.trim().toUpperCase()
                    );
                    if (!line) return;
                    setNewForm((prev) =>
                      prev
                        ? {
                            ...prev,
                            draft: createNewProductDraft(
                              line,
                              existingBySku[
                                line.sku.trim().toUpperCase()
                              ]
                            ),
                          }
                        : prev
                    );
                  }}
                  className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-2.5 text-sm"
                >
                  {invoiceLines
                    .filter((line) => !existingBySku[line.sku.trim().toUpperCase()])
                    .map((line) => (
                      <option key={line.sku} value={line.sku.trim().toUpperCase()}>
                        {line.sku} — {line.title} (Qty {line.qty})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    SKU (from bill)
                  </label>
                  <input
                    value={newForm.draft.sku}
                    readOnly
                    className="min-h-11 w-full rounded-md border border-zinc-200 bg-zinc-100 px-2.5 font-mono text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    Product type
                  </label>
                  <select
                    value={newForm.draft.productType}
                    onChange={(e) =>
                      setNewForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              draft: {
                                ...prev.draft,
                                productType: e.target
                                  .value as ProductCategory,
                              },
                            }
                          : prev
                      )
                    }
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-2.5 text-sm"
                  >
                    <option value="PRINTER">Printer</option>
                    <option value="INK">Ink</option>
                    <option value="SPARE_PART">Spare Part</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-zinc-700">
                  Product name
                </label>
                <input
                  value={newForm.draft.title}
                  onChange={(e) =>
                    setNewForm((prev) =>
                      prev
                        ? { ...prev, draft: { ...prev.draft, title: e.target.value } }
                        : prev
                    )
                  }
                  className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    HSN code
                  </label>
                  <input
                    value={newForm.draft.hsn}
                    onChange={(e) =>
                      setNewForm((prev) =>
                        prev
                          ? { ...prev, draft: { ...prev.draft, hsn: e.target.value } }
                          : prev
                      )
                    }
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-2.5 font-mono text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    GST %
                  </label>
                  <input
                    inputMode="decimal"
                    value={newForm.draft.gstRate}
                    onChange={(e) =>
                      setNewForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              draft: { ...prev.draft, gstRate: e.target.value },
                            }
                          : prev
                      )
                    }
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-2.5 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    Unit (UOM)
                  </label>
                  <input
                    value={newForm.draft.uom}
                    onChange={(e) =>
                      setNewForm((prev) =>
                        prev
                          ? { ...prev, draft: { ...prev.draft, uom: e.target.value } }
                          : prev
                      )
                    }
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-2.5 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    Unit price (₹)
                  </label>
                  <input
                    inputMode="decimal"
                    value={newForm.draft.unitPrice}
                    onChange={(e) =>
                      setNewForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              draft: { ...prev.draft, unitPrice: e.target.value },
                            }
                          : prev
                      )
                    }
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-2.5 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-zinc-700">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={newForm.draft.description}
                  onChange={(e) =>
                    setNewForm((prev) =>
                      prev
                        ? {
                            ...prev,
                            draft: { ...prev.draft, description: e.target.value },
                          }
                        : prev
                    )
                  }
                  className="w-full rounded-md border border-zinc-300 bg-white p-2.5 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-zinc-700">
                  Product photo
                </label>
                <div className="flex items-center gap-3">
                  {newForm.draft.imageDataUrl && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={newForm.draft.imageDataUrl}
                      alt={newForm.draft.title || "Product"}
                      className="h-14 w-14 rounded-md border border-zinc-200 bg-white object-contain p-0.5"
                    />
                  )}
                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-3 text-sm font-medium text-blue-800">
                    <ImagePlus className="h-4 w-4" />
                    {newForm.draft.imageDataUrl ? "Change photo" : "Upload photo"}
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => handlePhotoPick(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>

              {newForm.draft.productType === "PRINTER" && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-zinc-700">
                      Printer specifications
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setNewForm((prev) =>
                          prev
                            ? {
                                ...prev,
                                draft: {
                                  ...prev.draft,
                                  specifications: [
                                    ...prev.draft.specifications,
                                    { item: "", specification: "" },
                                  ],
                                },
                              }
                            : prev
                        )
                      }
                      className="inline-flex min-h-9 items-center gap-1 rounded border border-zinc-300 bg-white px-2 text-xs font-semibold text-zinc-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add row
                    </button>
                  </div>
                  {newForm.draft.specifications.map((spec, idx) => (
                    <div key={idx} className="flex gap-1.5">
                      <input
                        placeholder="Item"
                        value={spec.item}
                        onChange={(e) => {
                          const next = [...newForm.draft.specifications];
                          next[idx] = { ...spec, item: e.target.value };
                          setNewForm((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  draft: { ...prev.draft, specifications: next },
                                }
                              : prev
                          );
                        }}
                        className="min-h-11 w-2/5 rounded border border-zinc-300 bg-white px-2 text-sm"
                      />
                      <input
                        placeholder="Specification"
                        value={spec.specification}
                        onChange={(e) => {
                          const next = [...newForm.draft.specifications];
                          next[idx] = { ...spec, specification: e.target.value };
                          setNewForm((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  draft: { ...prev.draft, specifications: next },
                                }
                              : prev
                          );
                        }}
                        className="min-h-11 flex-1 rounded border border-zinc-300 bg-white px-2 text-sm"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-zinc-100 bg-zinc-50 p-3">
              <button
                type="button"
                onClick={saveNewProduct}
                className="min-h-12 w-full rounded-xl bg-blue-700 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Save product &amp; use in box
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Column rename modal */}
      {columnsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Rename columns"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0"
          onClick={() => setColumnsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-2xl bg-white p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-zinc-950">
                Rename columns
              </h2>
              <button
                type="button"
                onClick={() => setColumnsOpen(false)}
                aria-label="Close"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 text-zinc-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2.5">
              {(Object.keys(DEFAULT_COLUMN_LABELS) as (keyof ColumnLabels)[]).map(
                (key) => (
                  <div key={key} className="space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700">
                      {DEFAULT_COLUMN_LABELS[key]} shown as
                    </label>
                    <input
                      value={columnDraft[key]}
                      onChange={(e) =>
                        setColumnDraft((prev) => ({
                          ...prev,
                          [key]: e.target.value,
                        }))
                      }
                      className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-2.5 text-sm"
                    />
                  </div>
                )
              )}
            </div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setColumnDraft(DEFAULT_COLUMN_LABELS);
                  onColumnsChange(DEFAULT_COLUMN_LABELS);
                  setColumnsOpen(false);
                }}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white text-sm font-semibold text-zinc-700"
              >
                <RotateCcw className="h-4 w-4" />
                Reset
              </button>
              <button
                type="button"
                onClick={applyColumns}
                className="min-h-11 flex-1 rounded-xl bg-blue-700 text-sm font-semibold text-white"
              >
                Save names
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
