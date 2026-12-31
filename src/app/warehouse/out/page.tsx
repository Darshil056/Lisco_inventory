import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, FileText, Wrench } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";

export default async function WarehouseOutPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const params = await searchParams;
  if (params.mode === "mechanic") redirect("/warehouse/out/mechanic");
  if (params.mode === "invoice") redirect("/warehouse/out/invoice");

  return (
    <div className="space-y-5">
      <PageHeader
        title="Stock Out / Hand Over"
        subtitle="What do you want to do?"
        backHref="/warehouse"
      />

      <div className="space-y-3">
        <Link
          href="/warehouse/out/invoice"
          className="flex min-h-24 w-full items-center gap-4 rounded-2xl border border-blue-200 bg-white p-4 shadow-xs transition hover:border-blue-400 hover:bg-blue-50/40 active:scale-[0.99]"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white">
            <FileText className="h-6 w-6" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-bold text-zinc-950">
              Against Invoice
            </span>
            <span className="mt-0.5 block text-sm text-zinc-500">
              Customer order or mechanic bill
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-zinc-400" />
        </Link>

        <Link
          href="/warehouse/out/mechanic"
          className="flex min-h-24 w-full items-center gap-4 rounded-2xl border border-amber-200 bg-white p-4 shadow-xs transition hover:border-amber-400 hover:bg-amber-50/40 active:scale-[0.99]"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white">
            <Wrench className="h-6 w-6" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-bold text-zinc-950">
              Hand to Mechanic
            </span>
            <span className="mt-0.5 block text-sm text-zinc-500">
              Mechanic will confirm on their phone
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-zinc-400" />
        </Link>
      </div>
    </div>
  );
}
