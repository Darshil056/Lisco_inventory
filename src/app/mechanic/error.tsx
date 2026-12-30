"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";

export default function MechanicError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="rounded-lg border border-rose-200 bg-white p-5 space-y-3">
      <div className="flex items-center gap-2 text-rose-700">
        <AlertTriangle className="h-5 w-5" />
        <h2 className="text-sm font-semibold">Unable to load mechanic view</h2>
      </div>
      <p className="text-xs text-zinc-600">{error.message}</p>
      <button
        type="button"
        onClick={reset}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-blue-700 text-sm font-medium text-white"
      >
        <RefreshCw className="h-4 w-4" />
        Retry
      </button>
    </div>
  );
}
