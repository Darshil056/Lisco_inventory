"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { MapPin, Phone, PlusCircle, Wrench } from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { StatusBadge } from "@/components/status-badge";

interface TicketItem {
  id: string;
  ticketNo: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  printerModel: string;
  issueSummary: string;
  status: string;
  warehouse: { code: string; name: string };
}

interface ProductOpt {
  id: string;
  sku: string;
  title: string;
}

export default function MechanicTicketsPage() {
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [loading, setLoading] = useState(true);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTicket, setActiveTicket] = useState<TicketItem | null>(null);
  const [productId, setProductId] = useState("");
  const [requestedQty, setRequestedQty] = useState(1);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/mechanic/portal", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load tickets");
      setTickets(json.tickets || []);
      setProducts(json.products || []);
      if (json.products?.[0]?.id && !productId) {
        setProductId(json.products[0].id);
      }
      localStorage.setItem(
        "lisco_mech_tickets_cache",
        JSON.stringify(json.tickets || [])
      );
    } catch {
      const cached = localStorage.getItem("lisco_mech_tickets_cache");
      if (cached) {
        setTickets(JSON.parse(cached));
      }
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  function openRequestDrawer(ticket: TicketItem) {
    setActiveTicket(ticket);
    setRequestedQty(1);
    setNotes("");
    setDrawerOpen(true);
  }

  async function handleSubmitPartRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTicket) return;
    setSubmitting(true);

    const payload = {
      action: "SUBMIT_PART_REQUEST" as const,
      ticketId: activeTicket.id,
      productId,
      requestedQty,
      notes,
    };

    try {
      if (!navigator.onLine) {
        throw new Error("OFFLINE");
      }
      const res = await fetch("/api/mechanic/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to submit request");
      toast.success("Part request submitted (0% stock change until Admin issues)");
      setDrawerOpen(false);
      await loadTickets();
    } catch (err) {
      if (!navigator.onLine || (err instanceof Error && err.message === "OFFLINE")) {
        const raw = localStorage.getItem("lisco_mech_offline_queue");
        const queue = raw ? JSON.parse(raw) : [];
        queue.push({ id: `req-${Date.now()}`, payload });
        localStorage.setItem("lisco_mech_offline_queue", JSON.stringify(queue));
        toast.warning("Offline: Part request queued and will sync when online");
        setDrawerOpen(false);
      } else {
        toast.error(err instanceof Error ? err.message : "Submit error");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-zinc-950">My Service Tickets</h1>
        <p className="text-xs text-zinc-500">
          Request parts against your assigned visits. Stock updates only when Admin scans &amp; issues at warehouse desk.
        </p>
      </div>

      {loading && tickets.length === 0 ? (
        <div className="space-y-3">
          <div className="h-32 animate-pulse rounded-lg border border-zinc-200 bg-white" />
          <div className="h-32 animate-pulse rounded-lg border border-zinc-200 bg-white" />
        </div>
      ) : tickets.length === 0 ? (
        <div className="rounded-lg border border-zinc-200 bg-white p-6 text-center text-sm text-zinc-500">
          No service tickets assigned to you right now.
        </div>
      ) : (
        <div className="space-y-3">
          {tickets.map((t) => (
            <div
              key={t.id}
              className="rounded-lg border border-zinc-200 bg-white p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-xs font-semibold text-blue-700">
                    {t.ticketNo} • {t.warehouse.code}
                  </p>
                  <h2 className="text-base font-semibold text-zinc-950">
                    {t.customerName}
                  </h2>
                </div>
                <StatusBadge status={t.status} />
              </div>

              <div className="space-y-1 text-xs text-zinc-600">
                <p className="flex items-center gap-1.5 font-medium text-zinc-800">
                  <Wrench className="h-3.5 w-3.5 text-zinc-400" />
                  {t.printerModel}
                </p>
                <p>{t.issueSummary}</p>
                <p className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-zinc-400" />
                  {t.customerAddress}
                </p>
                <p className="flex items-center gap-1.5 font-mono">
                  <Phone className="h-3.5 w-3.5 text-zinc-400" />
                  {t.customerPhone}
                </p>
              </div>

              {t.status !== "CLOSED" && (
                <button
                  type="button"
                  onClick={() => openRequestDrawer(t)}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800"
                >
                  <PlusCircle className="h-4 w-4" />
                  Request Spare Parts
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-md p-4 pb-6 space-y-4">
            <DrawerHeader className="p-0 text-left">
              <DrawerTitle>
                Request Parts ({activeTicket?.ticketNo})
              </DrawerTitle>
              <DrawerDescription>
                Zero stock impact until Warehouse Admin approves and scans a physical box.
              </DrawerDescription>
            </DrawerHeader>

            <form onSubmit={handleSubmitPartRequest} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-600">Spare Part / Ink SKU</label>
                <select
                  required
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-600">Requested Qty</label>
                <input
                  required
                  type="number"
                  min={1}
                  max={50}
                  value={requestedQty}
                  onChange={(e) => setRequestedQty(Number(e.target.value))}
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-base tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-600">Notes (Optional)</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Carry spare buffer for on-site repair"
                  className="w-full rounded-md border border-zinc-300 p-3 text-base"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="min-h-11 w-full rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {submitting ? "Submitting..." : "Submit Part Request"}
              </button>
            </form>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
