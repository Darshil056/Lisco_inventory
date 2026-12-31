"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { ExportMenu, downloadCsv } from "@/components/export-menu";
import { cn } from "@/lib/utils";
import type { ProductSpecRow } from "@/components/admin/product-review-dialog";

interface BoxItem {
  id: string;
  barcode: string;
  warehouseCode: string;
  availableQty: number;
  reservedMechanicQty: number;
  soldQty: number;
}

interface CatalogItem {
  id: string;
  sku: string;
  title: string;
  productType: string;
  hsn: string;
  gstRate: number;
  unitPrice: number;
  uom: string;
  description: string | null;
  specifications: ProductSpecRow[] | null;
  imageDataUrl: string | null;
  stock: {
    available: number;
    pendingAck?: number;
    reservedMechanic: number;
    reservedOrder: number;
    sold: number;
    damaged: number;
  };
  boxes?: BoxItem[];
}

export default function WarehouseDetailsPage() {
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadDetails = useCallback(async () => {
    const res = await fetch("/api/warehouse/details", { cache: "no-store" });
    const json = await res.json();
    if (res.ok) {
      setCatalog(json.catalog || []);
    }
  }, []);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  const q = search.trim().toLowerCase();
  const filteredCatalog = q
    ? catalog.filter(
        (p) =>
          p.sku.toLowerCase().includes(q) ||
          p.title.toLowerCase().includes(q) ||
          (p.description?.toLowerCase().includes(q) ?? false) ||
          (p.boxes?.some((b) => b.barcode.toLowerCase().includes(q)) ?? false)
      )
    : catalog;

  function handleExportCsv() {
    const today = new Date().toISOString().slice(0, 10);
    const headers = [
      "SKU",
      "Product Name",
      "Type",
      "HSN",
      "GST %",
      "Unit Price",
      "UOM",
      "In Stock",
      "Wait Ack",
      "Reserved Mechanic",
      "Sold",
      "Damaged",
      "Active Boxes",
    ];
    const rows = filteredCatalog.map((p) => [
      p.sku,
      p.title,
      p.productType,
      p.hsn,
      p.gstRate,
      p.unitPrice,
      p.uom,
      p.stock.available,
      p.stock.pendingAck ?? 0,
      p.stock.reservedMechanic,
      p.stock.sold,
      p.stock.damaged,
      (p.boxes ?? [])
        .map((b) => `${b.barcode} (Avail:${b.availableQty}, Mech:${b.reservedMechanicQty})`)
        .join(" | "),
    ]);
    downloadCsv(`lisco-products-${today}.csv`, headers, rows);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-zinc-950">
            Products ({catalog.length})
          </h1>
          <p className="text-[11px] text-zinc-500">
            Tap the arrow on any product to view full stock &amp; details.
          </p>
        </div>
        <ExportMenu onExportCsv={handleExportCsv} />
      </div>

      <div className="no-print relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search product code, name, or BX-..."
          className="min-h-11 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 text-sm"
        />
      </div>

      {filteredCatalog.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-xs text-zinc-500">
            No products found in your warehouse.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {filteredCatalog.map((p) => {
            const isOpen = expandedId === p.id;
            const specs = Array.isArray(p.specifications)
              ? p.specifications.filter((s) => s.item || s.specification)
              : [];

            return (
              <Card key={p.id} className="gap-0 overflow-hidden border-zinc-200 py-0">
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : p.id)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-zinc-50/70"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="font-mono text-xs font-bold tracking-wide text-blue-700">
                      {p.sku}
                    </p>
                    <p className="truncate text-sm font-semibold text-zinc-950">
                      {p.title}
                    </p>
                  </div>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200",
                      isOpen && "rotate-180 text-blue-700"
                    )}
                  />
                </button>

                {isOpen && (
                  <CardContent className="space-y-3 border-t border-zinc-100 bg-zinc-50/60 p-4 text-xs">
                    {/* Photo + Core Metadata */}
                    <div className="flex items-start gap-3">
                      {p.imageDataUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={p.imageDataUrl}
                          alt={p.title}
                          className="h-16 w-16 shrink-0 rounded-lg border border-zinc-200 bg-white object-contain p-1"
                        />
                      ) : (
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-white text-[10px] text-zinc-400">
                          No photo
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-mono text-xs font-bold text-zinc-900">
                          {p.sku}
                        </p>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-600">
                          <span>Type: <strong>{p.productType}</strong></span>
                          <span>HSN: <strong>{p.hsn}</strong></span>
                          <span>GST: <strong>{p.gstRate}%</strong></span>
                          <span>
                            Price: <strong>₹{p.unitPrice.toLocaleString("en-IN")}</strong> / {p.uom}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Stock Breakdown */}
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-2 text-center">
                        <p className="font-mono text-sm font-bold text-emerald-800 tabular-nums">
                          {p.stock.available}
                        </p>
                        <p className="text-[10px] font-medium text-emerald-700">
                          In Stock
                        </p>
                      </div>
                      <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-center">
                        <p className="font-mono text-sm font-bold text-amber-800 tabular-nums">
                          {p.stock.reservedMechanic}
                        </p>
                        <p className="text-[10px] font-medium text-amber-700">
                          Reserved
                        </p>
                      </div>
                      <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-2 text-center">
                        <p className="font-mono text-sm font-bold text-blue-800 tabular-nums">
                          {p.stock.sold}
                        </p>
                        <p className="text-[10px] font-medium text-blue-700">
                          Sold
                        </p>
                      </div>
                    </div>

                    {((p.stock.pendingAck ?? 0) > 0 || p.stock.reservedOrder > 0 || p.stock.damaged > 0) && (
                      <div className="flex flex-wrap gap-2 font-mono text-[11px] text-zinc-600">
                        {(p.stock.pendingAck ?? 0) > 0 && (
                          <span className="rounded border border-orange-200 bg-orange-50 px-2 py-0.5 text-orange-800">
                            Wait Ack: <strong>{p.stock.pendingAck}</strong>
                          </span>
                        )}
                        {p.stock.reservedOrder > 0 && (
                          <span className="rounded border border-zinc-200 bg-white px-2 py-0.5">
                            Orders: <strong>{p.stock.reservedOrder}</strong>
                          </span>
                        )}
                        {p.stock.damaged > 0 && (
                          <span className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-rose-800">
                            Damaged: <strong>{p.stock.damaged}</strong>
                          </span>
                        )}
                      </div>
                    )}

                    {/* Active Boxes Breakdown */}
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        Active Boxes ({p.boxes?.length ?? 0})
                      </p>
                      {!p.boxes || p.boxes.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-zinc-200 bg-white px-3 py-2 text-[11px] text-zinc-400">
                          No active boxes in your warehouse.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {p.boxes.map((box) => (
                            <div
                              key={box.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2"
                            >
                              <div className="min-w-0">
                                <p className="font-mono text-xs font-bold text-zinc-900">
                                  {box.barcode}{" "}
                                  <span className="font-normal text-zinc-400">
                                    ({box.warehouseCode})
                                  </span>
                                </p>
                                <p className="font-mono text-[11px] text-zinc-500">
                                  Avail{" "}
                                  <strong className="text-emerald-700">
                                    {box.availableQty}
                                  </strong>{" "}
                                  • Mech{" "}
                                  <strong className="text-amber-700">
                                    {box.reservedMechanicQty}
                                  </strong>
                                  {box.soldQty > 0 && (
                                    <>
                                      {" "}• Sold{" "}
                                      <strong className="text-blue-700">
                                        {box.soldQty}
                                      </strong>
                                    </>
                                  )}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Full Description */}
                    {p.description?.trim() && (
                      <div className="rounded-lg border border-zinc-200 bg-white p-2.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          Description
                        </p>
                        <p className="mt-1 whitespace-pre-line text-xs text-zinc-700">
                          {p.description}
                        </p>
                      </div>
                    )}

                    {/* Specifications Table */}
                    {specs.length > 0 && (
                      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
                        <table className="w-full text-[11px]">
                          <tbody className="divide-y divide-zinc-100">
                            {specs.map((row, idx) => (
                              <tr key={idx}>
                                <td className="w-2/5 bg-zinc-50 px-2.5 py-1.5 font-medium text-zinc-600">
                                  {row.item}
                                </td>
                                <td className="px-2.5 py-1.5 text-zinc-900">
                                  {row.specification}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </CardContent>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
