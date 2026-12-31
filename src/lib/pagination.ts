export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function parsePagination(
  requestUrl: URL,
  defaults: { pageSize?: number; maxPageSize?: number } = {}
): { page: number; pageSize: number; skip: number; take: number } {
  const defaultSize = defaults.pageSize ?? 20;
  const maxSize = defaults.maxPageSize ?? 100;
  const rawPage = Number(requestUrl.searchParams.get("page") || 1);
  const rawSize = Number(requestUrl.searchParams.get("pageSize") || defaultSize);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize =
    Number.isFinite(rawSize) && rawSize >= 1
      ? Math.min(Math.floor(rawSize), maxSize)
      : defaultSize;
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function buildPaginationMeta(
  total: number,
  page: number,
  pageSize: number
): PaginationMeta {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return { page, pageSize, total, totalPages };
}

export function paginateArray<T>(
  items: T[],
  page: number,
  pageSize: number
): { items: T[]; pagination: PaginationMeta } {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    pagination: { page: safePage, pageSize, total, totalPages },
  };
}
