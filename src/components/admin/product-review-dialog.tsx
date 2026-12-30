"use client";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatInr } from "@/lib/utils";

export interface ProductSpecRow {
  item: string;
  specification: string;
}

export interface ProductReviewData {
  sku: string;
  title: string;
  productType?: "PRINTER" | "INK" | "SPARE_PART" | string;
  hsn?: string;
  gstRate?: string | number;
  unitPrice?: string | number;
  uom?: string;
  description?: string | null;
  specifications?: ProductSpecRow[] | null;
  imageDataUrl?: string | null;
  stock?: {
    boxes?: number;
    initial?: number;
    available?: number;
    reservedMechanic?: number;
    reservedOrder?: number;
    inTransit?: number;
    sold?: number;
    damaged?: number;
  };
}

function formatProductType(t?: string): string {
  if (t === "PRINTER") return "Printer";
  if (t === "INK") return "Ink";
  return "Spare Part";
}

export function ProductReviewDialog({
  product,
  open,
  onOpenChange,
}: {
  product: ProductReviewData | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (!product) return null;

  const specs = Array.isArray(product.specifications)
    ? product.specifications.filter((r) => r.item?.trim() || r.specification?.trim())
    : [];
  const isPrinter = product.productType === "PRINTER";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-2xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 text-base">
            <span>{product.title}</span>
            <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800">
              {formatProductType(product.productType)}
            </span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Top summary: photo + key info */}
          <div className="flex flex-col gap-4 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 sm:flex-row sm:items-center">
            {product.imageDataUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={product.imageDataUrl}
                alt={product.title}
                className="h-28 w-28 shrink-0 rounded-md border border-zinc-200 bg-white object-contain p-1"
              />
            ) : (
              <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-md border border-dashed border-zinc-300 bg-white text-center text-[11px] text-zinc-400">
                No photo uploaded
              </div>
            )}

            <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2 text-xs">
              <div>
                <span className="block text-[11px] text-zinc-500">Product Code</span>
                <strong className="font-mono text-zinc-900">{product.sku}</strong>
              </div>
              {product.hsn !== undefined && (
                <div>
                  <span className="block text-[11px] text-zinc-500">HSN Code</span>
                  <strong className="font-mono text-zinc-900">{product.hsn}</strong>
                </div>
              )}
              {product.unitPrice !== undefined && (
                <div>
                  <span className="block text-[11px] text-zinc-500">Unit Price</span>
                  <strong className="font-mono text-zinc-900">
                    {formatInr(product.unitPrice)}
                    {product.uom ? ` / ${product.uom}` : ""}
                  </strong>
                </div>
              )}
              {product.gstRate !== undefined && (
                <div>
                  <span className="block text-[11px] text-zinc-500">GST Rate</span>
                  <strong className="font-mono text-zinc-900">
                    {product.gstRate}%
                  </strong>
                </div>
              )}
            </div>
          </div>

          {/* Optional Stock Breakdown */}
          {product.stock && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-zinc-700">Stock Details</p>
              <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums sm:grid-cols-4">
                {product.stock.available !== undefined && (
                  <div className="rounded-md border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-900">
                    <span className="block text-[10px] font-sans font-medium uppercase">
                      In Stock
                    </span>
                    <strong className="text-base">{product.stock.available}</strong>
                  </div>
                )}
                {product.stock.reservedMechanic !== undefined && (
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-amber-900">
                    <span className="block text-[10px] font-sans font-medium uppercase">
                      With Mechanic
                    </span>
                    <strong className="text-base">
                      {product.stock.reservedMechanic}
                    </strong>
                  </div>
                )}
                {product.stock.reservedOrder !== undefined && (
                  <div className="rounded-md border border-sky-200 bg-sky-50 p-2.5 text-sky-900">
                    <span className="block text-[10px] font-sans font-medium uppercase">
                      Reserved
                    </span>
                    <strong className="text-base">
                      {product.stock.reservedOrder}
                    </strong>
                  </div>
                )}
                {product.stock.inTransit !== undefined && (
                  <div className="rounded-md border border-violet-200 bg-violet-50 p-2.5 text-violet-900">
                    <span className="block text-[10px] font-sans font-medium uppercase">
                      In Transit
                    </span>
                    <strong className="text-base">{product.stock.inTransit}</strong>
                  </div>
                )}
                {product.stock.sold !== undefined && (
                  <div className="rounded-md border border-indigo-200 bg-indigo-50 p-2.5 text-indigo-900">
                    <span className="block text-[10px] font-sans font-medium uppercase">
                      Sold
                    </span>
                    <strong className="text-base">{product.stock.sold}</strong>
                  </div>
                )}
                {product.stock.damaged !== undefined && (
                  <div className="rounded-md border border-rose-200 bg-rose-50 p-2.5 text-rose-900">
                    <span className="block text-[10px] font-sans font-medium uppercase">
                      Damaged
                    </span>
                    <strong className="text-base">{product.stock.damaged}</strong>
                  </div>
                )}
                {product.stock.initial !== undefined && (
                  <div className="rounded-md border border-zinc-200 bg-zinc-50 p-2.5 text-zinc-900">
                    <span className="block text-[10px] font-sans font-medium uppercase">
                      Starting Qty
                    </span>
                    <strong className="text-base">{product.stock.initial}</strong>
                  </div>
                )}
                {product.stock.boxes !== undefined && (
                  <div className="rounded-md border border-zinc-200 bg-zinc-50 p-2.5 text-zinc-900">
                    <span className="block text-[10px] font-sans font-medium uppercase">
                      Boxes
                    </span>
                    <strong className="text-base">{product.stock.boxes}</strong>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Description or Printer Specifications */}
          {isPrinter ? (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-zinc-700">
                Printer Specifications
              </p>
              {specs.length === 0 ? (
                <p className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-xs text-zinc-500">
                  No specifications added yet.
                </p>
              ) : (
                <div className="max-h-72 overflow-y-auto rounded-md border border-zinc-300">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-red-600 text-white">
                      <tr>
                        <th className="w-2/5 px-3 py-2 font-semibold">Item</th>
                        <th className="px-3 py-2 font-semibold">Specification</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200 bg-white">
                      {specs.map((row, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-medium text-zinc-700">
                            {row.item}
                          </td>
                          <td className="px-3 py-2 text-zinc-900">
                            {row.specification || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-zinc-700">Description</p>
              <p className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-sm text-zinc-800 whitespace-pre-wrap">
                {product.description?.trim() || "No description added yet."}
              </p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
