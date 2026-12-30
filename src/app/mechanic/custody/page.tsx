"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { FileDown, Receipt } from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { StatusBadge } from "@/components/status-badge";

interface CustodyBagItem {
  id: string;
  qtyIssued: number;
  qtyReturned: number;
  qtySold: number;
  qtyDamaged: number;
  invoiceId: string | null;
  invoiceNumber: string | null;
  status: string;
  ticket: {
    ticketNo: string;
    customerName: string;
    salesInvoices?: Array<{
      id: string;
      invoiceNo: string;
      privateFiles?: Array<{ id: string }>;
    }>;
  };
  product: { sku: string; title: string };
  boxBatch: { barcode: string };
  warehouse: { code: string };
  billingRequests: Array<{ id: string; qtyUsed: number; status: string }>;
}

export default function MechanicCustodyPage() {
  const [items, setItems] = useState<CustodyBagItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<CustodyBagItem | null>(null);
  const [qtyUsed, setQtyUsed] = useState(1);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadCustody = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/mechanic/portal", { cache: "no-store" });
      const json = await res.json();
      if (res.ok) {
        setItems(json.custodyItems || []);
        localStorage.setItem(
          "lisco_mech_custody_cache",
          JSON.stringify(json.custodyItems || [])
        );
      }
    } catch {
      const cached = localStorage.getItem("lisco_mech_custody_cache");
      if (cached) setItems(JSON.parse(cached));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCustody();
  }, [loadCustody]);

  function openBillingDrawer(item: CustodyBagItem, maxAllowed: number) {
    setSelectedItem(item);
    setQtyUsed(Math.min(1, maxAllowed));
    setNotes("");
    setDrawerOpen(true);
  }

  async function handleSubmitBilling(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedItem) return;
    setSubmitting(true);
    const payload = {
      action: "SUBMIT_BILLING_REQUEST" as const,
      custodyItemId: selectedItem.id,
      qtyUsed,
      notes,
    };

    try {
      if (!navigator.onLine) throw new Error("OFFLINE");
      const res = await fetch("/api/mechanic/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to submit billing request");
      toast.success(
        "Billing confirmation sent to Office Admin (0% stock impact until invoiced)"
      );
      setDrawerOpen(false);
      await loadCustody();
    } catch (err) {
      if (!navigator.onLine || (err instanceof Error && err.message === "OFFLINE")) {
        const raw = localStorage.getItem("lisco_mech_offline_queue");
        const queue = raw ? JSON.parse(raw) : [];
        queue.push({ id: `bill-${Date.now()}`, payload });
        localStorage.setItem("lisco_mech_offline_queue", JSON.stringify(queue));
        toast.warning("Offline: Billing confirmation queued for sync");
        setDrawerOpen(false);
      } else {
        toast.error(err instanceof Error ? err.message : "Error");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-zinc-950">
          My Custody Bag (Read-Only)
        </h1>
        <p className="text-xs text-zinc-500">
          Parts issued to your van custody. Submit a Billing Confirmation Request for installed items—Office Admin generates the GST invoice.
        </p>
      </div>

      {loading && items.length === 0 ? (
        <div className="h-32 animate-pulse rounded-lg border border-zinc-200 bg-white" />
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-zinc-200 bg-white p-6 text-center text-sm text-zinc-500">
          Your custody bag is currently empty.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const pendingReconciliation =
              item.qtyIssued - item.qtyReturned - item.qtySold - item.qtyDamaged;
            const pendingBilling = item.billingRequests
              .filter((b) => b.status === "PENDING")
              .reduce((s, b) => s + b.qtyUsed, 0);
            const requestable = Math.max(0, pendingReconciliation - pendingBilling);

            return (
              <div
                key={item.id}
                className="rounded-lg border border-zinc-200 bg-white p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs font-semibold text-blue-700">
                      {item.ticket.ticketNo} • Box {item.boxBatch.barcode}
                    </p>
                    <h2 className="text-sm font-semibold text-zinc-950">
                      {item.product.sku} — {item.product.title}
                    </h2>
                    <p className="text-xs text-zinc-500">{item.ticket.customerName}</p>
                  </div>
                  <StatusBadge status={item.status} />
                </div>

                <div className="grid grid-cols-4 gap-2 font-mono text-xs tabular-nums">
                  <div className="rounded bg-zinc-50 p-2 border border-zinc-200">
                    <span className="block text-[10px] text-zinc-500">ISSUED</span>
                    <strong>{item.qtyIssued}</strong>
                  </div>
                  <div className="rounded bg-amber-50 p-2 border border-amber-200">
                    <span className="block text-[10px] text-amber-800">IN BAG</span>
                    <strong>{pendingReconciliation}</strong>
                  </div>
                  <div className="rounded bg-indigo-50 p-2 border border-indigo-200">
                    <span className="block text-[10px] text-indigo-800">SOLD</span>
                    <strong>{item.qtySold}</strong>
                  </div>
                  <div className="rounded bg-emerald-50 p-2 border border-emerald-200">
                    <span className="block text-[10px] text-emerald-800">RET</span>
                    <strong>{item.qtyReturned}</strong>
                  </div>
                </div>

                {item.invoiceNumber && item.invoiceId && (
                  <div className="flex items-center justify-between gap-2 rounded border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
                    <span className="font-mono font-semibold">
                      {item.invoiceNumber}
                    </span>
                    <a
                      href={`/api/files/${
                        item.ticket.salesInvoices?.find(
                          (inv) => inv.id === item.invoiceId
                        )?.privateFiles?.[0]?.id ?? item.invoiceId
                      }`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-9 items-center gap-1 font-semibold underline"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      View GST Invoice PDF
                    </a>
                  </div>
                )}

                {requestable > 0 && (
                  <button
                    type="button"
                    onClick={() => openBillingDrawer(item, requestable)}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800"
                  >
                    <Receipt className="h-4 w-4" />
                    Request Office Billing ({requestable} avail)
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-md p-4 pb-6 space-y-4">
            <DrawerHeader className="p-0 text-left">
              <DrawerTitle>Submit Billing Confirmation</DrawerTitle>
              <DrawerDescription>
                {selectedItem?.product.sku} ({selectedItem?.ticket.customerName}). Office Admin verifies and issues the official GST invoice.
              </DrawerDescription>
            </DrawerHeader>

            <form onSubmit={handleSubmitBilling} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-600">
                  Quantity Installed On-Site
                </label>
                <input
                  required
                  type="number"
                  min={1}
                  max={
                    selectedItem
                      ? selectedItem.qtyIssued -
                        selectedItem.qtyReturned -
                        selectedItem.qtySold -
                        selectedItem.qtyDamaged
                      : 1
                  }
                  value={qtyUsed}
                  onChange={(e) => setQtyUsed(Number(e.target.value))}
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-base tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-600">
                  Installation Notes
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Installed & tested with customer sign-off"
                  className="w-full rounded-md border border-zinc-300 p-3 text-base"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="min-h-11 w-full rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {submitting ? "Sending..." : "Send Billing Request to Admin"}
              </button>
            </form>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
