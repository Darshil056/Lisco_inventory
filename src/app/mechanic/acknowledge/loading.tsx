export default function ReceivedPartsLoading() {
  return (
    <div className="space-y-3" aria-label="Loading received parts">
      <div className="h-7 w-44 animate-pulse rounded bg-zinc-200" />
      <div className="h-44 animate-pulse rounded-xl border border-zinc-200 bg-white" />
      <div className="h-44 animate-pulse rounded-xl border border-zinc-200 bg-white" />
    </div>
  );
}
