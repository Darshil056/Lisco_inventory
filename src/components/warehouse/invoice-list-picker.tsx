"use client";

import { FileText, RefreshCw, Search, X } from "lucide-react";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState } from "@/components/shared/empty-state";
import { ListSkeleton } from "@/components/shared/list-skeleton";
import { cn } from "@/lib/utils";
import type { OutInvoice } from "@/lib/out-flow";

export function InvoiceListPicker({
  search,
  onSearch,
  loading,
  error,
  invoices,
  pagination,
  onPage,
  onPageSize,
  onPick,
  onRefresh,
}: {
  search: string;
  onSearch: (v: string) => void;
  loading: boolean;
  error: string | null;
  invoices: OutInvoice[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
  onPick: (inv: OutInvoice) => void;
  onRefresh: () => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search invoice no, customer or product"
            className="min-h-11 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={onRefresh}
          aria-label="Refresh invoices"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-zinc-300 bg-white text-zinc-700"
        >
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
        </button>
      </div>

      {loading && invoices.length === 0 ? (
        <ListSkeleton rows={3} variant="row" />
      ) : error ? (
        <EmptyState
          icon={<X className="h-5 w-5" />}
          title="Could not load invoices"
          description={error}
          action={
            <button
              type="button"
              onClick={onRefresh}
              className="min-h-10 rounded-lg bg-blue-700 px-3 text-sm font-semibold text-white"
            >
              Try again
            </button>
          }
        />
      ) : invoices.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title={search ? "No invoices match" : "No invoices waiting"}
          description={
            search
              ? "Try another invoice number or customer name."
              : "Verified sales invoices and final mechanic bills will appear here."
          }
        />
      ) : (
        <div className="space-y-2">
          {invoices.map((inv) => (
            <button
              key={inv.refNo}
              type="button"
              onClick={() => onPick(inv)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-3 text-left transition hover:border-blue-300 hover:bg-blue-50/40"
            >
              <div className="min-w-0">
                <p className="font-mono text-sm font-bold text-blue-700">
                  {inv.refNo}
                </p>
                <p className="truncate text-sm font-medium text-zinc-900">
                  {inv.partyName}
                </p>
                <p className="text-xs text-zinc-500">
                  {inv.date}
                  {inv.items?.length
                    ? ` • ${inv.items.length} product${inv.items.length === 1 ? "" : "s"}`
                    : ""}
                </p>
              </div>
              <span className="shrink-0 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white">
                Choose
              </span>
            </button>
          ))}
          <Pagination
            page={pagination.page}
            pageSize={pagination.pageSize}
            total={pagination.total}
            totalPages={pagination.totalPages}
            onPageChange={onPage}
            onPageSizeChange={onPageSize}
          />
        </div>
      )}
    </div>
  );
}
