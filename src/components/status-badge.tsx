import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<string, string> = {
  AVAILABLE: "bg-emerald-50 text-emerald-800 border-emerald-200",
  ACTIVE: "bg-emerald-50 text-emerald-800 border-emerald-200",
  SYNCED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  RECEIVED: "bg-indigo-50 text-indigo-800 border-indigo-200",
  RESERVED_MECHANIC: "bg-amber-50 text-amber-800 border-amber-200",
  PENDING: "bg-amber-50 text-amber-800 border-amber-200",
  OPEN: "bg-amber-50 text-amber-800 border-amber-200",
  IN_PROGRESS: "bg-amber-50 text-amber-800 border-amber-200",
  PENDING_RECONCILIATION: "bg-amber-50 text-amber-800 border-amber-200",
  RETRYING: "bg-amber-50 text-amber-800 border-amber-200",
  ISSUED: "bg-amber-50 text-amber-800 border-amber-200",
  RESERVED_ORDER: "bg-sky-50 text-sky-800 border-sky-200",
  RESERVED: "bg-sky-50 text-sky-800 border-sky-200",
  PACKED: "bg-sky-50 text-sky-800 border-sky-200",
  DISPATCHED: "bg-sky-50 text-sky-800 border-sky-200",
  IN_TRANSIT: "bg-violet-50 text-violet-800 border-violet-200",
  SOLD: "bg-indigo-50 text-indigo-800 border-indigo-200",
  INVOICED: "bg-indigo-50 text-indigo-800 border-indigo-200",
  CLOSED: "bg-indigo-50 text-indigo-800 border-indigo-200",
  RECONCILED: "bg-indigo-50 text-indigo-800 border-indigo-200",
  DELIVERED: "bg-indigo-50 text-indigo-800 border-indigo-200",
  DAMAGED: "bg-rose-50 text-rose-800 border-rose-200",
  FAILED: "bg-rose-50 text-rose-800 border-rose-200",
  REJECTED: "bg-rose-50 text-rose-800 border-rose-200",
  EMPTY: "bg-zinc-100 text-zinc-600 border-zinc-300",
  CANCELLED: "bg-zinc-100 text-zinc-600 border-zinc-300",
  SKIPPED: "bg-zinc-100 text-zinc-600 border-zinc-300",
};

const FRIENDLY_LABELS: Record<string, string> = {
  AVAILABLE: "In Stock",
  ACTIVE: "In Stock",
  RESERVED_MECHANIC: "With Mechanic",
  RESERVED_ORDER: "Reserved",
  PENDING_RECONCILIATION: "Pending Return",
  RECONCILED: "Completed",
  IN_TRANSIT: "In Transit",
  IN_PROGRESS: "In Progress",
  SUPER_ADMIN: "Super Admin",
  WAREHOUSE_MANAGER: "Warehouse Manager",
  INVENTORY_OPERATOR: "Warehouse Operator",
  MECHANIC: "Mechanic",
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: string;
  label?: string;
  className?: string;
}) {
  const normalized = status.trim().toUpperCase();
  const palette =
    STATUS_STYLES[normalized] ?? "bg-zinc-100 text-zinc-700 border-zinc-200";

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase whitespace-nowrap",
        palette,
        className
      )}
    >
      {label ?? FRIENDLY_LABELS[normalized] ?? normalized.replace(/_/g, " ")}
    </span>
  );
}
