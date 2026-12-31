"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, CheckCircle2, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import { StockPickerSheet } from "@/components/warehouse/stock-picker-sheet";
import { QtyStepper } from "@/components/ui/qty-stepper";

interface BoxOpt {
  id: string;
  barcode: string;
  availableQty: number;
  warehouse: { code: string };
  product: {
    id: string;
    sku: string;
    title: string;
    imageDataUrl?: string | null;
    description?: string | null;
  };
}

interface CartItem {
  boxId: string;
  barcode: string;
  sku: string;
  title: string;
  imageDataUrl?: string | null;
  maxQty: number;
  qty: number;
}

interface ExternalInvoice {
  refNo: string;
  partyName: string;
  date: string;
  items?: Array<{ sku: string; title: string; qty: number; unitPrice: number }>;
}

export default function WarehouseOutPage() {
  const [boxes, setBoxes] = useState<BoxOpt[]>([]);
  const [invoices, setInvoices] = useState<ExternalInvoice[]>([]);
  const [source, setSource] = useState<"EXTERNAL_API" | "MOCK">("MOCK");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedRef, setSelectedRef] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [boxRes, invRes] = await Promise.all([
        fetch("/api/warehouse/out", { cache: "no-store" }),
        fetch("/api/external/invoices?type=SALES", { cache: "no-store" }),
      ]);
      const boxJson = await boxRes.json();
      const invJson = await invRes.json();
      if (boxRes.ok) setBoxes(boxJson.boxes || []);
      if (invRes.ok) {
        setInvoices(invJson.invoices || []);
        setSource(invJson.source || "MOCK");
      }
    } catch {
      toast.error("Failed to load stock or invoices");
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeInvoice = invoices.find((i) => i.refNo === selectedRef) ?? null;

  const allowedQtyBySku = new Map<string, number>();
  for (const invItem of activeInvoice?.items ?? []) {
    const key = invItem.sku.trim().toUpperCase();
    allowedQtyBySku.set(key, (allowedQtyBySku.get(key) ?? 0) + invItem.qty);
  }

  function getCartQtyForSku(sku: string, list = cart) {
    const target = sku.trim().toUpperCase();
    return list
      .filter((c) => c.sku.trim().toUpperCase() === target)
      .reduce((sum, c) => sum + c.qty, 0);
  }

  const visibleBoxes =
    allowedQtyBySku.size > 0
      ? boxes.filter((b) =>
          allowedQtyBySku.has(b.product.sku.trim().toUpperCase())
        )
      : boxes;

  const hasOverLimit =
    allowedQtyBySku.size > 0 &&
    cart.some((c) => {
      const sku = c.sku.trim().toUpperCase();
      const maxAllowed = allowedQtyBySku.get(sku);
      if (maxAllowed === undefined) return true;
      return getCartQtyForSku(sku) > maxAllowed;
    });

  function addBoxToCart(box: BoxOpt) {
    const skuKey = box.product.sku.trim().toUpperCase();
    const maxAllowed = allowedQtyBySku.get(skuKey);
    if (allowedQtyBySku.size > 0) {
      if (maxAllowed === undefined) {
        toast.error(
          `${box.product.sku} is not in invoice ${activeInvoice?.refNo}. Cannot add extra product.`
        );
        return;
      }
      if (getCartQtyForSku(skuKey) + 1 > maxAllowed) {
        toast.error(
          `Invoice ${activeInvoice?.refNo} only allows ${maxAllowed} of ${box.product.sku}.`
        );
        return;
      }
    }

    setCart((prev) => {
      const idx = prev.findIndex((c) => c.boxId === box.id);
      if (idx >= 0) {
        const nextQty = Math.min(box.availableQty, prev[idx].qty + 1);
        toast.success(`Updated ${box.product.sku} qty to ${nextQty}`);
        return prev.map((c, i) => (i === idx ? { ...c, qty: nextQty } : c));
      }
      toast.success(`Added ${box.product.sku} (${box.barcode})`);
      return [
        ...prev,
        {
          boxId: box.id,
          barcode: box.barcode,
          sku: box.product.sku,
          title: box.product.title,
          imageDataUrl: box.product.imageDataUrl,
          maxQty: box.availableQty,
          qty: 1,
        },
      ];
    });
  }

  function handleScan(rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    const match = boxes.find(
      (b) => b.barcode.toUpperCase() === code || b.product.sku.toUpperCase() === code
    );
    if (!match) {
      toast.error(`Box or product "${code}" not available in your warehouse`);
      return;
    }
    addBoxToCart(match);
  }

  async function handleConfirmOut(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0) {
      toast.error("Scan or add at least one product first");
      return;
    }
    if (!selectedRef.trim()) {
      toast.error("Select an Order ID / Invoice from the Dashboard API");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/warehouse/out", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceRef: selectedRef.trim(),
          items: cart.map((c) => ({ boxId: c.boxId, qty: c.qty })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Product OUT failed");
      toast.success(
        `Dispatched ${json.items.length} item(s) for ${json.invoiceRef} & updated Medusa!`
      );
      setCart([]);
      setSelectedRef("");
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link
          href="/warehouse"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700"
          aria-label="Back to Home"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-lg font-bold text-zinc-950">Product OUT</h1>
          <p className="text-[11px] text-zinc-500">
            Strictly against verified Order / Invoice ({source === "MOCK" ? "Mock API" : "Live API"})
          </p>
        </div>
      </div>

      {/* Step 1: Scan QR/Barcode */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">
            1. Scan Product QR / Barcode
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <BarcodeScanner
            continuous
            autoFocus={false}
            buttonLabel="Add"
            placeholder="Scan BX-... or product code"
            onScan={handleScan}
          />
          <StockPickerSheet
            boxes={visibleBoxes}
            selectedQtyByBoxId={Object.fromEntries(cart.map((c) => [c.boxId, c.qty]))}
            onAddBox={(box) => addBoxToCart(box as BoxOpt)}
            title={
              activeInvoice
                ? `Stock for ${activeInvoice.refNo}`
                : "Pick Available Stock for OUT"
            }
          />
        </CardContent>
      </Card>

      {/* Step 2: Scanned List */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">
            2. Scanned Out List ({cart.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {cart.length === 0 ? (
            <p className="py-4 text-center text-xs text-zinc-500">
              No products scanned yet. Scan a box QR above to add it here.
            </p>
          ) : (
            cart.map((item) => (
              <div
                key={item.boxId}
                className="flex items-center gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5"
              >
                {item.imageDataUrl && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={item.imageDataUrl}
                    alt={item.title}
                    className="h-10 w-10 shrink-0 rounded border border-zinc-200 bg-white object-contain"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-xs font-bold text-zinc-900">
                    {item.sku}
                  </p>
                  <p className="truncate text-[11px] text-zinc-600">
                    {item.barcode} • max {item.maxQty}
                  </p>
                </div>
                <QtyStepper
                  value={item.qty}
                  min={1}
                  max={(() => {
                    const skuKey = item.sku.trim().toUpperCase();
                    const maxAllowed = allowedQtyBySku.get(skuKey);
                    if (maxAllowed === undefined) return item.maxQty;
                    const otherQty = getCartQtyForSku(skuKey) - item.qty;
                    return Math.max(1, Math.min(item.maxQty, maxAllowed - otherQty));
                  })()}
                  ariaLabel={`Quantity for ${item.sku}`}
                  onChange={(q) => {
                    const skuKey = item.sku.trim().toUpperCase();
                    const maxAllowed = allowedQtyBySku.get(skuKey);
                    if (maxAllowed !== undefined) {
                      const otherQty = getCartQtyForSku(skuKey) - item.qty;
                      if (otherQty + q > maxAllowed) {
                        toast.error(
                          `Invoice ${activeInvoice?.refNo} only allows ${maxAllowed} of ${item.sku}.`
                        );
                        return;
                      }
                    }
                    setCart((prev) =>
                      prev.map((c) =>
                        c.boxId === item.boxId ? { ...c, qty: q } : c
                      )
                    );
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    setCart((prev) => prev.filter((c) => c.boxId !== item.boxId))
                  }
                  aria-label={`Remove ${item.sku}`}
                  className="flex h-9 w-8 shrink-0 items-center justify-center rounded border border-rose-200 bg-white text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Step 3: Select Verified Order / Invoice */}
      <form onSubmit={handleConfirmOut}>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">
              3. Select Order ID / Invoice
            </CardTitle>
            <p className="text-[11px] text-zinc-500">
              Medusa inventory is updated only when this invoice is verified from the Dashboard API.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            <select
              required
              value={selectedRef}
              onChange={(e) => {
                const nextRef = e.target.value;
                setSelectedRef(nextRef);
                const nextInv = invoices.find((i) => i.refNo === nextRef);
                if (nextInv?.items && nextInv.items.length > 0 && cart.length > 0) {
                  const allowed = new Set(
                    nextInv.items.map((it) => it.sku.trim().toUpperCase())
                  );
                  const kept = cart.filter((c) =>
                    allowed.has(c.sku.trim().toUpperCase())
                  );
                  if (kept.length < cart.length) {
                    toast.warning(
                      `Removed ${cart.length - kept.length} item(s) not in invoice ${nextInv.refNo}.`
                    );
                    setCart(kept);
                  }
                }
              }}
              aria-label="Select Order or Invoice"
              className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
            >
              <option value="">Select Order ID / Invoice...</option>
              {invoices.map((inv) => (
                <option key={inv.refNo} value={inv.refNo}>
                  {inv.refNo} — {inv.partyName}
                </option>
              ))}
            </select>

            {activeInvoice?.items && activeInvoice.items.length > 0 && (
              <div className="space-y-1 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-[11px]">
                <p className="font-semibold uppercase tracking-wider text-zinc-500">
                  Invoice Limits
                </p>
                {activeInvoice.items.map((invItem) => {
                  const chosen = getCartQtyForSku(invItem.sku);
                  const over = chosen > invItem.qty;
                  const exact = chosen === invItem.qty;
                  return (
                    <div
                      key={invItem.sku}
                      className="flex items-center justify-between font-mono"
                    >
                      <span className="truncate text-zinc-700">{invItem.sku}</span>
                      <span
                        className={
                          over
                            ? "font-bold text-rose-700"
                            : exact
                            ? "font-bold text-emerald-700"
                            : "font-medium text-amber-700"
                        }
                      >
                        {chosen} / {invItem.qty}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || cart.length === 0 || !selectedRef || hasOverLimit}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting
                ? "Verifying & Updating Medusa..."
                : "Confirm OUT & Sync Medusa"}
            </button>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
