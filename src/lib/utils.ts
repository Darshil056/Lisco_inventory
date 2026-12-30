import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatInr(value: number | string): string {
  const num = typeof value === "string" ? Number(value) : value;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
}

/**
 * Extracts and normalizes an immutable Box Barcode (e.g. BX-2026-00001)
 * from either a raw scanned ID or a full QR app link (?barcode=BX-...).
 */
export function extractBoxBarcode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  if (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.includes("barcode=") ||
    trimmed.startsWith("/")
  ) {
    try {
      const parsed = new URL(trimmed, "http://localhost");
      const param = parsed.searchParams.get("barcode");
      if (param && param.trim()) {
        return param.trim().toUpperCase();
      }
    } catch {
      const match = trimmed.match(/[?&]barcode=([^&#]+)/i);
      if (match?.[1]) {
        return decodeURIComponent(match[1]).trim().toUpperCase();
      }
    }
    const bxMatch = trimmed.match(/\b(BX-\d{4}-\d+)\b/i);
    if (bxMatch?.[1]) {
      return bxMatch[1].toUpperCase();
    }
  }

  return trimmed.toUpperCase();
}
