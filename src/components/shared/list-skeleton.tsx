export function ListSkeleton({
  rows = 3,
  variant = "card",
}: {
  rows?: number;
  variant?: "card" | "row" | "grid";
}) {
  if (variant === "grid") {
    return (
      <div className="grid grid-cols-2 gap-2.5" aria-label="Loading">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="h-24 animate-pulse rounded-2xl border border-zinc-200 bg-white"
          />
        ))}
      </div>
    );
  }
  if (variant === "row") {
    return (
      <div className="space-y-2" aria-label="Loading">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="h-14 animate-pulse rounded-xl border border-zinc-200 bg-white"
          />
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-2.5" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-32 animate-pulse rounded-xl border border-zinc-200 bg-white"
        />
      ))}
    </div>
  );
}
