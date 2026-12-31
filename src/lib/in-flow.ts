"use client";

import type {
  BoxRow,
  InvoiceOption,
  NewProductDraft,
} from "@/components/warehouse/in-stock-grid";

export interface InFlowState {
  invoice: InvoiceOption | null;
  rows: BoxRow[];
  newProducts: Record<string, NewProductDraft>;
}

const STORAGE_KEY = "lisco_in_flow_v2";

export function emptyInFlow(): InFlowState {
  return { invoice: null, rows: [], newProducts: {} };
}

export function readInFlow(): InFlowState {
  if (typeof window === "undefined") return emptyInFlow();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyInFlow();
    const parsed = JSON.parse(raw) as Partial<InFlowState>;
    return {
      invoice: parsed.invoice ?? null,
      rows: Array.isArray(parsed.rows) ? parsed.rows : [],
      newProducts: parsed.newProducts ?? {},
    };
  } catch {
    return emptyInFlow();
  }
}

export function writeInFlow(state: InFlowState) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function clearInFlow() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
