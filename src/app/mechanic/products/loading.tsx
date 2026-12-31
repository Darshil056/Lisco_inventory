export default function PartsWithMeLoading() {
  return (
    <div className="space-y-3" aria-label="Loading parts with me">
      <div className="h-7 w-40 animate-pulse rounded bg-zinc-200" />
      <div className="h-11 w-full animate-pulse rounded-lg bg-zinc-100" />
      <div className="h-24 animate-pulse rounded-xl border border-zinc-200 bg-white" />
      <div className="h-24 animate-pulse rounded-xl border border-zinc-200 bg-white" />
    </div>
  );
}
