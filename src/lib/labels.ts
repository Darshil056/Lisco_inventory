/**
 * Central dictionary of plain-English labels.
 * Keep all user-facing status/action words here so translations
 * (Gujarati/Hindi) can be added later without touching screens.
 */
export const STATUS_LABELS: Record<string, string> = {
  AVAILABLE: "In Stock",
  ACTIVE: "In Stock",
  SYNCED: "Synced",
  RECEIVED: "Received",
  RESERVED_MECHANIC: "With Mechanic",
  RESERVED_ORDER: "Reserved",
  PENDING: "Waiting",
  OPEN: "Open",
  IN_PROGRESS: "In Progress",
  PENDING_RECONCILIATION: "Pending Return",
  RETRYING: "Retrying",
  ISSUED: "Issued",
  PACKED: "Packed",
  DISPATCHED: "Dispatched",
  IN_TRANSIT: "In Transit",
  SOLD: "Sold",
  CLOSED: "Closed",
  RECONCILED: "Completed",
  DELIVERED: "Delivered",
  DAMAGED: "Damaged",
  FAILED: "Failed",
  REJECTED: "Rejected",
  EMPTY: "Empty",
  CANCELLED: "Cancelled",
  SKIPPED: "Skipped",
  // Mechanic handover draft statuses
  PENDING_ACK: "Waiting for mechanic",
  RESERVED: "With mechanic",
  INVOICED: "Ready to dispatch",
  DISPUTED: "Problem reported",
  // Roles
  SUPER_ADMIN: "Super Admin",
  WAREHOUSE_MANAGER: "Warehouse Manager",
  INVENTORY_OPERATOR: "Warehouse Operator",
  MECHANIC: "Mechanic",
};

export const STATUS_TONES: Record<
  string,
  "green" | "amber" | "blue" | "indigo" | "rose" | "zinc"
> = {
  AVAILABLE: "green",
  ACTIVE: "green",
  SYNCED: "green",
  RECEIVED: "green",
  PENDING: "amber",
  OPEN: "amber",
  IN_PROGRESS: "amber",
  PENDING_RECONCILIATION: "amber",
  RETRYING: "amber",
  ISSUED: "amber",
  RESERVED_MECHANIC: "amber",
  PENDING_ACK: "amber",
  DISPUTED: "rose",
  PACKED: "blue",
  DISPATCHED: "blue",
  IN_TRANSIT: "blue",
  RESERVED_ORDER: "blue",
  RESERVED: "blue",
  SOLD: "indigo",
  INVOICED: "indigo",
  CLOSED: "indigo",
  RECONCILED: "indigo",
  DELIVERED: "indigo",
  DAMAGED: "rose",
  FAILED: "rose",
  REJECTED: "rose",
  EMPTY: "zinc",
  CANCELLED: "zinc",
  SKIPPED: "zinc",
};

export function statusLabel(status?: string | null): string {
  if (!status) return "";
  const key = status.trim().toUpperCase();
  return STATUS_LABELS[key] ?? key.replace(/_/g, " ").toLowerCase();
}

export const QUICK_ISSUE_REASONS = [
  "Fewer items",
  "Wrong item",
  "Damaged item",
  "Other",
] as const;
