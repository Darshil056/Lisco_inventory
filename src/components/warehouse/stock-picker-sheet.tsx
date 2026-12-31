"use client";

import { useMemo, useState } from "react";
import { Check, ChevronRight, Package, Plus, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StockPickerBox {
  id: string;
  barcode: string;
  availableQty: number;
  warehouse: { code: string };
  product: {
    id: string;
    sku: string;
    title: string;
    imageDataUrl?: string | null;
  };
}

export function StockPickerSheet({
  boxes,
  selectedQtyByBoxId,
  onAddBox,
  title = "Select from Available Stock",
}: {
  boxes: StockPickerBox[];
  selectedQtyByBoxId: Record<string, number>;
  onAddBox: (box: StockPickerBox) => void;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return boxes;
    return boxes.filter(
      (b) =>
        b.barcode.toLowerCase().includes(q) ||
        b.product.sku.toLowerCase().includes(q) ||
        b.product.title.toLowerCase().includes(q) ||
        b.warehouse.code.toLowerCase().includes(q)
    );
  }, [boxes, search]);

  const totalSelectedBoxes = Object.values(selectedQtyByBoxId).filter(
    (q) => q > 0
  ).length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={boxes.length === 0}
        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 text-left transition hover:border-blue-300 hover:bg-blue-50/40 disabled:opacity-50"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-blue-700 ring-1 ring-zinc-200">
            <Package className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-zinc-900">
              Browse Available Stock ({boxes.length})
            </p>
            <p className="truncate text-[11px] text-zinc-500">
              Search by product name, SKU, or box ID
            </p>
          </div>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-zinc-950">{title}</h2>
                <p className="text-[11px] text-zinc-500">
                  {boxes.length} active box{boxes.length === 1 ? "" : "es"} in your warehouse
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close stock picker"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Search */}
            <div className="border-b border-zinc-100 px-4 py-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  autoFocus
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search product, SKU, or BX-..."
                  className="min-h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 pl-9 pr-3 text-sm outline-none focus:border-blue-600 focus:bg-white"
                />
              </div>
            </div>

            {/* Box List */}
            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {filtered.length === 0 ? (
                <p className="py-10 text-center text-xs text-zinc-500">
                  No matching boxes found.
                </p>
              ) : (
                filtered.map((box) => {
                  const addedQty = selectedQtyByBoxId[box.id] ?? 0;
                  const maxed = addedQty >= box.availableQty;

                  return (
                    <div
                      key={box.id}
                      className={cn(
                        "flex items-center gap-3 rounded-xl border p-2.5 transition",
                        addedQty > 0
                          ? "border-blue-300 bg-blue-50/40"
                          : "border-zinc-200 bg-white"
                      )}
                    >
                      {box.product.imageDataUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={box.product.imageDataUrl}
                          alt={box.product.title}
                          className="h-12 w-12 shrink-0 rounded-lg border border-zinc-200 bg-white object-contain p-0.5"
                        />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-400">
                          <Package className="h-5 w-5" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="truncate text-xs font-semibold text-zinc-950">
                          {box.product.title}
                        </p>
                        <p className="truncate font-mono text-[11px] font-bold text-blue-700">
                          {box.product.sku}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                          <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-medium text-zinc-700">
                            {box.barcode}
                          </span>
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-200">
                            Avail: {box.availableQty}
                          </span>
                          <span className="text-zinc-400">
                            {box.warehouse.code}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={maxed}
                        onClick={() => onAddBox(box)}
                        className={cn(
                          "inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition disabled:opacity-50",
                          addedQty > 0
                            ? "bg-blue-700 text-white hover:bg-blue-800"
                            : "border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100"
                        )}
                      >
                        {maxed ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Max
                          </>
                        ) : (
                          <>
                            <Plus className="h-3.5 w-3.5" />
                            {addedQty > 0 ? `${addedQty}` : "Add"}
                          </>
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="border-t border-zinc-100 bg-zinc-50 px-4 py-3">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-blue-700 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Done{totalSelectedBoxes > 0 ? ` (${totalSelectedBoxes} selected)` : ""}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
