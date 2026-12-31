"use client";

import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Package,
  Plus,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import { Pagination } from "@/components/ui/pagination";
import { ListSkeleton } from "@/components/shared/list-skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { usePaginatedList } from "@/hooks/use-paginated-list";
import { cn } from "@/lib/utils";

export interface StockBox {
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

interface StockResponse {
  boxes: StockBox[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export function OutBoxPicker({
  invoiceRef,
  selectedQtyByBoxId,
  onAddBox,
}: {
  invoiceRef?: string | null;
  selectedQtyByBoxId: Record<string, number>;
  onAddBox: (box: StockBox) => void;
}) {
  const [code, setCode] = useState("");
  const [resolving, setResolving] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [listOpen, setListOpen] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const listUrl = listOpen
    ? `/api/warehouse/out?page=${page}&pageSize=${pageSize}&search=${encodeURIComponent(
        debouncedSearch
      )}${invoiceRef ? `&invoiceRef=${encodeURIComponent(invoiceRef)}` : ""}`
    : null;
  const { data, loading, error, refresh } = usePaginatedList<StockResponse>(listUrl);

  const boxes = data?.boxes ?? [];
  const pagination = data?.pagination ?? {
    page,
    pageSize,
    total: 0,
    totalPages: 1,
  };

  async function resolveCode(rawCode: string) {
    const target = rawCode.trim().toUpperCase();
    if (!target) return;
    setResolving(true);
    try {
      const params = new URLSearchParams({
        search: target,
        page: "1",
        pageSize: "50",
      });
      if (invoiceRef) params.set("invoiceRef", invoiceRef);
      const res = await fetch(`/api/warehouse/out?${params.toString()}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as { boxes?: StockBox[]; error?: string };
      if (!res.ok) throw new Error(json.error || "Could not check that code");

      const matches = (json.boxes ?? []).filter(
        (b) =>
          b.barcode.toUpperCase() === target ||
          b.product.sku.toUpperCase() === target
      );
      const exactBox = matches.find((b) => b.barcode.toUpperCase() === target);
      const match =
        exactBox ??
        matches.find(
          (b) => (selectedQtyByBoxId[b.id] ?? 0) < b.availableQty
        ) ??
        matches[0];

      if (!match) {
        toast.error(
          `Box or product "${target}" is not available${
            invoiceRef ? " for this invoice" : ""
          }.`
        );
        return;
      }
      onAddBox(match);
      setCode("");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not check that code"
      );
    } finally {
      setResolving(false);
    }
  }

  function toggleListView() {
    if (listOpen) {
      setListOpen(false);
      return;
    }
    setSearch("");
    setDebouncedSearch("");
    setPage(1);
    setListOpen(true);
  }

  return (
    <div className="space-y-3">
      {/* Top action: Scan barcode / QR */}
      <BarcodeScanner
        showManualInput={false}
        continuous
        autoFocus={false}
        loading={resolving}
        buttonLabel="Add"
        placeholder="Scan box code"
        onScan={(scanned) => void resolveCode(scanned)}
      />

      {/* Option 1: Enter unique code */}
      <div className="space-y-2 rounded-xl border border-zinc-200 bg-white p-3">
        <p className="text-sm font-bold text-zinc-900">
          1. Enter unique box code
        </p>
        <p className="text-xs text-zinc-500">
          Type box barcode (BX-...) or product code and press Add.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void resolveCode(code);
          }}
          className="flex gap-2"
        >
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="e.g. BX-2026-00001"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 font-mono text-sm uppercase"
          />
          <button
            type="submit"
            disabled={resolving || !code.trim()}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {resolving ? "..." : "Add"}
          </button>
        </form>
      </div>

      {/* Option 2: Select from available list -> expands inline below */}
      <div className="space-y-2 rounded-xl border border-zinc-200 bg-white p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-zinc-900">
              2. Select from available list
            </p>
            <p className="text-xs text-zinc-500">
              Search product name, code or box ID.
            </p>
          </div>
          <button
            type="button"
            onClick={toggleListView}
            aria-expanded={listOpen}
            aria-controls="available-box-list"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-sm font-semibold text-white hover:bg-blue-800"
          >
            <Package className="h-4 w-4" />
            {listOpen ? "Hide" : "View"}
            {listOpen ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {listOpen && (
        <div
          id="available-box-list"
          className="space-y-3 rounded-xl border border-zinc-200 bg-white p-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-zinc-950">
                Available boxes
              </h2>
              <p className="text-xs text-zinc-500">
                {pagination.total} box{pagination.total === 1 ? "" : "es"} available
              </p>
            </div>
            <button
              type="button"
              onClick={() => setListOpen(false)}
              aria-label="Close available list"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product, code or BX-..."
              className="min-h-11 w-full rounded-lg border border-zinc-300 bg-zinc-50 pl-9 pr-3 text-base outline-none focus:border-blue-600 focus:bg-white"
            />
          </div>

          <div className="space-y-2">
            {loading && boxes.length === 0 ? (
              <ListSkeleton rows={4} variant="row" />
            ) : error ? (
              <EmptyState
                icon={<X className="h-5 w-5" />}
                title="Could not load stock"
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
            ) : boxes.length === 0 ? (
              <EmptyState
                icon={<Package className="h-5 w-5" />}
                title={
                  debouncedSearch ? "No matching boxes" : "No stock available"
                }
                description={
                  debouncedSearch
                    ? "Try a different product name, code or box ID."
                    : "Nothing is available in your warehouse for this selection."
                }
              />
            ) : (
              boxes.map((box) => {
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
                      <p className="truncate text-sm font-semibold text-zinc-950">
                        {box.product.title}
                      </p>
                      <p className="truncate font-mono text-xs font-bold text-blue-700">
                        {box.product.sku}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-medium text-zinc-700">
                          {box.barcode}
                        </span>
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-200">
                          Available: {box.availableQty}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={maxed}
                      onClick={() => onAddBox(box)}
                      className={cn(
                        "inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition disabled:opacity-50",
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

          {boxes.length > 0 && (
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
          )}
        </div>
      )}
    </div>
  );
}
