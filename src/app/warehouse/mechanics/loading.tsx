export default function MechanicsLoading() {
  return (
    <div className="space-y-4" aria-label="Loading parts with mechanics">
      <div className="h-7 w-52 animate-pulse rounded bg-zinc-200" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-zinc-100" />
      <div className="h-11 w-full animate-pulse rounded-lg bg-zinc-100" />
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="h-40 animate-pulse rounded-xl border border-zinc-200 bg-white"
        />
      ))}
    </div>
  );
}
