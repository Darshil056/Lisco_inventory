export default function WarehouseLoading() {
  return (
    <div className="space-y-4 animate-pulse pt-1" aria-label="Loading page">
      <div className="space-y-1.5">
        <div className="h-6 w-40 rounded-md bg-zinc-200" />
        <div className="h-3 w-64 rounded-md bg-zinc-100" />
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <div className="h-24 rounded-2xl border border-zinc-200 bg-white" />
        <div className="h-24 rounded-2xl border border-zinc-200 bg-white" />
      </div>
      <div className="space-y-2.5">
        <div className="h-16 rounded-2xl border border-zinc-200 bg-white" />
        <div className="h-16 rounded-2xl border border-zinc-200 bg-white" />
        <div className="h-16 rounded-2xl border border-zinc-200 bg-white" />
      </div>
    </div>
  );
}
