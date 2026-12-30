export default function AdminLoading() {
  return (
    <div className="space-y-4">
      <div className="h-8 w-56 animate-pulse rounded bg-zinc-200" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="h-24 animate-pulse rounded-lg border border-zinc-200 bg-white" />
        <div className="h-24 animate-pulse rounded-lg border border-zinc-200 bg-white" />
        <div className="h-24 animate-pulse rounded-lg border border-zinc-200 bg-white" />
        <div className="h-24 animate-pulse rounded-lg border border-zinc-200 bg-white" />
      </div>
      <div className="h-72 animate-pulse rounded-lg border border-zinc-200 bg-white" />
    </div>
  );
}
