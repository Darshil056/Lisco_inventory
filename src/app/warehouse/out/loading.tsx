export default function StockOutLoading() {
  return (
    <div className="space-y-4" aria-label="Loading Stock Out">
      <div className="h-7 w-56 animate-pulse rounded bg-zinc-200" />
      <div className="h-11 w-full animate-pulse rounded-xl bg-zinc-100" />
      <div className="grid grid-cols-2 gap-2">
        <div className="h-16 animate-pulse rounded-xl border border-zinc-200 bg-white" />
        <div className="h-16 animate-pulse rounded-xl border border-zinc-200 bg-white" />
      </div>
      <div className="h-40 animate-pulse rounded-xl border border-zinc-200 bg-white" />
      <div className="h-40 animate-pulse rounded-xl border border-zinc-200 bg-white" />
    </div>
  );
}
