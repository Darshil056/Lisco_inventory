export default function StockInLoading() {
  return (
    <div className="space-y-4" aria-label="Loading Stock In">
      <div className="h-7 w-36 animate-pulse rounded bg-zinc-200" />
      <div className="h-11 w-full animate-pulse rounded-xl bg-zinc-100" />
      <div className="h-14 w-full animate-pulse rounded-xl border border-zinc-200 bg-white" />
      <div className="h-80 w-full animate-pulse rounded-xl border border-zinc-200 bg-white" />
    </div>
  );
}
