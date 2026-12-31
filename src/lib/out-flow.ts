"use client";

export type OutMode = "invoice" | "mechanic";

export interface OutCartItem {
  boxId: string;
  barcode: string;
  sku: string;
  title: string;
  imageDataUrl?: string | null;
  maxQty: number;
  qty: number;
}

export interface OutInvoice {
  refNo: string;
  partyName: string;
  date: string;
  warehouseCode?: string;
  items?: Array<{ sku: string; title: string; qty: number; unitPrice: number }>;
}

export interface OutFlowState {
  mode: OutMode;
  cart: OutCartItem[];
  invoice: OutInvoice | null;
  mechanicId: string;
  mechanicName: string;
  mechanicEmpCode: string;
  notes: string;
}

const STORAGE_KEY = "lisco_out_flow_v1";

export function emptyFlow(mode: OutMode): OutFlowState {
  return {
    mode,
    cart: [],
    invoice: null,
    mechanicId: "",
    mechanicName: "",
    mechanicEmpCode: "",
    notes: "",
  };
}

export function readOutFlow(mode: OutMode): OutFlowState {
  if (typeof window === "undefined") return emptyFlow(mode);
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyFlow(mode);
    const parsed = JSON.parse(raw) as Partial<OutFlowState>;
    if (parsed.mode !== mode) return emptyFlow(mode);
    return {
      ...emptyFlow(mode),
      ...parsed,
      cart: Array.isArray(parsed.cart) ? parsed.cart : [],
      invoice: parsed.invoice ?? null,
    };
  } catch {
    return emptyFlow(mode);
  }
}

export function writeOutFlow(state: OutFlowState) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function clearOutFlow() {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function cartQtyForSku(cart: OutCartItem[], sku: string): number {
  const target = sku.trim().toUpperCase();
  return cart
    .filter((c) => c.sku.trim().toUpperCase() === target)
    .reduce((sum, c) => sum + c.qty, 0);
}

export function invoiceAllowedQty(invoice: OutInvoice | null): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of invoice?.items ?? []) {
    const key = item.sku.trim().toUpperCase();
    map.set(key, (map.get(key) ?? 0) + item.qty);
  }
  return map;
}

export function addBoxToCart(
  cart: OutCartItem[],
  box: {
    id: string;
    barcode: string;
    availableQty: number;
    product: {
      sku: string;
      title: string;
      imageDataUrl?: string | null;
    };
  },
  limits?: Map<string, number>
): { cart: OutCartItem[]; ok: boolean; message: string } {
  const skuKey = box.product.sku.trim().toUpperCase();
  if (limits && limits.size > 0) {
    const maxAllowed = limits.get(skuKey);
    if (maxAllowed === undefined) {
      return {
        cart,
        ok: false,
        message: `${box.product.sku} is not on this invoice.`,
      };
    }
    if (cartQtyForSku(cart, box.product.sku) + 1 > maxAllowed) {
      return {
        cart,
        ok: false,
        message: `Invoice allows only ${maxAllowed} of ${box.product.sku}.`,
      };
    }
  }

  const idx = cart.findIndex((c) => c.boxId === box.id);
  if (idx >= 0) {
    const nextQty = Math.min(box.availableQty, cart[idx].qty + 1);
    return {
      cart: cart.map((c, i) => (i === idx ? { ...c, qty: nextQty } : c)),
      ok: true,
      message: `${box.product.sku} quantity: ${nextQty}`,
    };
  }

  return {
    cart: [
      ...cart,
      {
        boxId: box.id,
        barcode: box.barcode,
        sku: box.product.sku,
        title: box.product.title,
        imageDataUrl: box.product.imageDataUrl,
        maxQty: box.availableQty,
        qty: 1,
      },
    ],
    ok: true,
    message: `Added ${box.product.sku} (${box.barcode})`,
  };
}

export function updateCartQty(
  cart: OutCartItem[],
  boxId: string,
  qty: number,
  limits?: Map<string, number>
): { cart: OutCartItem[]; ok: boolean; message?: string } {
  const item = cart.find((c) => c.boxId === boxId);
  if (!item) return { cart, ok: false, message: "Box not found" };

  if (limits && limits.size > 0) {
    const maxAllowed = limits.get(item.sku.trim().toUpperCase());
    if (maxAllowed !== undefined) {
      const otherQty = cartQtyForSku(cart, item.sku) - item.qty;
      if (otherQty + qty > maxAllowed) {
        return {
          cart,
          ok: false,
          message: `Invoice allows only ${maxAllowed} of ${item.sku}.`,
        };
      }
    }
  }

  return {
    cart: cart.map((c) => (c.boxId === boxId ? { ...c, qty } : c)),
    ok: true,
  };
}
