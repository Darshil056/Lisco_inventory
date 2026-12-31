"use client";

import { Printer } from "lucide-react";

export interface StickerItem {
  barcode: string;
  sku: string;
  title: string;
  warehouseCode: string;
  initialQty: number;
  lotNo?: string | null;
  isPartial?: boolean;
  expectedQtyPerBox?: number;
  code128DataUrl: string;
  qrSvg: string;
}

function StickerCard({ st }: { st: StickerItem }) {
  const isPartial = Boolean(st.isPartial);
  return (
    <div
      className={
        isPartial
          ? "sticker-card flex flex-col justify-between rounded-md border-2 border-amber-500 bg-amber-50/70 p-3 text-black"
          : "sticker-card flex flex-col justify-between rounded-md border border-zinc-300 bg-white p-3 text-black"
      }
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-mono text-sm font-bold tracking-tight tabular-nums">
              {st.barcode}
            </p>
            {isPartial && (
              <span className="rounded bg-amber-500 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-white">
                Partial Box • {st.initialQty}
                {st.expectedQtyPerBox ? ` of ${st.expectedQtyPerBox}` : ""}
              </span>
            )}
          </div>
          <p className="font-mono text-xs font-semibold text-zinc-800">
            SKU: {st.sku}
          </p>
          <p className="line-clamp-2 text-xs font-medium leading-snug">
            {st.title}
          </p>
        </div>
        <div
          className={
            isPartial
              ? "h-16 w-16 shrink-0 border border-amber-400 bg-white p-0.5 [&>svg]:h-full [&>svg]:w-full"
              : "h-16 w-16 shrink-0 border border-zinc-200 p-0.5 [&>svg]:h-full [&>svg]:w-full"
          }
          dangerouslySetInnerHTML={{ __html: st.qrSvg }}
        />
      </div>

      <div
        className={
          isPartial
            ? "mt-2 space-y-1.5 border-t border-amber-300 pt-2"
            : "mt-2 space-y-1.5 border-t border-zinc-200 pt-2"
        }
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={st.code128DataUrl}
          alt={`Code 128 ${st.barcode}`}
          className="h-8 w-full object-contain object-left"
        />
        <div className="flex items-center justify-between font-mono text-[11px] font-semibold tabular-nums">
          <span>WH: {st.warehouseCode}</span>
          <span className={isPartial ? "text-amber-900" : undefined}>
            INIT QTY: {st.initialQty}
          </span>
          {st.lotNo ? <span>LOT: {st.lotNo}</span> : null}
        </div>
      </div>
    </div>
  );
}

export function StickerPrintSheet({
  stickers,
  heading = "Generated Carton Stickers (1 Barcode + QR per Box)",
}: {
  stickers: StickerItem[];
  heading?: string;
}) {
  if (stickers.length === 0) return null;

  const fullStickers = stickers.filter((s) => !s.isPartial);
  const partialStickers = stickers.filter((s) => s.isPartial);

  return (
    <div className="space-y-4 rounded-lg border border-zinc-200 bg-white p-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-zinc-900">{heading}</h3>
          <p className="text-xs text-zinc-500">
            Encodes immutable Box ID only (<span className="font-mono">BX-...</span>). Ready for 50×25mm thermal or A4 2-up print.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-11 items-center gap-2 rounded-md bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-800"
        >
          <Printer className="h-4 w-4" />
          Print Sticker Sheet ({stickers.length})
        </button>
      </div>

      {partialStickers.length > 0 && (
        <div className="space-y-2">
          <p className="no-print text-[11px] font-bold uppercase tracking-wider text-amber-800">
            Partial / Remainder Box Stickers ({partialStickers.length})
          </p>
          <div className="print-only-sheet grid grid-cols-1 gap-3 sm:grid-cols-2">
            {partialStickers.map((st) => (
              <StickerCard key={st.barcode} st={st} />
            ))}
          </div>
        </div>
      )}

      {fullStickers.length > 0 && (
        <div className="space-y-2">
          {partialStickers.length > 0 && (
            <p className="no-print text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Full Box Stickers ({fullStickers.length})
            </p>
          )}
          <div className="print-only-sheet grid grid-cols-1 gap-3 sm:grid-cols-2">
            {fullStickers.map((st) => (
              <StickerCard key={st.barcode} st={st} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
