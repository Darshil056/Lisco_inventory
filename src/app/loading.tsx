export default function RootLoading() {
  return (
    <div className="mx-auto max-w-5xl p-6 space-y-4">
      <div className="h-8 w-64 animate-pulse rounded-md bg-zinc-200" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="h-24 animate-pulse rounded-lg border border-zinc-200 bg-white" />
        <div className="h-24 animate-pulse rounded-lg border border-zinc-200 bg-white" />
        <div className="h-24 animate-pulse rounded-lg border border-zinc-200 bg-white" />
      </div>
      <div className="h-64 animate-pulse rounded-lg border border-zinc-200 bg-white" />
    </div>
  );
}
