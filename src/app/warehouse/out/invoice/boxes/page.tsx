"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, FileText, Package, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { StepIndicator } from "@/components/shared/step-indicator";
import { EmptyState } from "@/components/shared/empty-state";
import { QtyStepper } from "@/components/ui/qty-stepper";
import { OutBoxPicker, StockBox } from "@/components/warehouse/out-box-picker";
import {
  OutCartItem,
  OutInvoice,
  addBoxToCart,
  cartQtyForSku,
  invoiceAllowedQty,
  readOutFlow,
  updateCartQty,
  writeOutFlow,
} from "@/lib/out-flow";
import { cn } from "@/lib/utils";

export default function OutInvoiceBoxesPage() {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  const [invoice, setInvoice] = useState<OutInvoice | null>(null);
  const [cart, setCart] = useState<OutCartItem[]>([]);

  useEffect(() => {
    const flow = readOutFlow("invoice");
    setInvoice(flow.invoice);
    setCart(flow.cart);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    writeOutFlow({
      mode: "invoice",
      cart,
      invoice,
      mechanicId: "",
      mechanicName: "",
      mechanicEmpCode: "",
      notes: "",
    });
  }, [cart, invoice, hydrated]);

  const limits = useMemo(() => invoiceAllowedQty(invoice), [invoice]);

  function handleAddBox(box: StockBox) {
    const res = addBoxToCart(cart, box, limits);
    if (res.ok) {
      setCart(res.cart);
      toast.success(res.message);
    } else {
      toast.error(res.message);
    }
  }

  function handleQtyChange(item: OutCartItem, q: number) {
    const res = updateCartQty(cart, item.boxId, q, limits);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    setCart(res.cart);
  }

  if (!hydrated) return null;

  if (!invoice) {
    return (
      <div className="space-y-4">
        <PageHeader title="Pick Boxes" backHref="/warehouse/out/invoice" />
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="Choose an invoice first"
          description="Select the invoice or order before picking boxes."
          action={
            <Link
              href="/warehouse/out/invoice"
              className="inline-flex min-h-11 items-center rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white"
            >
              Choose invoice
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Pick Boxes"
        subtitle="Enter code, scan barcode, or pick from the list."
        backHref="/warehouse/out/invoice"
      />

      <StepIndicator
        steps={["Choose invoice", "Pick boxes", "Review & confirm"]}
        current={1}
      />

      <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-mono text-sm font-bold text-blue-900">
              {invoice.refNo}
            </p>
            <p className="truncate text-sm font-medium text-blue-900">
              {invoice.partyName}
            </p>
            <p className="text-xs text-blue-700">{invoice.date}</p>
          </div>
          <Link
            href="/warehouse/out/invoice"
            className="min-h-9 shrink-0 rounded-lg border border-blue-300 bg-white px-3 py-2 text-xs font-semibold text-blue-800"
          >
            Change
          </Link>
        </div>

        {invoice.items && invoice.items.length > 0 && (
          <div className="mt-2 space-y-1 rounded-lg border border-blue-100 bg-white p-2 text-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
              Needed on this invoice
            </p>
            {invoice.items.map((it) => {
              const chosen = cartQtyForSku(cart, it.sku);
              return (
                <div
                  key={it.sku}
                  className="flex items-center justify-between gap-2 font-mono"
                >
                  <span className="min-w-0 truncate text-zinc-700">
                    {it.title} ({it.sku})
                  </span>
                  <span
                    className={cn(
                      "shrink-0 font-bold",
                      chosen === it.qty
                        ? "text-emerald-700"
                        : chosen > it.qty
                        ? "text-rose-700"
                        : "text-amber-700"
                    )}
                  >
                    {chosen} / {it.qty}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <OutBoxPicker
        invoiceRef={invoice.refNo}
        selectedQtyByBoxId={Object.fromEntries(
          cart.map((c) => [c.boxId, c.qty])
        )}
        onAddBox={handleAddBox}
      />

      <Card className="gap-2 py-4">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Package className="h-4 w-4 text-blue-700" />
            Picked boxes ({cart.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 px-4">
          {cart.length === 0 ? (
            <p className="py-4 text-center text-sm text-zinc-500">
              No boxes picked yet. Use any option above.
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
                  <p className="truncate text-sm font-semibold text-zinc-900">
                    {item.title}
                  </p>
                  <p className="truncate font-mono text-xs text-zinc-600">
                    {item.sku} • {item.barcode}
                  </p>
                </div>
                <QtyStepper
                  value={item.qty}
                  min={1}
                  max={(() => {
                    const maxAllowed = limits.get(item.sku.trim().toUpperCase());
                    if (maxAllowed === undefined) return item.maxQty;
                    const otherQty = cartQtyForSku(cart, item.sku) - item.qty;
                    return Math.max(
                      1,
                      Math.min(item.maxQty, maxAllowed - otherQty)
                    );
                  })()}
                  ariaLabel={`Quantity for ${item.sku}`}
                  onChange={(q) => handleQtyChange(item, q)}
                />
                <button
                  type="button"
                  onClick={() =>
                    setCart((prev) =>
                      prev.filter((c) => c.boxId !== item.boxId)
                    )
                  }
                  aria-label={`Remove ${item.sku}`}
                  className="flex h-10 w-9 shrink-0 items-center justify-center rounded border border-rose-200 bg-white text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}

          <button
            type="button"
            disabled={cart.length === 0}
            onClick={() => router.push("/warehouse/out/invoice/review")}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            Done — Review Stock
          </button>
        </CardContent>
      </Card>
    </div>
  );
}
