"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="rounded-lg border border-rose-200 bg-white p-6 space-y-3">
      <div className="flex items-center gap-2 text-rose-700">
        <AlertTriangle className="h-5 w-5" />
        <h2 className="text-base font-semibold">Operations View Error</h2>
      </div>
      <p className="text-sm text-zinc-600">{error.message}</p>
      <button
        type="button"
        onClick={reset}
        className="inline-flex min-h-10 items-center gap-2 rounded-md bg-blue-700 px-3.5 text-sm font-medium text-white hover:bg-blue-800"
      >
        <RefreshCw className="h-4 w-4" />
        Reload View
      </button>
    </div>
  );
}
