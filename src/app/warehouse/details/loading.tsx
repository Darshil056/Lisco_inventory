export default function ProductsLoading() {
  return (
    <div className="space-y-4" aria-label="Loading products">
      <div className="h-7 w-36 animate-pulse rounded bg-zinc-200" />
      <div className="h-11 w-full animate-pulse rounded-lg bg-zinc-100" />
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="h-16 animate-pulse rounded-xl border border-zinc-200 bg-white"
        />
      ))}
    </div>
  );
}
