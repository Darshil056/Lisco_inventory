"use client";

import { useEffect, useState } from "react";
import { Package, RefreshCw, Search, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ListSkeleton } from "@/components/shared/list-skeleton";
import { usePaginatedList } from "@/hooks/use-paginated-list";

interface HeldProduct {
  productId: string;
  sku: string;
  title: string;
  imageDataUrl: string | null;
  description: string | null;
  totalQty: number;
}

interface ProductsResponse {
  myProducts: HeldProduct[];
  productsPagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export default function MechanicProductsPage() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const url = `/api/mechanic/drafts?ppage=${page}&ppageSize=${pageSize}&search=${encodeURIComponent(
    debouncedSearch
  )}`;
  const { data, loading, error, refresh } =
    usePaginatedList<ProductsResponse>(url);

  const products = data?.myProducts ?? [];
  const pagination = data?.productsPagination ?? {
    page,
    pageSize,
    total: 0,
    totalPages: 1,
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Parts with Me"
        subtitle="Parts confirmed and currently held by you."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refresh()}
            disabled={loading}
            className="h-10 shrink-0 gap-1.5"
          >
            <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            Refresh
          </Button>
        }
      />

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search part name or code"
          className="min-h-11 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 text-sm"
        />
      </div>

      {loading && products.length === 0 ? (
        <ListSkeleton rows={3} />
      ) : error ? (
        <EmptyState
          icon={<X className="h-5 w-5" />}
          title="Could not load your parts"
          description={error}
          action={
            <button
              type="button"
              onClick={() => void refresh()}
              className="min-h-11 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white"
            >
              Try again
            </button>
          }
        />
      ) : products.length === 0 ? (
        <EmptyState
          icon={<Package className="h-6 w-6" />}
          title={
            debouncedSearch ? "No parts match your search" : "No parts with you"
          }
          description={
            debouncedSearch
              ? "Try another part name or code."
              : "Parts you confirm on Received Parts will appear here."
          }
        />
      ) : (
        <>
          <div className="space-y-2.5">
            {products.map((item) => (
              <Card key={item.productId} className="border-zinc-200">
                <CardContent className="flex items-start gap-3 p-4">
                  {item.imageDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.imageDataUrl}
                      alt={item.title}
                      className="h-16 w-16 shrink-0 rounded-md border border-zinc-200 bg-white object-cover"
                    />
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md border border-zinc-200 bg-zinc-50 text-zinc-400">
                      <Package className="h-6 w-6" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="truncate text-base font-semibold text-zinc-950">
                      {item.title}
                    </p>
                    <p className="truncate font-mono text-xs text-zinc-500">
                      {item.sku}
                    </p>
                    {item.description && (
                      <p className="line-clamp-2 text-sm text-zinc-600">
                        {item.description}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 rounded-lg bg-blue-50 px-3 py-2 text-center ring-1 ring-blue-200">
                    <p className="text-xl font-bold leading-none tabular-nums text-blue-800">
                      {item.totalQty}
                    </p>
                    <p className="mt-1 text-xs font-medium text-blue-700">pcs</p>
                  </div>
                </CardContent>
              </Card>
            ))}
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
