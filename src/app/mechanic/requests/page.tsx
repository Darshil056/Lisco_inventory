"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  FileDown,
  Plus,
  PlusCircle,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { StatusBadge } from "@/components/status-badge";

interface TicketOpt {
  id: string;
  ticketNo: string;
  customerName: string;
  status: string;
  warehouse: { code: string };
}

interface ProductOpt {
  id: string;
  sku: string;
  title: string;
}

interface PartReqItem {
  id: string;
  requestedQty: number;
  approvedQty: number;
  status: string;
  notes: string | null;
  ticket: { ticketNo: string; customerName: string };
  product: { sku: string; title: string };
  warehouse: { code: string };
}

interface BillingReqItem {
  id: string;
  qtyUsed: number;
  customerName: string;
  status: string;
  ticket: { ticketNo: string };
  product: { sku: string; title: string };
  salesInvoice: {
    id: string;
    invoiceNo: string;
    privateFiles?: Array<{ id: string }>;
  } | null;
}

interface RequestRow {
  productId: string;
  requestedQty: number;
}

export default function MechanicRequestsPage() {
  const [tickets, setTickets] = useState<TicketOpt[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [partRequests, setPartRequests] = useState<PartReqItem[]>([]);
  const [billingRequests, setBillingRequests] = useState<BillingReqItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Multi-part request drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [ticketId, setTicketId] = useState("");
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/mechanic/portal", { cache: "no-store" });
      const json = await res.json();
      if (res.ok) {
        setTickets(json.tickets || []);
        setProducts(json.products || []);
        setPartRequests(json.partRequests || []);
        setBillingRequests(json.billingRequests || []);
        if (json.tickets?.[0]?.id && !ticketId) {
          setTicketId(json.tickets[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  function openMultiRequestDrawer() {
    if (!ticketId && tickets[0]?.id) {
      setTicketId(tickets[0].id);
    }
    setRows([
      {
        productId: products[0]?.id || "",
        requestedQty: 1,
      },
    ]);
    setNotes("");
    setDrawerOpen(true);
  }

  function addPartRow() {
    setRows((prev) => [
      ...prev,
      {
        productId: products[0]?.id || "",
        requestedQty: 1,
      },
    ]);
  }

  function updatePartRow(
    index: number,
    field: "productId" | "requestedQty",
    value: string | number
  ) {
    setRows((prev) =>
      prev.map((row, idx) =>
        idx === index ? { ...row, [field]: value } : row
      )
    );
  }

  function removePartRow(index: number) {
    setRows((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSubmitMultiPart(e: React.FormEvent) {
    e.preventDefault();
    if (!ticketId) {
      toast.error("Please select a service job");
      return;
    }
    const validItems = rows.filter(
      (r) => r.productId && Number(r.requestedQty) >= 1
    );
    if (validItems.length === 0) {
      toast.error("Add at least one part");
      return;
    }

    setSubmitting(true);
    const payload = {
      action: "SUBMIT_MULTI_PART_REQUEST" as const,
      ticketId,
      items: validItems.map((r) => ({
        productId: r.productId,
        requestedQty: Number(r.requestedQty),
      })),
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
      if (!res.ok) throw new Error(json.error || "Failed to submit requests");
      toast.success(
        `Sent ${validItems.length} part request(s)! Wait for warehouse approval.`
      );
      setDrawerOpen(false);
      await loadRequests();
    } catch (err) {
      if (
        !navigator.onLine ||
        (err instanceof Error && err.message === "OFFLINE")
      ) {
        const raw = localStorage.getItem("lisco_mech_offline_queue");
        const queue = raw ? JSON.parse(raw) : [];
        queue.push({ id: `mreq-${Date.now()}`, payload });
        localStorage.setItem("lisco_mech_offline_queue", JSON.stringify(queue));
        toast.warning(
          `Offline: ${validItems.length} part request(s) queued for sync`
        );
        setDrawerOpen(false);
      } else {
        toast.error(err instanceof Error ? err.message : "Submit error");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold text-zinc-950">My Requests</h1>
            <p className="text-xs text-zinc-500">
              Request multiple parts at once &amp; track your invoice requests.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadRequests()}
            className="inline-flex min-h-11 items-center gap-1 rounded-md border border-zinc-200 bg-white px-3 text-xs font-medium"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        <button
          type="button"
          disabled={tickets.length === 0 || products.length === 0}
          onClick={openMultiRequestDrawer}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
        >
          <PlusCircle className="h-4 w-4" />
          Request Parts (Single or Multiple)
        </button>
      </div>

      <section className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Part Requests ({partRequests.length})
        </h2>
        {partRequests.length === 0 ? (
          <div className="rounded-lg border border-zinc-200 bg-white p-5 text-center text-xs text-zinc-500">
            No part requests submitted yet.
          </div>
        ) : (
          partRequests.map((r) => (
            <div
              key={r.id}
              className="rounded-lg border border-zinc-200 bg-white p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-zinc-900">
                  {r.ticket.ticketNo} • {r.warehouse.code}
                </span>
                <StatusBadge status={r.status} />
              </div>
              <p className="text-xs font-medium text-zinc-800">
                <span className="font-mono">{r.product.sku}</span> —{" "}
                {r.product.title}
              </p>
              <div className="flex items-center gap-4 font-mono text-xs tabular-nums text-zinc-600">
                <span>Requested: {r.requestedQty}</span>
                <span>Issued: {r.approvedQty}</span>
              </div>
            </div>
          ))
        )}
      </section>

      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Invoice Requests ({billingRequests.length})
          </h2>
          <Link
            href="/mechanic/custody"
            className="text-xs font-medium text-blue-700 hover:underline"
          >
            Request from My Parts →
          </Link>
        </div>
        {billingRequests.length === 0 ? (
          <div className="rounded-lg border border-zinc-200 bg-white p-5 text-center text-xs text-zinc-500">
            No invoice requests yet. Open{" "}
            <Link href="/mechanic/custody" className="font-medium text-blue-700 underline">
              My Parts
            </Link>{" "}
            to request a customer invoice after installing a part.
          </div>
        ) : (
          billingRequests.map((b) => (
            <div
              key={b.id}
              className="rounded-lg border border-zinc-200 bg-white p-3.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold">
                  {b.ticket.ticketNo}
                </span>
                <StatusBadge status={b.status} />
              </div>
              <p className="text-xs text-zinc-700">
                <strong className="font-mono">{b.product.sku}</strong> ×{" "}
                <strong className="font-mono tabular-nums">{b.qtyUsed}</strong> •{" "}
                {b.customerName}
              </p>
              {b.salesInvoice ? (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <p className="font-mono text-xs font-semibold text-indigo-700">
                    Invoice: {b.salesInvoice.invoiceNo}
                  </p>
                  <a
                    href={`/api/files/${
                      b.salesInvoice.privateFiles?.[0]?.id ?? b.salesInvoice.id
                    }`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-11 items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    GST PDF
                  </a>
                </div>
              ) : null}
            </div>
          ))
        )}
      </section>

      {/* Multi-Part Request Drawer */}
      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerContent>
          <div className="mx-auto max-h-[85vh] w-full max-w-md overflow-y-auto p-4 pb-6 space-y-4">
            <DrawerHeader className="p-0 text-left">
              <DrawerTitle>Request Parts</DrawerTitle>
              <DrawerDescription>
                Add one or more parts for your job. Stock updates once the warehouse issues them.
              </DrawerDescription>
            </DrawerHeader>

            <form onSubmit={handleSubmitMultiPart} className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-zinc-700">
                  Service Job
                </label>
                <select
                  required
                  value={ticketId}
                  onChange={(e) => setTicketId(e.target.value)}
                  className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base"
                >
                  {tickets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.ticketNo} — {t.customerName} ({t.warehouse.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-zinc-700">
                    Parts List ({rows.length})
                  </label>
                  <button
                    type="button"
                    onClick={addPartRow}
                    className="inline-flex min-h-9 items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 text-xs font-medium text-blue-800 hover:bg-blue-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Another Part
                  </button>
                </div>

                {rows.map((row, idx) => (
                  <div
                    key={idx}
                    className="flex items-end gap-2 rounded-md border border-zinc-200 bg-zinc-50 p-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <label className="block text-[11px] font-medium text-zinc-600">
                        Part / Product
                      </label>
                      <select
                        required
                        value={row.productId}
                        onChange={(e) =>
                          updatePartRow(idx, "productId", e.target.value)
                        }
                        className="min-h-10 w-full rounded-md border border-zinc-300 bg-white px-2 text-sm"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.sku} — {p.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="w-20 shrink-0 space-y-1">
                      <label className="block text-[11px] font-medium text-zinc-600">
                        Qty
                      </label>
                      <input
                        required
                        type="number"
                        min={1}
                        max={50}
                        value={row.requestedQty}
                        onChange={(e) =>
                          updatePartRow(
                            idx,
                            "requestedQty",
                            Number(e.target.value)
                          )
                        }
                        className="min-h-10 w-full rounded-md border border-zinc-300 bg-white px-2 font-mono text-base tabular-nums"
                      />
                    </div>

                    {rows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removePartRow(idx)}
                        aria-label="Remove part"
                        className="flex h-10 w-9 shrink-0 items-center justify-center rounded-md border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-zinc-700">
                  Notes (Optional)
                </label>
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
                {submitting
                  ? "Sending..."
                  : `Submit ${rows.length} Part Request${rows.length > 1 ? "s" : ""}`}
              </button>
            </form>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
