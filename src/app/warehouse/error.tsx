"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";

export default function WarehouseError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <div className="w-full max-w-md space-y-4 rounded-xl border border-rose-200 bg-white p-5">
        <div className="flex items-center gap-3 text-rose-700">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <h2 className="text-base font-semibold">Something went wrong</h2>
        </div>
        <p className="text-sm text-zinc-600">
          {error.message || "Could not load this screen."}
        </p>
        <button
          type="button"
          onClick={reset}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800"
        >
          <RefreshCw className="h-4 w-4" />
          Try again
        </button>
      </div>
    </div>
  );
}
