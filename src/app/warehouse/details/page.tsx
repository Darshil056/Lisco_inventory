"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Package, RefreshCw, Search, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { ExportMenu, downloadCsv } from "@/components/export-menu";
import { Pagination } from "@/components/ui/pagination";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ListSkeleton } from "@/components/shared/list-skeleton";
import { usePaginatedList } from "@/hooks/use-paginated-list";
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

interface DetailsResponse {
  catalog: CatalogItem[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export default function WarehouseDetailsPage() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const url = `/api/warehouse/details?page=${page}&pageSize=${pageSize}&search=${encodeURIComponent(
    debouncedSearch
  )}`;
  const { data, loading, error, refresh } = usePaginatedList<DetailsResponse>(url);

  const catalog = data?.catalog ?? [];
  const pagination = data?.pagination ?? {
    page,
    pageSize,
    total: 0,
    totalPages: 1,
  };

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
    const rows = catalog.map((p) => [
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
      <PageHeader
        title="Products"
        subtitle="Search stock, boxes and product details."
        actions={
          <>
            <ExportMenu onExportCsv={handleExportCsv} />
            <button
              type="button"
              onClick={() => void refresh()}
              aria-label="Refresh products"
              className="inline-flex h-10 items-center rounded-md border border-zinc-200 bg-white px-2.5 text-zinc-700"
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            </button>
          </>
        }
      />

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search product code, name or box ID"
          className="min-h-11 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 text-sm"
        />
      </div>

      {loading && catalog.length === 0 ? (
        <ListSkeleton rows={4} variant="row" />
      ) : error ? (
        <EmptyState
          icon={<X className="h-5 w-5" />}
          title="Could not load products"
          description={error}
          action={
            <button
              type="button"
              onClick={() => void refresh()}
              className="min-h-10 rounded-lg bg-blue-700 px-3 text-sm font-semibold text-white"
            >
              Try again
            </button>
          }
        />
      ) : catalog.length === 0 ? (
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title={
            debouncedSearch
              ? "No products match your search"
              : "No products in your warehouse"
          }
          description={
            debouncedSearch
              ? "Try another product name, code or box ID."
              : "Use Stock In to receive your first products."
          }
        />
      ) : (
        <>
          <div className="space-y-2.5">
            {catalog.map((p) => {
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
                    className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition hover:bg-zinc-50/70"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {p.imageDataUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={p.imageDataUrl}
                          alt={p.title}
                          className="h-12 w-12 shrink-0 rounded-lg border border-zinc-200 bg-white object-contain p-0.5"
                        />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-400">
                          <Package className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="truncate text-sm font-semibold text-zinc-950">
                          {p.title}
                        </p>
                        <p className="font-mono text-xs text-blue-700">
                          {p.sku}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono text-base font-bold tabular-nums text-emerald-700">
                          {p.stock.available}
                        </p>
                        <p className="text-[11px] text-zinc-500">in stock</p>
                      </div>
                    </div>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200",
                        isOpen && "rotate-180 text-blue-700"
                      )}
                    />
                  </button>

                  {isOpen && (
                    <CardContent className="space-y-3 border-t border-zinc-100 bg-zinc-50/60 p-4 text-sm">
                      <div className="flex items-start gap-3">
                        {p.imageDataUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={p.imageDataUrl}
                            alt={p.title}
                            className="h-16 w-16 shrink-0 rounded-lg border border-zinc-200 bg-white object-contain p-1"
                          />
                        ) : (
                          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-white text-[11px] text-zinc-400">
                            No photo
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="font-mono text-xs font-bold text-zinc-900">
                            {p.sku}
                          </p>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-600">
                            <span>
                              Type: <strong>{p.productType}</strong>
                            </span>
                            <span>
                              HSN: <strong>{p.hsn}</strong>
                            </span>
                            <span>
                              GST: <strong>{p.gstRate}%</strong>
                            </span>
                            <span>
                              Price:{" "}
                              <strong>₹{p.unitPrice.toLocaleString("en-IN")}</strong> /{" "}
                              {p.uom}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-2 text-center">
                          <p className="font-mono text-lg font-bold text-emerald-800 tabular-nums">
                            {p.stock.available}
                          </p>
                          <p className="text-xs font-medium text-emerald-700">
                            In Stock
                          </p>
                        </div>
                        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-center">
                          <p className="font-mono text-lg font-bold text-amber-800 tabular-nums">
                            {p.stock.reservedMechanic}
                          </p>
                          <p className="text-xs font-medium text-amber-700">
                            With Mechanic
                          </p>
                        </div>
                        <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-2 text-center">
                          <p className="font-mono text-lg font-bold text-blue-800 tabular-nums">
                            {p.stock.sold}
                          </p>
                          <p className="text-xs font-medium text-blue-700">
                            Sold
                          </p>
                        </div>
                      </div>

                      {((p.stock.pendingAck ?? 0) > 0 ||
                        p.stock.reservedOrder > 0 ||
                        p.stock.damaged > 0) && (
                        <div className="flex flex-wrap gap-2 font-mono text-xs text-zinc-600">
                          {(p.stock.pendingAck ?? 0) > 0 && (
                            <span className="rounded border border-orange-200 bg-orange-50 px-2 py-0.5 text-orange-800">
                              Waiting for mechanic: <strong>{p.stock.pendingAck}</strong>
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

                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                          Boxes in your warehouse ({p.boxes?.length ?? 0})
                        </p>
                        {!p.boxes || p.boxes.length === 0 ? (
                          <p className="rounded-lg border border-dashed border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-400">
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
                                  <p className="font-mono text-xs text-zinc-500">
                                    Available{" "}
                                    <strong className="text-emerald-700">
                                      {box.availableQty}
                                    </strong>{" "}
                                    • With mechanic{" "}
                                    <strong className="text-amber-700">
                                      {box.reservedMechanicQty}
                                    </strong>
                                    {box.soldQty > 0 && (
                                      <>
                                        {" "}
                                        • Sold{" "}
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

                      {p.description?.trim() && (
                        <div className="rounded-lg border border-zinc-200 bg-white p-2.5">
                          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                            Description
                          </p>
                          <p className="mt-1 whitespace-pre-line text-sm text-zinc-700">
                            {p.description}
                          </p>
                        </div>
                      )}

                      {specs.length > 0 && (
                        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
                          <table className="w-full text-xs">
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
          <Pagination
            page={pagination.page}
            pageSize={pagination.pageSize}
            total={pagination.total}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </>
      )}
    </div>
  );
}
