"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, Package, Trash2, Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { StepIndicator } from "@/components/shared/step-indicator";
import { EmptyState } from "@/components/shared/empty-state";
import { QtyStepper } from "@/components/ui/qty-stepper";
import { OutBoxPicker, StockBox } from "@/components/warehouse/out-box-picker";
import {
  OutCartItem,
  addBoxToCart,
  readOutFlow,
  updateCartQty,
  writeOutFlow,
} from "@/lib/out-flow";

export default function OutMechanicBoxesPage() {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  const [mechanicId, setMechanicId] = useState("");
  const [mechanicName, setMechanicName] = useState("");
  const [mechanicEmpCode, setMechanicEmpCode] = useState("");
  const [notes, setNotes] = useState("");
  const [cart, setCart] = useState<OutCartItem[]>([]);

  useEffect(() => {
    const flow = readOutFlow("mechanic");
    setMechanicId(flow.mechanicId);
    setMechanicName(flow.mechanicName);
    setMechanicEmpCode(flow.mechanicEmpCode);
    setNotes(flow.notes);
    setCart(flow.cart);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    writeOutFlow({
      mode: "mechanic",
      cart,
      invoice: null,
      mechanicId,
      mechanicName,
      mechanicEmpCode,
      notes,
    });
  }, [cart, mechanicId, mechanicName, mechanicEmpCode, notes, hydrated]);

  function handleAddBox(box: StockBox) {
    const res = addBoxToCart(cart, box);
    if (res.ok) {
      setCart(res.cart);
      toast.success(res.message);
    } else {
      toast.error(res.message);
    }
  }

  function handleQtyChange(item: OutCartItem, q: number) {
    const res = updateCartQty(cart, item.boxId, q);
    if (!res.ok) {
      toast.error(res.message ?? "Could not update quantity");
      return;
    }
    setCart(res.cart);
  }

  if (!hydrated) return null;

  if (!mechanicId) {
    return (
      <div className="space-y-4">
        <PageHeader title="Pick Boxes" backHref="/warehouse/out/mechanic" />
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="Choose a mechanic first"
          description="Select the mechanic before picking boxes."
          action={
            <Link
              href="/warehouse/out/mechanic"
              className="inline-flex min-h-11 items-center rounded-lg bg-amber-500 px-4 text-sm font-semibold text-white"
            >
              Choose mechanic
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
        backHref="/warehouse/out/mechanic"
      />

      <StepIndicator
        steps={["Choose mechanic", "Pick boxes", "Review & confirm"]}
        current={1}
      />

      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
              Handing over to
            </p>
            <p className="truncate text-base font-bold text-amber-950">
              {mechanicName || "Mechanic"}
            </p>
            <p className="font-mono text-xs text-amber-800">
              {mechanicEmpCode || "MECH"}
            </p>
          </div>
          <Link
            href="/warehouse/out/mechanic"
            className="min-h-9 shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-800"
          >
            Change
          </Link>
        </div>
      </div>

      <OutBoxPicker
        selectedQtyByBoxId={Object.fromEntries(
          cart.map((c) => [c.boxId, c.qty])
        )}
        onAddBox={handleAddBox}
      />

      <Card className="gap-2 py-4">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Package className="h-4 w-4 text-amber-600" />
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
                  max={item.maxQty}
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
            onClick={() => router.push("/warehouse/out/mechanic/review")}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            Done — Review Handover
          </button>
        </CardContent>
      </Card>
    </div>
  );
}
