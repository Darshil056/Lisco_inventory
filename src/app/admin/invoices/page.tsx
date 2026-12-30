"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  FileDown,
  FileText,
  PhoneCall,
  RefreshCw,
  Truck,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusBadge } from "@/components/status-badge";
import { formatInr } from "@/lib/utils";

interface InvoiceRow {
  id: string;
  invoiceNo: string;
  sourceType: string;
  customerName: string;
  subtotal: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  totalAmount: string;
  pdfStorageKey: string | null;
  finalizedAt: string;
  warehouse: { code: string; stateCode: string };
  salesOrder: { orderNumber: string; courierName: string; trackingNumber: string } | null;
  ticket: { ticketNo: string } | null;
  privateFiles: Array<{ id: string; fileName: string }>;
}

interface BillingReqRow {
  id: string;
  qtyUsed: number;
  customerName: string;
  notes: string | null;
  status: string;
  ticket: {
    id: string;
    ticketNo: string;
    customerName: string;
    customerStateCode: string;
    customerGstin: string | null;
    warehouse: { code: string; stateCode: string };
  };
  mechanic: { name: string; empCode: string | null };
  product: { sku: string; title: string; unitPrice: string; gstRate: string };
}

interface OpenCustodyRow {
  id: string;
  qtyIssued: number;
  qtyReturned: number;
  qtySold: number;
  qtyDamaged: number;
  ticket: {
    id: string;
    ticketNo: string;
    customerName: string;
    customerStateCode: string;
    customerGstin: string | null;
    warehouse: { code: string; stateCode: string };
  };
  mechanic: { id: string; name: string; empCode: string | null };
  product: {
    id: string;
    sku: string;
    title: string;
    unitPrice: string;
    gstRate: string;
  };
  boxBatch: { barcode: string };
  billingRequests: Array<{ id: string; qtyUsed: number }>;
}

interface ReadyOrderRow {
  id: string;
  orderNumber: string;
  customerName: string;
  shippingAddress: string;
  placeOfSupplyStateCode: string;
  status: string;
  courierName: string | null;
  trackingNumber: string | null;
  warehouse: { id: string; code: string; stateCode: string };
  items: Array<{
    id: string;
    qtyOrdered: number;
    product: {
      id: string;
      sku: string;
      title: string;
      unitPrice: string;
      gstRate: string;
    };
    allocations?: Array<{
      qtyReserved: number;
      boxBatch: { barcode: string };
    }>;
  }>;
}

function previewOrderGst(order: ReadyOrderRow) {
  const isIntra =
    (order.warehouse.stateCode || "24") ===
    (order.placeOfSupplyStateCode || order.warehouse.stateCode || "24");
  let taxable = 0;
  let tax = 0;
  for (const it of order.items) {
    const lineTaxable = Number(it.product.unitPrice) * it.qtyOrdered;
    taxable += lineTaxable;
    tax += (lineTaxable * Number(it.product.gstRate)) / 100;
  }
  return {
    isIntra,
    taxable,
    cgst: isIntra ? tax / 2 : 0,
    sgst: isIntra ? tax / 2 : 0,
    igst: isIntra ? 0 : tax,
    total: Math.round(taxable + tax),
  };
}

export default function InvoicesGatekeeperPage() {
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [billingReqs, setBillingReqs] = useState<BillingReqRow[]>([]);
  const [openCustody, setOpenCustody] = useState<OpenCustodyRow[]>([]);
  const [readyOrders, setReadyOrders] = useState<ReadyOrderRow[]>([]);

  const [courierMap, setCourierMap] = useState<Record<string, string>>({});
  const [trackingMap, setTrackingMap] = useState<Record<string, string>>({});
  const [scanMap, setScanMap] = useState<Record<string, string>>({});
  const [selectedReqIds, setSelectedReqIds] = useState<Record<string, boolean>>({});
  const [directSel, setDirectSel] = useState<Record<string, boolean>>({});
  const [directQtyMap, setDirectQtyMap] = useState<Record<string, number>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadInvoices = useCallback(async () => {
    try {
      const res = await fetch("/api/invoices", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load invoices");
      setInvoices(json.invoices || []);
      setBillingReqs(json.pendingBillingRequests || []);
      setReadyOrders(json.readyOrders || []);
      setOpenCustody(json.openCustodyItems || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Load error");
    }
  }, []);

  useEffect(() => {
    void loadInvoices();
  }, [loadInvoices]);

  const custodyByTicket = useMemo(() => {
    const groups = new Map<
      string,
      {
        ticket: OpenCustodyRow["ticket"];
        mechanic: OpenCustodyRow["mechanic"];
        items: Array<OpenCustodyRow & { billableMax: number }>;
      }
    >();
    for (const row of openCustody) {
      const pending =
        row.qtyIssued - row.qtyReturned - row.qtySold - row.qtyDamaged;
      const queued = row.billingRequests.reduce((s, b) => s + b.qtyUsed, 0);
      const billableMax = Math.max(0, pending - queued);
      if (billableMax <= 0) continue;
      const existing = groups.get(row.ticket.id) ?? {
        ticket: row.ticket,
        mechanic: row.mechanic,
        items: [],
      };
      existing.items.push({ ...row, billableMax });
      groups.set(row.ticket.id, existing);
    }
    return Array.from(groups.values());
  }, [openCustody]);

  async function finalizeOrderInvoice(order: ReadyOrderRow) {
    const courierName = (courierMap[order.id] ?? order.courierName ?? "").trim();
    const trackingNumber = (trackingMap[order.id] ?? order.trackingNumber ?? "").trim();
    if (courierName.length < 2 || trackingNumber.length < 3) {
      toast.error(
        "Courier Name and Tracking Number are mandatory to finalize an Order SalesInvoice"
      );
      return;
    }

    const customScan = scanMap[order.id]?.trim();
    const scannedBoxes = customScan
      ? customScan
          .split(",")
          .map((part) => {
            const [barcode, q] = part.trim().split(":");
            return {
              barcode: (barcode || "").trim().toUpperCase(),
              qty: Number(q || order.items[0]?.qtyOrdered || 1),
            };
          })
          .filter((b) => b.barcode.length > 0)
      : undefined;

    setBusyId(`order-${order.id}`);
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceType: "ORDER",
          salesOrderId: order.id,
          courierName,
          trackingNumber,
          ...(scannedBoxes && scannedBoxes.length > 0 ? { scannedBoxes } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to finalize Order GST invoice");
      if (json.invoice?.pdfError) {
        toast.warning(
          `Invoice ${json.invoice.invoiceNo} committed, but PDF write failed — click Regenerate PDF`
        );
      } else {
        toast.success(
          `Finalized GST Invoice ${json.invoice.invoiceNo} — units transitioned RESERVED_ORDER → SOLD`
        );
      }
      await loadInvoices();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Order invoice error");
    } finally {
      setBusyId(null);
    }
  }

  async function finalizeBillingBatch(billingRequestIds: string[], lockKey: string) {
    if (billingRequestIds.length === 0) {
      toast.error("Select at least one billing request");
      return;
    }
    setBusyId(lockKey);
    try {
      const res = await fetch("/api/mechanics/billing-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "APPROVE_AND_INVOICE",
          billingRequestIds,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to finalize GST invoice");
      if (json.invoice?.pdfError) {
        toast.warning(
          `Invoice ${json.invoice.invoiceNo} committed, but PDF failed — use Regenerate PDF`
        );
      } else {
        toast.success(
          `Finalized GST Invoice ${json.invoice.invoiceNo} — units transitioned RESERVED_MECHANIC → SOLD`
        );
      }
      setSelectedReqIds({});
      await loadInvoices();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invoice error");
    } finally {
      setBusyId(null);
    }
  }

  async function finalizeTicketDirectCustody(
    ticketId: string,
    ticketItems: Array<OpenCustodyRow & { billableMax: number }>
  ) {
    const selected = ticketItems
      .filter((it) => directSel[it.id])
      .map((it) => ({
        custodyItemId: it.id,
        qtyUsed: directQtyMap[it.id] ?? it.billableMax,
      }));
    const payloadItems =
      selected.length > 0
        ? selected
        : ticketItems.map((it) => ({
            custodyItemId: it.id,
            qtyUsed: directQtyMap[it.id] ?? it.billableMax,
          }));

    setBusyId(`direct-${ticketId}`);
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceType: "MECHANIC_DIRECT",
          items: payloadItems,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Direct custody invoice failed");
      if (json.invoice?.pdfError) {
        toast.warning(
          `Invoice ${json.invoice.invoiceNo} committed, PDF failed — click Regenerate PDF`
        );
      } else {
        toast.success(
          `Phone-call GST Invoice ${json.invoice.invoiceNo} finalized — RESERVED_MECHANIC → SOLD`
        );
      }
      setDirectSel({});
      await loadInvoices();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Direct invoice error");
    } finally {
      setBusyId(null);
    }
  }

  async function rejectBillingRequest(id: string) {
    setBusyId(`reject-${id}`);
    try {
      const res = await fetch("/api/mechanics/billing-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REJECT", billingRequestId: id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Reject failed");
      toast.info("Billing confirmation request rejected");
      await loadInvoices();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRegeneratePdf(invoiceId: string) {
    setBusyId(`regen-${invoiceId}`);
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceType: "REGENERATE_PDF", invoiceId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "PDF regeneration failed");
      toast.success("Private GST Invoice PDF regenerated");
      await loadInvoices();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Regeneration failed");
    } finally {
      setBusyId(null);
    }
  }

  const chosenReqIds = billingReqs
    .filter((r) => selectedReqIds[r.id])
    .map((r) => r.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          Single SalesInvoice Gatekeeper &amp; Private GST PDFs
        </h1>
        <p className="text-xs text-zinc-500">
          Sole atomic path transitioning <span className="font-mono">RESERVED_ORDER</span> or{" "}
          <span className="font-mono">RESERVED_MECHANIC</span> units to{" "}
          <span className="font-mono">SOLD</span>. PDFs are stored privately in{" "}
          <span className="font-mono">storage/invoices/</span> and streamed only after JWT + RBAC checks.
        </p>
      </div>

      <Tabs defaultValue="billing" className="space-y-4">
        <TabsList className="flex-wrap h-auto gap-1">
          <TabsTrigger value="billing" className="min-h-10">
            Mechanic Billing Queue ({billingReqs.length})
          </TabsTrigger>
          <TabsTrigger value="direct" className="min-h-10">
            Direct Custody Billing ({custodyByTicket.length})
          </TabsTrigger>
          <TabsTrigger value="orders" className="min-h-10">
            Customer Order Queue ({readyOrders.length})
          </TabsTrigger>
          <TabsTrigger value="ledger" className="min-h-10">
            Finalized GST Invoices ({invoices.length})
          </TabsTrigger>
        </TabsList>

        {/* Path A: Portal BillingConfirmationRequests with multi-select & whole-ticket combine */}
        <TabsContent value="billing" className="space-y-3">
          {chosenReqIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-300 bg-blue-50 px-4 py-2.5 text-xs text-blue-950">
              <span>
                <strong>{chosenReqIds.length}</strong> request(s) selected on same ticket
              </span>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void finalizeBillingBatch(chosenReqIds, "batch-selected")}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-blue-700 px-3 font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {busyId === "batch-selected"
                  ? "Finalizing..."
                  : `Invoice Selected (${chosenReqIds.length})`}
              </button>
            </div>
          )}

          {billingReqs.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-zinc-500">
                No pending mechanic billing confirmation requests.
              </CardContent>
            </Card>
          ) : (
            billingReqs.map((req) => {
              const sameTicketIds = billingReqs
                .filter((r) => r.ticket.id === req.ticket.id)
                .map((r) => r.id);
              const isIntra =
                (req.ticket.warehouse.stateCode || "24") ===
                (req.ticket.customerStateCode || req.ticket.warehouse.stateCode || "24");
              return (
                <Card key={req.id}>
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedReqIds[req.id])}
                          onChange={(e) =>
                            setSelectedReqIds((m) => ({
                              ...m,
                              [req.id]: e.target.checked,
                            }))
                          }
                          aria-label={`Select billing request ${req.id}`}
                          className="h-4 w-4 rounded border-zinc-300"
                        />
                        <div>
                          <CardTitle className="text-sm font-semibold">
                            <span className="font-mono">{req.ticket.ticketNo}</span> •{" "}
                            {req.customerName}
                          </CardTitle>
                          <p className="text-xs text-zinc-500">
                            Submitted by {req.mechanic.name} ({req.mechanic.empCode || "MECH"}) •{" "}
                            <span className="font-mono">
                              {isIntra ? "CGST+SGST" : `IGST (State ${req.ticket.customerStateCode})`}
                            </span>
                          </p>
                        </div>
                      </label>
                      <StatusBadge status={req.status} />
                    </div>
                  </CardHeader>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs space-y-0.5">
                      <p>
                        <strong className="font-mono">{req.product.sku}</strong> —{" "}
                        {req.product.title}
                      </p>
                      <p className="font-mono tabular-nums text-zinc-600">
                        Used Qty: <strong>{req.qtyUsed}</strong> ×{" "}
                        {formatInr(req.product.unitPrice)} (+{req.product.gstRate}% GST)
                      </p>
                      {req.notes ? <p className="text-zinc-500">Note: {req.notes}</p> : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {sameTicketIds.length > 1 && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() =>
                            void finalizeBillingBatch(
                              sameTicketIds,
                              `ticket-${req.ticket.id}`
                            )
                          }
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-blue-300 bg-blue-50 px-3 text-xs font-medium text-blue-900 hover:bg-blue-100 disabled:opacity-50"
                        >
                          {busyId === `ticket-${req.ticket.id}`
                            ? "Invoicing..."
                            : `Invoice Whole Ticket (${sameTicketIds.length})`}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() =>
                          void finalizeBillingBatch([req.id], `req-${req.id}`)
                        }
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-blue-700 px-4 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {busyId === `req-${req.id}`
                          ? "Finalizing..."
                          : "Verify & Finalize GST Invoice"}
                      </button>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void rejectBillingRequest(req.id)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-rose-300 bg-white px-3 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        <XCircle className="h-4 w-4" />
                        {busyId === `reject-${req.id}` ? "Rejecting..." : "Reject"}
                      </button>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        {/* Path B: Direct Office Phone-Call Custody Billing */}
        <TabsContent value="direct" className="space-y-4">
          {custodyByTicket.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-zinc-500">
                No unqueued issued mechanic custody items awaiting direct office billing.
              </CardContent>
            </Card>
          ) : (
            custodyByTicket.map((group) => {
              const isIntra =
                (group.ticket.warehouse.stateCode || "24") ===
                (group.ticket.customerStateCode || group.ticket.warehouse.stateCode || "24");
              return (
                <Card key={group.ticket.id}>
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                          <PhoneCall className="h-4 w-4 text-blue-700" />
                          <span className="font-mono">{group.ticket.ticketNo}</span> •{" "}
                          {group.ticket.customerName}
                        </CardTitle>
                        <p className="text-xs text-zinc-500">
                          Mechanic: {group.mechanic.name} ({group.mechanic.empCode || "MECH"}) •{" "}
                          <span className="font-mono">
                            {group.ticket.warehouse.code} → State{" "}
                            {group.ticket.customerStateCode} ({isIntra ? "CGST+SGST" : "IGST"})
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() =>
                          void finalizeTicketDirectCustody(group.ticket.id, group.items)
                        }
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-blue-700 px-4 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {busyId === `direct-${group.ticket.id}`
                          ? "Finalizing..."
                          : "Generate Direct GST Invoice"}
                      </button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {group.items.map((it) => (
                      <div
                        key={it.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs"
                      >
                        <label className="flex items-center gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(directSel[it.id])}
                            onChange={(e) =>
                              setDirectSel((m) => ({
                                ...m,
                                [it.id]: e.target.checked,
                              }))
                            }
                            aria-label={`Select direct custody ${it.product.sku}`}
                            className="h-4 w-4 rounded border-zinc-300"
                          />
                          <span>
                            <strong className="font-mono">{it.product.sku}</strong> —{" "}
                            {it.product.title} • Box{" "}
                            <span className="font-mono">{it.boxBatch.barcode}</span> (Avail:{" "}
                            <strong className="font-mono">{it.billableMax}</strong>)
                          </span>
                        </label>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-zinc-500">
                            {formatInr(it.product.unitPrice)} +{it.product.gstRate}%
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={it.billableMax}
                            value={directQtyMap[it.id] ?? it.billableMax}
                            onChange={(e) =>
                              setDirectQtyMap((m) => ({
                                ...m,
                                [it.id]: Number(e.target.value),
                              }))
                            }
                            aria-label={`Direct qty ${it.product.sku}`}
                            className="min-h-10 w-20 rounded-md border border-zinc-300 bg-white px-2 font-mono text-sm tabular-nums"
                          />
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        {/* Customer Order Queue with live GST Preview + Scanned Box Verification */}
        <TabsContent value="orders" className="space-y-3">
          {readyOrders.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-zinc-500">
                No reserved or packed customer orders awaiting invoicing.
              </CardContent>
            </Card>
          ) : (
            readyOrders.map((order) => {
              const tax = previewOrderGst(order);
              const defaultBoxes = order.items
                .flatMap((it) =>
                  (it.allocations ?? []).map(
                    (a) => `${a.boxBatch.barcode}:${a.qtyReserved}`
                  )
                )
                .join(", ");
              return (
                <Card key={order.id}>
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-sm font-semibold">
                          <span className="font-mono">{order.orderNumber}</span> •{" "}
                          {order.customerName}
                        </CardTitle>
                        <p className="text-xs text-zinc-500">
                          WH: <span className="font-mono">{order.warehouse.code}</span> (State{" "}
                          {order.warehouse.stateCode}) → Supply State{" "}
                          <span className="font-mono">{order.placeOfSupplyStateCode}</span> •{" "}
                          {order.shippingAddress}
                        </p>
                      </div>
                      <StatusBadge status={order.status} />
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="space-y-1 text-xs">
                      {order.items.map((it) => (
                        <div
                          key={it.id}
                          className="flex flex-wrap items-center justify-between rounded border border-zinc-200 bg-zinc-50 px-3 py-2"
                        >
                          <span>
                            <strong className="font-mono">{it.product.sku}</strong> —{" "}
                            {it.product.title}
                          </span>
                          <span className="font-mono tabular-nums">
                            Qty: <strong>{it.qtyOrdered}</strong>
                            {it.allocations && it.allocations.length > 0
                              ? ` • Boxes: ${it.allocations
                                  .map((a) => `${a.boxBatch.barcode}:${a.qtyReserved}`)
                                  .join(", ")}`
                              : ""}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-indigo-200 bg-indigo-50/60 px-3 py-2 font-mono text-xs tabular-nums text-indigo-950">
                      <span>
                        GST Preview ({tax.isIntra ? "CGST+SGST" : "IGST"}): Taxable{" "}
                        {formatInr(tax.taxable)} +{" "}
                        {tax.isIntra
                          ? `CGST ${formatInr(tax.cgst)} + SGST ${formatInr(tax.sgst)}`
                          : `IGST ${formatInr(tax.igst)}`}
                      </span>
                      <strong>Est. Total: {formatInr(tax.total)}</strong>
                    </div>

                    <div className="grid gap-2.5 rounded-md border border-zinc-200 bg-zinc-50 p-3 sm:grid-cols-4">
                      <input
                        value={scanMap[order.id] ?? defaultBoxes}
                        onChange={(e) =>
                          setScanMap((m) => ({ ...m, [order.id]: e.target.value }))
                        }
                        placeholder="BX-2026-00001:2"
                        aria-label={`Boxes for ${order.orderNumber}`}
                        className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-xs uppercase"
                      />
                      <input
                        value={courierMap[order.id] ?? order.courierName ?? ""}
                        onChange={(e) =>
                          setCourierMap((m) => ({ ...m, [order.id]: e.target.value }))
                        }
                        placeholder="Courier Name (Mandatory)"
                        aria-label={`Courier for ${order.orderNumber}`}
                        className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 text-sm"
                      />
                      <input
                        value={trackingMap[order.id] ?? order.trackingNumber ?? ""}
                        onChange={(e) =>
                          setTrackingMap((m) => ({ ...m, [order.id]: e.target.value }))
                        }
                        placeholder="Tracking # (Mandatory)"
                        aria-label={`Tracking for ${order.orderNumber}`}
                        className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-sm uppercase"
                      />
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void finalizeOrderInvoice(order)}
                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                      >
                        <Truck className="h-4 w-4" />
                        {busyId === `order-${order.id}`
                          ? "Finalizing..."
                          : "Finalize Order GST Invoice"}
                      </button>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        {/* Finalized GST Invoices Ledger */}
        <TabsContent value="ledger">
          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Invoice No</th>
                  <th className="px-4 py-2.5 font-semibold">Source</th>
                  <th className="px-4 py-2.5 font-semibold">Customer</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Taxable</th>
                  <th className="px-4 py-2.5 text-right font-semibold">GST</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Total</th>
                  <th className="px-4 py-2.5 text-right font-semibold">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-xs text-zinc-500">
                      No finalized GST invoices yet.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => {
                    const gst =
                      Number(inv.cgstAmount) +
                      Number(inv.sgstAmount) +
                      Number(inv.igstAmount);
                    const fileHref = `/api/files/${inv.privateFiles[0]?.id ?? inv.id}`;
                    const needsRegen =
                      !inv.pdfStorageKey || inv.privateFiles.length === 0;
                    return (
                      <tr key={inv.id} className="hover:bg-zinc-50">
                        <td className="px-4 py-2.5 font-mono text-xs font-semibold">
                          <span className="inline-flex items-center gap-1.5">
                            <FileText className="h-3.5 w-3.5 text-indigo-700" />
                            {inv.invoiceNo}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge status={inv.sourceType} />
                          <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
                            {inv.salesOrder
                              ? `${inv.salesOrder.orderNumber} (${inv.salesOrder.trackingNumber})`
                              : inv.ticket?.ticketNo}
                          </p>
                        </td>
                        <td className="px-4 py-2.5">{inv.customerName}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatInr(inv.subtotal)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatInr(gst)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                          {formatInr(inv.totalAmount)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <a
                              href={fileHref}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex min-h-9 items-center gap-1 rounded border border-zinc-300 px-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
                            >
                              <FileDown className="h-3.5 w-3.5 text-blue-700" />
                              PDF
                            </a>
                            {needsRegen && (
                              <button
                                type="button"
                                disabled={busyId !== null}
                                onClick={() => void handleRegeneratePdf(inv.id)}
                                className="inline-flex min-h-9 items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`h-3 w-3 ${
                                    busyId === `regen-${inv.id}` ? "animate-spin" : ""
                                  }`}
                                />
                                Regenerate PDF
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
