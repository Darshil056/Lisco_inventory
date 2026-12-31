"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ImagePlus,
  Plus,
  Trash2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  StickerItem,
  StickerPrintSheet,
} from "@/components/admin/sticker-print-sheet";
import { QtyStepper } from "@/components/ui/qty-stepper";
import { cn } from "@/lib/utils";

type ProductCategory = "PRINTER" | "INK" | "SPARE_PART";

interface SpecRow {
  item: string;
  specification: string;
}

interface ExternalLine {
  sku: string;
  title: string;
  qty: number;
  unitPrice: number;
}

interface ExternalInvoice {
  refNo: string;
  partyName: string;
  date: string;
  warehouseCode?: string;
  items: ExternalLine[];
}

interface BoxInput {
  boxCount: string;
  qtyPerBox: string;
}

interface ProductMetaInput {
  title: string;
  productType: ProductCategory;
  description: string;
  specifications: SpecRow[];
  imageDataUrl: string | null;
}

interface MatchResult {
  invoiceSku: string;
  invoiceTitle: string;
  matched: boolean;
  existingProduct: {
    id: string;
    sku: string;
    title: string;
    productType: string;
    description: string | null;
    uom: string;
    currentStock: number;
  } | null;
}

function defaultCategoryForSku(sku: string): ProductCategory {
  const s = sku.toUpperCase();
  if (s.startsWith("INK")) return "INK";
  if (s.startsWith("PRT-LP")) return "PRINTER";
  return "SPARE_PART";
}

function evaluateSplit(totalQty: number, input?: BoxInput) {
  const boxCount = Number(input?.boxCount);
  const qtyPerBox = Number(input?.qtyPerBox);

  if (!input?.boxCount || !input?.qtyPerBox) {
    return { status: "empty" as const };
  }
  if (
    !Number.isInteger(boxCount) ||
    !Number.isInteger(qtyPerBox) ||
    boxCount < 1 ||
    qtyPerBox < 1
  ) {
    return {
      status: "error" as const,
      message: "Enter positive whole numbers for Boxes and Qty / Box.",
    };
  }

  const requiredBoxes = Math.ceil(totalQty / qtyPerBox);
  if (boxCount !== requiredBoxes) {
    return {
      status: "error" as const,
      message: `Need ${requiredBoxes} box${requiredBoxes === 1 ? "" : "es"} for ${totalQty} units at ${qtyPerBox}/box.`,
    };
  }

  const fullBoxes = Math.floor(totalQty / qtyPerBox);
  const remainder = totalQty % qtyPerBox;
  return {
    status: "valid" as const,
    boxCount,
    qtyPerBox,
    fullBoxes,
    remainder,
  };
}

export default function WarehouseInPage() {
  const [invoices, setInvoices] = useState<ExternalInvoice[]>([]);
  const [selectedRef, setSelectedRef] = useState("");
  const [source, setSource] = useState<"EXTERNAL_API" | "MOCK">("MOCK");
  const [boxMap, setBoxMap] = useState<Record<string, BoxInput>>({});
  const [metaMap, setMetaMap] = useState<Record<string, ProductMetaInput>>({});
  const [matchMap, setMatchMap] = useState<Record<string, MatchResult>>({});
  const [expandedSku, setExpandedSku] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [stickers, setStickers] = useState<StickerItem[]>([]);

  const loadInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/external/invoices?type=PURCHASE", {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load invoices");
      setInvoices(json.invoices || []);
      setSource(json.source || "MOCK");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Load error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInvoices();
  }, [loadInvoices]);

  const activeInvoice = invoices.find((i) => i.refNo === selectedRef) ?? null;

  useEffect(() => {
    if (!activeInvoice) {
      setBoxMap({});
      setMetaMap({});
      setMatchMap({});
      setExpandedSku(null);
      return;
    }
    const emptyBoxes: Record<string, BoxInput> = {};
    const initialMeta: Record<string, ProductMetaInput> = {};
    for (const line of activeInvoice.items) {
      emptyBoxes[line.sku] = { boxCount: "", qtyPerBox: "" };
      initialMeta[line.sku] = {
        title: line.title,
        productType: defaultCategoryForSku(line.sku),
        description: "",
        specifications: [{ item: "", specification: "" }],
        imageDataUrl: null,
      };
    }
    setBoxMap(emptyBoxes);
    setMetaMap(initialMeta);
    setExpandedSku(null);

    // Check exact product name matches against existing catalog tree
    let cancelled = false;
    fetch("/api/warehouse/in/match", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: activeInvoice.items.map((l) => ({ sku: l.sku, title: l.title })),
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { results?: MatchResult[] } | null) => {
        if (cancelled || !json?.results) return;
        const nextMatch: Record<string, MatchResult> = {};
        let firstUnmatched: string | null = null;
        for (const r of json.results) {
          nextMatch[r.invoiceSku] = r;
          if (!r.matched && !firstUnmatched) {
            firstUnmatched = r.invoiceSku;
          }
        }
        setMatchMap(nextMatch);
        // Auto-expand the first new product so operator can assign category/name/description
        if (firstUnmatched) setExpandedSku(firstUnmatched);
      })
      .catch(() => {
        // leave matchMap empty on transient error
      });

    return () => {
      cancelled = true;
    };
  }, [activeInvoice]);

  function handlePhotoPick(sku: string, file?: File) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      setMetaMap((prev) => ({
        ...prev,
        [sku]: { ...prev[sku], imageDataUrl: reader.result as string },
      }));
    };
    reader.readAsDataURL(file);
  }

  const allRowsValid =
    Boolean(activeInvoice) &&
    activeInvoice!.items.every(
      (line) => evaluateSplit(line.qty, boxMap[line.sku]).status === "valid"
    );

  async function handleConfirmIn(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInvoice) return;

    const payloadItems = [];
    for (const line of activeInvoice.items) {
      const check = evaluateSplit(line.qty, boxMap[line.sku]);
      if (check.status !== "valid") {
        toast.error(
          check.status === "error"
            ? `${line.sku}: ${check.message}`
            : `Enter Boxes and Qty / Box for ${line.title}`
        );
        return;
      }

      const meta = metaMap[line.sku];
      const cleanedSpecs =
        meta?.productType === "PRINTER"
          ? meta.specifications.filter(
              (r) => r.item.trim() && r.specification.trim()
            )
          : undefined;

      payloadItems.push({
        sku: line.sku,
        totalQty: line.qty,
        boxCount: check.boxCount,
        qtyPerBox: check.qtyPerBox,
        ...(meta
          ? {
              ...(meta.title.trim() ? { customTitle: meta.title.trim() } : {}),
              productType: meta.productType,
              ...(meta.description.trim()
                ? { description: meta.description.trim() }
                : {}),
              ...(cleanedSpecs && cleanedSpecs.length > 0
                ? { specifications: cleanedSpecs }
                : {}),
              ...(meta.imageDataUrl ? { imageDataUrl: meta.imageDataUrl } : {}),
            }
          : {}),
      });
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/warehouse/in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purchaseInvoiceRef: activeInvoice.refNo,
          items: payloadItems,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Product IN failed");

      setStickers(json.stickers || []);
      const partialCount = (json.stickers || []).filter(
        (s: StickerItem) => s.isPartial
      ).length;
      toast.success(
        `Received ${json.boxes.length} box(es)${
          partialCount > 0 ? ` (${partialCount} partial)` : ""
        }, generated QR/barcodes & synced to Medusa!`
      );
      setSelectedRef("");
      await loadInvoices();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="no-print flex items-center gap-2">
        <Link
          href="/warehouse"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700"
          aria-label="Back to Home"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-lg font-bold text-zinc-950">Product IN</h1>
          <p className="text-[11px] text-zinc-500">
            Remaining invoices ({source === "MOCK" ? "Mock API" : "Live API"})
          </p>
        </div>
      </div>

      <Card className="no-print gap-2 py-3.5">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="text-sm font-semibold">
            1. Select Purchase Invoice
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4">
          <select
            value={selectedRef}
            onChange={(e) => {
              setSelectedRef(e.target.value);
              setStickers([]);
            }}
            disabled={loading}
            aria-label="Select Purchase Invoice"
            className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
          >
            <option value="">
              {loading
                ? "Loading invoices..."
                : invoices.length === 0
                ? "All purchase invoices received!"
                : "Choose a purchase invoice..."}
            </option>
            {invoices.map((inv) => (
              <option key={inv.refNo} value={inv.refNo}>
                {inv.refNo} — {inv.partyName}
              </option>
            ))}
          </select>
        </CardContent>
      </Card>

      {activeInvoice && (
        <form onSubmit={handleConfirmIn} className="no-print space-y-3">
          <Card className="gap-2 py-3.5">
            <CardHeader className="px-4 pb-0">
              <CardTitle className="text-sm font-semibold">
                2. Enter Boxes &amp; Product Details
              </CardTitle>
              <p className="text-xs text-zinc-500">
                Vendor: {activeInvoice.partyName} • Date: {activeInvoice.date}
              </p>
            </CardHeader>
            <CardContent className="space-y-3 px-4">
              {activeInvoice.items.map((line) => {
                const val = boxMap[line.sku] ?? {
                  boxCount: "",
                  qtyPerBox: "",
                };
                const meta = metaMap[line.sku];
                const split = evaluateSplit(line.qty, val);
                const isOpen = expandedSku === line.sku;

                return (
                  <div
                    key={line.sku}
                    className="overflow-hidden rounded-xl border border-zinc-200 bg-white"
                  >
                    <div className="space-y-2.5 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold leading-tight text-zinc-950">
                            {line.title}
                          </p>
                          <p className="font-mono text-[11px] text-blue-700">
                            {line.sku} • Total Qty:{" "}
                            <strong className="text-zinc-950">{line.qty}</strong>
                          </p>
                          {matchMap[line.sku] &&
                            (matchMap[line.sku].matched ? (
                              <p className="mt-1 inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                                Existing •{" "}
                                {matchMap[line.sku].existingProduct?.productType}{" "}
                                • Current Stock:{" "}
                                {matchMap[line.sku].existingProduct?.currentStock}{" "}
                                {matchMap[line.sku].existingProduct?.uom}
                              </p>
                            ) : (
                              <p className="mt-1 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
                                New Product — Add Category &amp; Description
                              </p>
                            ))}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSku(isOpen ? null : line.sku)
                          }
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
                        >
                          {matchMap[line.sku] && !matchMap[line.sku].matched
                            ? "Add New"
                            : "Details"}
                          <ChevronDown
                            className={cn(
                              "h-3.5 w-3.5 transition-transform",
                              isOpen && "rotate-180"
                            )}
                          />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                            Boxes
                          </label>
                          <QtyStepper
                            value={val.boxCount === "" ? "" : Number(val.boxCount)}
                            min={1}
                            max={500}
                            ariaLabel={`Boxes for ${line.sku}`}
                            className="w-full justify-between"
                            onChange={(n) =>
                              setBoxMap((prev) => ({
                                ...prev,
                                [line.sku]: { ...val, boxCount: String(n) },
                              }))
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                            Each Box Qty
                          </label>
                          <QtyStepper
                            value={val.qtyPerBox === "" ? "" : Number(val.qtyPerBox)}
                            min={1}
                            max={line.qty}
                            ariaLabel={`Quantity per box for ${line.sku}`}
                            className="w-full justify-between"
                            onChange={(n) =>
                              setBoxMap((prev) => ({
                                ...prev,
                                [line.sku]: {
                                  qtyPerBox: String(n),
                                  boxCount:
                                    val.boxCount === ""
                                      ? String(Math.ceil(line.qty / n))
                                      : val.boxCount,
                                },
                              }))
                            }
                          />
                        </div>
                      </div>

                      {split.status === "valid" && (
                        <p
                          className={
                            split.remainder > 0
                              ? "inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200"
                              : "inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200"
                          }
                        >
                          {split.fullBoxes > 0
                            ? `${split.fullBoxes}×${split.qtyPerBox}`
                            : ""}
                          {split.fullBoxes > 0 && split.remainder > 0
                            ? " + "
                            : ""}
                          {split.remainder > 0
                            ? `1 partial×${split.remainder}`
                            : ""}
                          {` = ${line.qty}`}
                        </p>
                      )}
                      {split.status === "error" && (
                        <p className="flex items-center gap-1 text-[11px] font-medium text-rose-700">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          {split.message}
                        </p>
                      )}
                    </div>

                    {/* Expandable Category + Name + Photo + Description / Spec Table */}
                    {isOpen && meta && (
                      <div className="space-y-3 border-t border-zinc-100 bg-zinc-50/80 p-3 text-xs">
                        {matchMap[line.sku] && !matchMap[line.sku].matched && (
                          <div className="space-y-1">
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                              Exact Product Name
                            </label>
                            <input
                              value={meta.title}
                              onChange={(e) =>
                                setMetaMap((prev) => ({
                                  ...prev,
                                  [line.sku]: {
                                    ...prev[line.sku],
                                    title: e.target.value,
                                  },
                                }))
                              }
                              placeholder="Enter exact product name..."
                              className="min-h-9 w-full rounded-md border border-zinc-300 bg-white px-2.5 text-xs font-medium"
                            />
                          </div>
                        )}
                        <div className="space-y-1">
                          <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                            Product Category
                          </label>
                          <select
                            value={meta.productType}
                            onChange={(e) =>
                              setMetaMap((prev) => ({
                                ...prev,
                                [line.sku]: {
                                  ...prev[line.sku],
                                  productType: e.target
                                    .value as ProductCategory,
                                },
                              }))
                            }
                            className="min-h-10 w-full rounded-md border border-zinc-300 bg-white px-2.5 text-xs font-medium"
                          >
                            <option value="PRINTER">Printer</option>
                            <option value="INK">Ink</option>
                            <option value="SPARE_PART">Spare Part</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                            Product Photo
                          </label>
                          <div className="flex items-center gap-3">
                            {meta.imageDataUrl && (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={meta.imageDataUrl}
                                alt={line.title}
                                className="h-12 w-12 rounded-md border border-zinc-200 bg-white object-contain p-0.5"
                              />
                            )}
                            <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-3 text-xs font-medium text-blue-800 hover:bg-blue-100">
                              <ImagePlus className="h-3.5 w-3.5" />
                              {meta.imageDataUrl
                                ? "Change Photo"
                                : "Upload Photo"}
                              <input
                                type="file"
                                accept="image/*"
                                className="sr-only"
                                onChange={(e) =>
                                  handlePhotoPick(line.sku, e.target.files?.[0])
                                }
                              />
                            </label>
                          </div>
                        </div>

                        {meta.productType === "PRINTER" ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                                Printer Specifications Table
                              </label>
                              <button
                                type="button"
                                onClick={() =>
                                  setMetaMap((prev) => ({
                                    ...prev,
                                    [line.sku]: {
                                      ...prev[line.sku],
                                      specifications: [
                                        ...prev[line.sku].specifications,
                                        { item: "", specification: "" },
                                      ],
                                    },
                                  }))
                                }
                                className="inline-flex items-center gap-1 rounded border border-zinc-300 bg-white px-2 py-1 text-[10px] font-semibold text-zinc-700 hover:bg-zinc-100"
                              >
                                <Plus className="h-3 w-3" />
                                Add Row
                              </button>
                            </div>
                            <div className="space-y-1.5">
                              {meta.specifications.map((row, idx) => (
                                <div key={idx} className="flex gap-1.5">
                                  <input
                                    placeholder="Item"
                                    value={row.item}
                                    onChange={(e) => {
                                      const next = [...meta.specifications];
                                      next[idx] = {
                                        ...row,
                                        item: e.target.value,
                                      };
                                      setMetaMap((prev) => ({
                                        ...prev,
                                        [line.sku]: {
                                          ...prev[line.sku],
                                          specifications: next,
                                        },
                                      }));
                                    }}
                                    className="min-h-9 w-2/5 rounded border border-zinc-300 bg-white px-2 text-xs"
                                  />
                                  <input
                                    placeholder="Specification"
                                    value={row.specification}
                                    onChange={(e) => {
                                      const next = [...meta.specifications];
                                      next[idx] = {
                                        ...row,
                                        specification: e.target.value,
                                      };
                                      setMetaMap((prev) => ({
                                        ...prev,
                                        [line.sku]: {
                                          ...prev[line.sku],
                                          specifications: next,
                                        },
                                      }));
                                    }}
                                    className="min-h-9 flex-1 rounded border border-zinc-300 bg-white px-2 text-xs"
                                  />
                                  {meta.specifications.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const next = meta.specifications.filter(
                                          (_, i) => i !== idx
                                        );
                                        setMetaMap((prev) => ({
                                          ...prev,
                                          [line.sku]: {
                                            ...prev[line.sku],
                                            specifications: next,
                                          },
                                        }));
                                      }}
                                      aria-label="Remove row"
                                      className="flex h-9 w-8 shrink-0 items-center justify-center rounded border border-rose-200 bg-white text-rose-600"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                              Description
                            </label>
                            <textarea
                              rows={2}
                              placeholder="Enter product description..."
                              value={meta.description}
                              onChange={(e) =>
                                setMetaMap((prev) => ({
                                  ...prev,
                                  [line.sku]: {
                                    ...prev[line.sku],
                                    description: e.target.value,
                                  },
                                }))
                              }
                              className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-2 text-xs"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              <button
                type="submit"
                disabled={submitting || !allRowsValid}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {submitting
                  ? "Receiving & Syncing Medusa..."
                  : "Verify IN, Generate QR & Sync Medusa"}
              </button>
            </CardContent>
          </Card>
        </form>
      )}

      {stickers.length > 0 && (
        <StickerPrintSheet
          stickers={stickers}
          heading="Generated Box QR & Barcode Labels"
        />
      )}
    </div>
  );
}
