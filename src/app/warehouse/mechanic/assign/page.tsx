"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Send, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import { StockPickerSheet } from "@/components/warehouse/stock-picker-sheet";
import { QtyStepper } from "@/components/ui/qty-stepper";

interface MechanicOpt {
  id: string;
  name: string;
  empCode: string | null;
  phone: string | null;
}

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

export default function AssignMechanicPage() {
  const router = useRouter();
  const [mechanics, setMechanics] = useState<MechanicOpt[]>([]);
  const [boxes, setBoxes] = useState<BoxOpt[]>([]);
  const [mechanicId, setMechanicId] = useState("");
  const [notes, setNotes] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/warehouse/mechanic/assign", {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load");
      setMechanics(json.mechanics || []);
      setBoxes(json.boxes || []);
      if (json.mechanics?.[0]?.id && !mechanicId) {
        setMechanicId(json.mechanics[0].id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Load error");
    }
  }, [mechanicId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function addBox(box: BoxOpt) {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.boxId === box.id);
      if (idx >= 0) {
        const nextQty = Math.min(box.availableQty, prev[idx].qty + 1);
        toast.success(`Updated ${box.product.sku} qty to ${nextQty}`);
        return prev.map((c, i) => (i === idx ? { ...c, qty: nextQty } : c));
      }
      toast.success(`Added ${box.product.sku}`);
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
      toast.error(`Box or product "${code}" not available`);
      return;
    }
    addBox(match);
  }

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!mechanicId) {
      toast.error("Select a mechanic");
      return;
    }
    if (cart.length === 0) {
      toast.error("Scan at least one part to assign");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/warehouse/mechanic/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mechanicId,
          notes: notes || undefined,
          items: cart.map((c) => ({ boxId: c.boxId, qty: c.qty })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Assignment failed");
      toast.success(
        `Sent ${json.draft.draftNo} to ${json.draft.mechanic.name} for acknowledgement!`
      );
      router.push("/warehouse/mechanics");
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
          <h1 className="text-lg font-bold text-zinc-950">
            Assign Part to Mechanic
          </h1>
          <p className="text-[11px] text-zinc-500">
            Mechanic accepts → Reserved + Medusa Draft Order created
          </p>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">
            1. Select Mechanic
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          <select
            required
            value={mechanicId}
            onChange={(e) => setMechanicId(e.target.value)}
            aria-label="Select Mechanic"
            className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
          >
            {mechanics.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.empCode || "MECH"}) {m.phone ? `• ${m.phone}` : ""}
              </option>
            ))}
          </select>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional note (e.g. Site visit / customer name)"
            className="min-h-10 w-full rounded-md border border-zinc-300 bg-white px-3 text-xs"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">
            2. Scan Products to Assign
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
            boxes={boxes}
            selectedQtyByBoxId={Object.fromEntries(cart.map((c) => [c.boxId, c.qty]))}
            onAddBox={(box) => addBox(box as BoxOpt)}
            title="Pick Parts to Assign"
          />
        </CardContent>
      </Card>

      <form onSubmit={handleAssign}>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">
              3. Assigned Parts List ({cart.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {cart.length === 0 ? (
              <p className="py-4 text-center text-xs text-zinc-500">
                Scan parts above to add them to this mechanic handoff.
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
                    <p className="font-mono text-xs font-bold">{item.sku}</p>
                    <p className="truncate text-[11px] text-zinc-600">
                      {item.barcode} • max {item.maxQty}
                    </p>
                  </div>
                  <QtyStepper
                    value={item.qty}
                    min={1}
                    max={item.maxQty}
                    ariaLabel={`Quantity for ${item.sku}`}
                    onChange={(q) =>
                      setCart((prev) =>
                        prev.map((c) =>
                          c.boxId === item.boxId ? { ...c, qty: q } : c
                        )
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setCart((prev) =>
                        prev.filter((c) => c.boxId !== item.boxId)
                      )
                    }
                    className="flex h-9 w-8 shrink-0 items-center justify-center rounded border border-rose-200 bg-white text-rose-600"
                    aria-label="Remove item"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}

            <button
              type="submit"
              disabled={submitting || cart.length === 0 || !mechanicId}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {submitting
                ? "Sending..."
                : "Send to Mechanic for Acknowledgement"}
            </button>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
