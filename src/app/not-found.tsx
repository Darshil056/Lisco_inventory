import Link from "next/link";
import { PackageX } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center p-6">
      <div className="w-full max-w-md rounded-lg border border-zinc-200 bg-white p-6 text-center space-y-4">
        <PackageX className="mx-auto h-10 w-10 text-zinc-400" />
        <div className="space-y-1">
          <h1 className="text-lg font-semibold text-zinc-900">Page Not Found</h1>
          <p className="text-sm text-zinc-600">
            The requested Lisco CRM route does not exist or has moved.
          </p>
        </div>
        <Link
          href="/login"
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
        >
          Return to Login
        </Link>
      </div>
    </div>
  );
}
