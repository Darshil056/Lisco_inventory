"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  FileText,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ListSkeleton } from "@/components/shared/list-skeleton";
import { StepIndicator } from "@/components/shared/step-indicator";
import {
  InvoiceOption,
  createEmptyBoxRow,
} from "@/components/warehouse/in-stock-grid";
import { usePaginatedList } from "@/hooks/use-paginated-list";
import { readInFlow, writeInFlow } from "@/lib/in-flow";
import { cn } from "@/lib/utils";

interface InvoicesResponse {
  invoices: InvoiceOption[];
  source: "EXTERNAL_API" | "MOCK";
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export default function WarehouseInPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const invoicesUrl = `/api/external/invoices?type=PURCHASE&page=${page}&pageSize=${pageSize}&search=${encodeURIComponent(
    debouncedSearch
  )}`;
  const { data, loading, error, refresh } =
    usePaginatedList<InvoicesResponse>(invoicesUrl);

  const invoices = data?.invoices ?? [];
  const pagination = data?.pagination ?? {
    page,
    pageSize,
    total: 0,
    totalPages: 1,
  };
  const source = data?.source ?? "MOCK";

  function chooseInvoice(inv: InvoiceOption) {
    const existing = readInFlow();
    if (existing.invoice?.refNo === inv.refNo && existing.rows.length > 0) {
      writeInFlow(existing);
    } else {
      writeInFlow({
        invoice: inv,
        rows: [createEmptyBoxRow()],
        newProducts: {},
      });
    }
    router.push("/warehouse/in/boxes");
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Stock In"
        subtitle="Choose the purchase bill to receive."
        backHref="/warehouse"
      />

      <StepIndicator
        steps={["Choose bill", "Add boxes", "Review & receive"]}
        current={0}
      />

      <Card className="gap-3 py-4">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="h-4 w-4 text-emerald-700" />
            Choose Purchase Bill
            <span className="ml-auto rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600">
              {source === "MOCK" ? "Demo data" : "Live"}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 px-4">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search bill no, supplier or product"
                className="min-h-11 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => void refresh()}
              aria-label="Refresh bills"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-zinc-300 bg-white text-zinc-700"
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            </button>
          </div>

          {loading && invoices.length === 0 ? (
            <ListSkeleton rows={3} />
          ) : error ? (
            <EmptyState
              icon={<X className="h-5 w-5" />}
              title="Could not load purchase bills"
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
          ) : invoices.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-5 w-5" />}
              title={
                debouncedSearch
                  ? "No bills match your search"
                  : "No pending purchase bills"
              }
              description={
                debouncedSearch
                  ? "Try a different bill number, supplier or product."
                  : "Every purchase bill for your warehouse has already been received."
              }
            />
          ) : (
            <div className="space-y-2">
              {invoices.map((inv) => {
                const qty = inv.items.reduce((s, i) => s + i.qty, 0);
                return (
                  <button
                    key={inv.refNo}
                    type="button"
                    onClick={() => chooseInvoice(inv)}
                    className="flex w-full items-start justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-3 text-left transition hover:border-emerald-300 hover:bg-emerald-50/40"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-bold text-blue-700">
                        {inv.refNo}
                      </p>
                      <p className="truncate text-sm font-medium text-zinc-900">
                        {inv.partyName}
                      </p>
                      <p className="text-xs text-zinc-500">
                        {inv.date} • {inv.items.length} product
                        {inv.items.length === 1 ? "" : "s"} • {qty} units
                      </p>
                    </div>
                    <span className="shrink-0 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">
                      Choose
                    </span>
                  </button>
                );
              })}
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
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
