"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const DEFAULT_META: PaginationMeta = {
  page: 1,
  pageSize: 20,
  total: 0,
  totalPages: 1,
};

/**
 * Fetches a paginated JSON endpoint and exposes loading/error/refresh state.
 * `url` should already include page/pageSize/other query params.
 */
export function usePaginatedList<T>(
  url: string | null,
  options: { initialData?: T; keepPrevious?: boolean } = {}
) {
  const { initialData, keepPrevious = true } = options;
  const [data, setData] = useState<T | undefined>(initialData);
  const [pagination, setPagination] = useState<PaginationMeta>(DEFAULT_META);
  const [loading, setLoading] = useState(Boolean(url));
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!url) return;
      const id = ++requestId.current;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(url, { cache: "no-store", signal });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || "Could not load data");
        if (id !== requestId.current) return;
        setData(json as T);
        if (json.pagination) setPagination(json.pagination as PaginationMeta);
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        if (id !== requestId.current) return;
        setError(err instanceof Error ? err.message : "Could not load data");
        if (!keepPrevious) setData(undefined);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [url, keepPrevious]
  );

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [url, load]);

  return {
    data,
    pagination,
    loading,
    error,
    refresh: () => load(),
    setData,
  };
}
