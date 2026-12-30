"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileDown,
  FileText,
  PhoneCall,
  Printer,
  RefreshCw,
  ScanBarcode,
  Search,
  Truck,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import { StatusBadge } from "@/components/status-badge";
import { formatInr } from "@/lib/utils";

interface InvoiceLineRow {
  id: string;
  hsn: string;
  description: string;
  qty: number;
  unitPrice: string;
  taxableValue: string;
  gstRate: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  lineTotal: string;
}

interface InvoiceRow {
  id: string;
  invoiceNo: string;
  sourceType: string;
  customerName: string;
  customerGstin: string | null;
  placeOfSupplyStateCode: string;
  subtotal: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  roundOff: string;
  totalAmount: string;
  pdfStorageKey: string | null;
  finalizedAt: string;
  warehouse: { code: string; name: string; stateCode: string };
  salesOrder: {
    orderNumber: string;
    courierName: string;
    trackingNumber: string;
  } | null;
  ticket: { ticketNo: string } | null;
  privateFiles: Array<{ id: string; fileName: string }>;
  lines: InvoiceLineRow[];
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

interface ShelfBoxOpt {
  id: string;
  barcode: string;
  warehouseId: string;
  productId: string;
  availableQty: number;
  reservedOrderQty: number;
  warehouse: { code: string };
  product: { sku: string };
}

function previewLinesGst(
  supplierStateCode: string,
  placeOfSupplyStateCode: string,
  lines: Array<{ unitPrice: number; gstRate: number; qty: number }>
) {
  const isIntra =
    (supplierStateCode || "24") ===
    (placeOfSupplyStateCode || supplierStateCode || "24");
  let taxable = 0;
  let tax = 0;
  for (const line of lines) {
    const lineTaxable = line.unitPrice * line.qty;
    taxable += lineTaxable;
    tax += (lineTaxable * line.gstRate) / 100;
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

const LEDGER_PAGE_SIZE = 20;

export default function InvoicesGatekeeperPage() {
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [invoicesTotal, setInvoicesTotal] = useState(0);
  const [billingReqs, setBillingReqs] = useState<BillingReqRow[]>([]);
  const [openCustody, setOpenCustody] = useState<OpenCustodyRow[]>([]);
  const [readyOrders, setReadyOrders] = useState<ReadyOrderRow[]>([]);
  const [shelfBoxes, setShelfBoxes] = useState<ShelfBoxOpt[]>([]);

  // Ledger filters + pagination
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [ledgerSource, setLedgerSource] = useState<"ALL" | "ORDER" | "MECHANIC">(
    "ALL"
  );
  const [ledgerPage, setLedgerPage] = useState(0);

  // Direct custody search
  const [directSearch, setDirectSearch] = useState("");

  // Invoice detail preview drawer
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRow | null>(null);

  const [courierMap, setCourierMap] = useState<Record<string, string>>({});
  const [trackingMap, setTrackingMap] = useState<Record<string, string>>({});
  const [scanMap, setScanMap] = useState<Record<string, string>>({});
  const [scannerOrderId, setScannerOrderId] = useState<string | null>(null);
  const [selectedReqIds, setSelectedReqIds] = useState<Record<string, boolean>>({});
  const [directSel, setDirectSel] = useState<Record<string, boolean>>({});
  const [directQtyMap, setDirectQtyMap] = useState<Record<string, number>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadInvoices = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        sourceType: ledgerSource,
        page: String(ledgerPage),
        take: String(LEDGER_PAGE_SIZE),
      });
      if (ledgerSearch.trim()) qs.set("search", ledgerSearch.trim());

      const res = await fetch(`/api/invoices?${qs.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load invoices");
      setInvoices(json.invoices || []);
      setInvoicesTotal(json.invoicesTotal ?? 0);
      setBillingReqs(json.pendingBillingRequests || []);
      setReadyOrders(json.readyOrders || []);
      setOpenCustody(json.openCustodyItems || []);
      setShelfBoxes(json.shelfBoxes || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Load error");
    }
  }, [ledgerPage, ledgerSearch, ledgerSource]);

  useEffect(() => {
    void loadInvoices();
  }, [loadInvoices]);

  // Tab 1: Group BillingConfirmationRequests by ServiceTicket to prevent cross-ticket crashes
  const billingByTicket = useMemo(() => {
    const map = new Map<
      string,
      {
        ticket: BillingReqRow["ticket"];
        mechanic: BillingReqRow["mechanic"];
        requests: BillingReqRow[];
      }
    >();
    for (const req of billingReqs) {
      const existing = map.get(req.ticket.id) ?? {
        ticket: req.ticket,
        mechanic: req.mechanic,
        requests: [],
      };
      existing.requests.push(req);
      map.set(req.ticket.id, existing);
    }
    return Array.from(map.values());
  }, [billingReqs]);

  const activeSelectedTicketId = useMemo(() => {
    const firstChecked = billingReqs.find((r) => selectedReqIds[r.id]);
    return firstChecked ? firstChecked.ticket.id : null;
  }, [billingReqs, selectedReqIds]);

  const queuedQtyByTicketId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const req of billingReqs) {
      counts.set(req.ticket.id, (counts.get(req.ticket.id) ?? 0) + req.qtyUsed);
    }
    return counts;
  }, [billingReqs]);

  // Tab 2: Direct Custody grouped by ticket with search + queued badge
  const custodyByTicket = useMemo(() => {
    const groups = new Map<
      string,
      {
        ticket: OpenCustodyRow["ticket"];
        mechanic: OpenCustodyRow["mechanic"];
        ticketQueuedCount: number;
        items: Array<OpenCustodyRow & { billableMax: number; queuedOnItem: number }>;
      }
    >();
    const q = directSearch.trim().toLowerCase();

    for (const row of openCustody) {
      const pending =
        row.qtyIssued - row.qtyReturned - row.qtySold - row.qtyDamaged;
      const queuedOnItem = row.billingRequests.reduce((s, b) => s + b.qtyUsed, 0);
      const billableMax = Math.max(0, pending - queuedOnItem);
      if (billableMax <= 0) continue;

      if (q) {
        const hay =
          `${row.ticket.ticketNo} ${row.ticket.customerName} ${row.mechanic.name} ${row.mechanic.empCode ?? ""} ${row.product.sku}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const existing = groups.get(row.ticket.id) ?? {
        ticket: row.ticket,
        mechanic: row.mechanic,
        ticketQueuedCount: queuedQtyByTicketId.get(row.ticket.id) ?? 0,
        items: [],
      };
      existing.items.push({ ...row, billableMax, queuedOnItem });
      groups.set(row.ticket.id, existing);
    }
    return Array.from(groups.values());
  }, [openCustody, directSearch, queuedQtyByTicketId]);

  function handlePickOrderBox(order: ReadyOrderRow, barcodeInput: string) {
    const barcode = barcodeInput.trim().toUpperCase();
    if (!barcode) return;
    const box = shelfBoxes.find((b) => b.barcode.toUpperCase() === barcode);
    if (!box) {
      toast.error(`Box ${barcode} not found in matching shelf inventory`);
      return;
    }
    if (box.warehouseId !== order.warehouse.id) {
      toast.error(
        `Box ${barcode} belongs to ${box.warehouse.code}, expected ${order.warehouse.code}`
      );
      return;
    }
    const matchingItem = order.items.find((it) => it.product.id === box.productId);
    if (!matchingItem) {
      toast.error(`Box ${barcode} (${box.product.sku}) does not match order SKU`);
      return;
    }

    const defaultBoxes = order.items
      .flatMap((it) =>
        (it.allocations ?? []).map((a) => `${a.boxBatch.barcode}:${a.qtyReserved}`)
      )
      .join(", ");
    const current = (scanMap[order.id] ?? defaultBoxes).trim();
    const parts = current ? current.split(",").map((p) => p.trim()).filter(Boolean) : [];
    const idx = parts.findIndex((p) => p.toUpperCase().startsWith(`${barcode}:`));
    const alreadyAllocated =
      matchingItem.allocations?.find(
        (a) => a.boxBatch.barcode.toUpperCase() === barcode
      )?.qtyReserved ?? 0;
    const maxAvail = box.availableQty + alreadyAllocated;
    const takeQty = Math.min(matchingItem.qtyOrdered, Math.max(1, maxAvail));

    if (idx >= 0) {
      const [, prevQ] = parts[idx].split(":");
      parts[idx] = `${barcode}:${Math.min(maxAvail, (Number(prevQ) || 0) + 1)}`;
    } else {
      parts.push(`${barcode}:${takeQty}`);
    }
    setScanMap((m) => ({ ...m, [order.id]: parts.join(", ") }));
    toast.success(`Selected ${barcode} (${box.product.sku}) for ${order.orderNumber}`);
  }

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

  const totalLedgerPages = Math.max(
    1,
    Math.ceil(invoicesTotal / LEDGER_PAGE_SIZE)
  );

  return (
    <div className="space-y-6">
      <div className="no-print">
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

      <Tabs defaultValue="billing" className="no-print space-y-4">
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
            Finalized GST Invoices ({invoicesTotal})
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Grouped by ServiceTicket with cross-ticket guard */}
        <TabsContent value="billing" className="space-y-3">
          {chosenReqIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-300 bg-blue-50 px-4 py-2.5 text-xs text-blue-950">
              <span>
                <strong>{chosenReqIds.length}</strong> request(s) selected on ticket{" "}
                <strong className="font-mono">
                  {billingReqs.find((r) => r.id === chosenReqIds[0])?.ticket.ticketNo}
                </strong>{" "}
                (other tickets locked to prevent cross-ticket mix)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedReqIds({})}
                  className="inline-flex min-h-10 items-center rounded-md border border-blue-300 bg-white px-3 font-medium text-blue-900 hover:bg-blue-100"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() =>
                    void finalizeBillingBatch(chosenReqIds, "batch-selected")
                  }
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-blue-700 px-3 font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {busyId === "batch-selected"
                    ? "Finalizing..."
                    : `Invoice Selected (${chosenReqIds.length})`}
                </button>
              </div>
            </div>
          )}

          {billingByTicket.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-zinc-500">
                No pending mechanic billing confirmation requests.
              </CardContent>
            </Card>
          ) : (
            billingByTicket.map((group) => {
              const allIds = group.requests.map((r) => r.id);
              const isOtherTicketLocked =
                activeSelectedTicketId !== null &&
                activeSelectedTicketId !== group.ticket.id;
              const isIntra =
                (group.ticket.warehouse.stateCode || "24") ===
                (group.ticket.customerStateCode ||
                  group.ticket.warehouse.stateCode ||
                  "24");

              return (
                <Card key={group.ticket.id}>
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-sm font-semibold">
                          <span className="font-mono">{group.ticket.ticketNo}</span> •{" "}
                          {group.ticket.customerName}
                        </CardTitle>
                        <p className="text-xs text-zinc-500">
                          Submitted by {group.mechanic.name} ({group.mechanic.empCode || "MECH"}) •{" "}
                          <span className="font-mono">
                            {group.ticket.warehouse.code} → State{" "}
                            {group.ticket.customerStateCode} (
                            {isIntra ? "CGST+SGST" : "IGST"})
                          </span>
                        </p>
                      </div>
                      {group.requests.length > 1 && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() =>
                            void finalizeBillingBatch(
                              allIds,
                              `ticket-${group.ticket.id}`
                            )
                          }
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-blue-300 bg-blue-50 px-3 text-xs font-medium text-blue-900 hover:bg-blue-100 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {busyId === `ticket-${group.ticket.id}`
                            ? "Invoicing..."
                            : `Invoice All Parts on Ticket (${allIds.length})`}
                        </button>
                      )}
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-2.5">
                    {group.requests.map((req) => (
                      <div
                        key={req.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-zinc-200 bg-zinc-50 p-3"
                      >
                        <label
                          className={`flex items-start gap-2.5 ${
                            isOtherTicketLocked
                              ? "cursor-not-allowed opacity-50"
                              : "cursor-pointer"
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={isOtherTicketLocked}
                            checked={Boolean(selectedReqIds[req.id])}
                            onChange={(e) =>
                              setSelectedReqIds((m) => ({
                                ...m,
                                [req.id]: e.target.checked,
                              }))
                            }
                            aria-label={`Select billing request ${req.id}`}
                            className="mt-0.5 h-4 w-4 rounded border-zinc-300"
                          />
                          <div className="text-xs space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="font-mono">{req.product.sku}</strong>
                              <span>— {req.product.title}</span>
                              <StatusBadge status={req.status} />
                            </div>
                            <p className="font-mono tabular-nums text-zinc-600">
                              Used Qty: <strong>{req.qtyUsed}</strong> ×{" "}
                              {formatInr(req.product.unitPrice)} (+{req.product.gstRate}% GST)
                            </p>
                            {req.notes ? (
                              <p className="text-zinc-500">Note: {req.notes}</p>
                            ) : null}
                          </div>
                        </label>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() =>
                              void finalizeBillingBatch([req.id], `req-${req.id}`)
                            }
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-blue-700 px-3.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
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
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-rose-300 bg-white px-3 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          >
                            <XCircle className="h-4 w-4" />
                            {busyId === `reject-${req.id}` ? "Rejecting..." : "Reject"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        {/* Tab 2: Direct Office Phone-Call Custody Billing with Search, Queued Badge & Live GST Tax Preview */}
        <TabsContent value="direct" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-zinc-500">
              Invoice mechanic custody items directly when the mechanic confirms usage by phone call.
            </p>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                value={directSearch}
                onChange={(e) => setDirectSearch(e.target.value)}
                placeholder="Search ticket, customer, mechanic..."
                aria-label="Search Direct Custody"
                className="min-h-11 w-full rounded-md border border-zinc-300 bg-white pl-8 pr-3 text-base sm:text-xs"
              />
            </div>
          </div>

          {custodyByTicket.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-zinc-500">
                No unqueued issued mechanic custody items awaiting direct office billing.
              </CardContent>
            </Card>
          ) : (
            custodyByTicket.map((group) => {
              const selectedRows = group.items.filter((it) => directSel[it.id]);
              const activeRows = selectedRows.length > 0 ? selectedRows : group.items;
              const taxPreview = previewLinesGst(
                group.ticket.warehouse.stateCode,
                group.ticket.customerStateCode,
                activeRows.map((it) => ({
                  unitPrice: Number(it.product.unitPrice),
                  gstRate: Number(it.product.gstRate),
                  qty: Math.max(
                    1,
                    Math.min(it.billableMax, directQtyMap[it.id] ?? it.billableMax)
                  ),
                }))
              );

              return (
                <Card key={group.ticket.id}>
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                          <PhoneCall className="h-4 w-4 text-blue-700" />
                          <span className="font-mono">{group.ticket.ticketNo}</span> •{" "}
                          {group.ticket.customerName}
                          {group.ticketQueuedCount > 0 && (
                            <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                              {group.ticketQueuedCount} unit(s) queued in Billing Queue
                            </span>
                          )}
                        </CardTitle>
                        <p className="text-xs text-zinc-500">
                          Mechanic: {group.mechanic.name} ({group.mechanic.empCode || "MECH"}) •{" "}
                          <span className="font-mono">
                            {group.ticket.warehouse.code} → State{" "}
                            {group.ticket.customerStateCode} (
                            {taxPreview.isIntra ? "CGST+SGST" : "IGST"})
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
                  <CardContent className="space-y-2.5">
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
                            {it.queuedOnItem > 0 && (
                              <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                +{it.queuedOnItem} in Queue
                              </span>
                            )}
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
                            className="min-h-11 w-20 rounded-md border border-zinc-300 bg-white px-2 font-mono text-base tabular-nums sm:text-sm"
                          />
                        </div>
                      </div>
                    ))}

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-indigo-200 bg-indigo-50/70 px-3 py-2 font-mono text-xs tabular-nums text-indigo-950">
                      <span>
                        Tax Preview ({taxPreview.isIntra ? "CGST+SGST" : "IGST"}): Subtotal{" "}
                        {formatInr(taxPreview.taxable)} +{" "}
                        {taxPreview.isIntra
                          ? `CGST ${formatInr(taxPreview.cgst)} + SGST ${formatInr(taxPreview.sgst)}`
                          : `IGST ${formatInr(taxPreview.igst)}`}
                      </span>
                      <strong>Est. Total: {formatInr(taxPreview.total)}</strong>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        {/* Tab 3: Customer Order Queue with Live GST Preview + Embedded Scanner / Shelf Box Picker */}
        <TabsContent value="orders" className="space-y-3">
          {readyOrders.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-zinc-500">
                No reserved or packed customer orders awaiting invoicing.
              </CardContent>
            </Card>
          ) : (
            readyOrders.map((order) => {
              const tax = previewLinesGst(
                order.warehouse.stateCode,
                order.placeOfSupplyStateCode,
                order.items.map((it) => ({
                  unitPrice: Number(it.product.unitPrice),
                  gstRate: Number(it.product.gstRate),
                  qty: it.qtyOrdered,
                }))
              );
              const defaultBoxes = order.items
                .flatMap((it) =>
                  (it.allocations ?? []).map(
                    (a) => `${a.boxBatch.barcode}:${a.qtyReserved}`
                  )
                )
                .join(", ");
              const matchingShelfBoxes = shelfBoxes.filter(
                (b) =>
                  b.warehouseId === order.warehouse.id &&
                  order.items.some((it) => it.product.id === b.productId)
              );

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

                    <div className="space-y-2.5 rounded-md border border-zinc-200 bg-zinc-50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-medium text-zinc-700">
                            Box Allocation &amp; Courier Gate
                          </span>
                          {matchingShelfBoxes.length > 0 && (
                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value) {
                                  handlePickOrderBox(order, e.target.value);
                                }
                              }}
                              aria-label={`Pick Shelf Box for ${order.orderNumber}`}
                              className="min-h-9 rounded border border-zinc-300 bg-white px-2 font-mono text-xs"
                            >
                              <option value="">+ Pick Shelf Box ({matchingShelfBoxes.length})</option>
                              {matchingShelfBoxes.map((b) => (
                                <option key={b.id} value={b.barcode}>
                                  {b.barcode} ({b.product.sku} • Avail {b.availableQty})
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setScannerOrderId((cur) =>
                              cur === order.id ? null : order.id
                            )
                          }
                          className="inline-flex min-h-9 items-center gap-1.5 rounded border border-sky-300 bg-white px-2.5 text-xs font-medium text-sky-900 hover:bg-sky-50"
                        >
                          <ScanBarcode className="h-3.5 w-3.5" />
                          {scannerOrderId === order.id
                            ? "Hide Scanner"
                            : "Scan / Pick Shelf Box"}
                        </button>
                      </div>

                      {scannerOrderId === order.id && (
                        <BarcodeScanner
                          autoFocus
                          continuous
                          buttonLabel="Add Box"
                          placeholder={`Scan box in ${order.warehouse.code}...`}
                          onScan={(b) => handlePickOrderBox(order, b)}
                        />
                      )}

                      <div className="grid gap-2.5 sm:grid-cols-4">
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
                          className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 text-base sm:text-sm"
                        />
                        <input
                          value={trackingMap[order.id] ?? order.trackingNumber ?? ""}
                          onChange={(e) =>
                            setTrackingMap((m) => ({
                              ...m,
                              [order.id]: e.target.value,
                            }))
                          }
                          placeholder="Tracking # (Mandatory)"
                          aria-label={`Tracking for ${order.orderNumber}`}
                          className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base uppercase sm:text-sm"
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
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        {/* Tab 4: Searchable Paginated GST Invoices Ledger + Detail Preview Drawer */}
        <TabsContent value="ledger" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-3">
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  value={ledgerSearch}
                  onChange={(e) => {
                    setLedgerSearch(e.target.value);
                    setLedgerPage(0);
                  }}
                  placeholder="Search INV/..., Customer, GSTIN..."
                  aria-label="Search GST Invoices"
                  className="min-h-11 w-full rounded-md border border-zinc-300 bg-white pl-8 pr-3 text-base sm:text-xs"
                />
              </div>

              <select
                value={ledgerSource}
                onChange={(e) => {
                  setLedgerSource(e.target.value as "ALL" | "ORDER" | "MECHANIC");
                  setLedgerPage(0);
                }}
                aria-label="Filter Invoice Source"
                className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base font-medium sm:w-auto sm:text-xs"
              >
                <option value="ALL">All Sources</option>
                <option value="ORDER">Order Invoices</option>
                <option value="MECHANIC">Mechanic Invoices</option>
              </select>
            </div>

            <span className="text-xs text-zinc-500">
              Page {ledgerPage + 1} of {totalLedgerPages} ({invoicesTotal} total)
            </span>
          </div>

          {/* Mobile Invoice Cards (<640px) */}
          <div className="space-y-2.5 sm:hidden">
            {invoices.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-zinc-500">
                  No finalized GST invoices match filters.
                </CardContent>
              </Card>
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
                  <Card key={inv.id}>
                    <CardContent className="space-y-2.5 pt-4 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-mono font-semibold text-zinc-950">
                            {inv.invoiceNo}
                          </p>
                          <p className="text-[11px] text-zinc-500">
                            {inv.finalizedAt.slice(0, 10)} • {inv.warehouse.code}
                          </p>
                        </div>
                        <StatusBadge status={inv.sourceType} />
                      </div>
                      <div>
                        <p className="font-medium text-zinc-900">{inv.customerName}</p>
                        <p className="font-mono text-[11px] text-zinc-500">
                          {inv.salesOrder
                            ? `${inv.salesOrder.orderNumber} (${inv.salesOrder.trackingNumber})`
                            : inv.ticket?.ticketNo}
                        </p>
                      </div>
                      <div className="grid grid-cols-3 gap-2 rounded border border-zinc-200 bg-zinc-50 p-2 font-mono tabular-nums">
                        <div>
                          <span className="block text-[10px] text-zinc-500">Taxable</span>
                          <span>{formatInr(inv.subtotal)}</span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-zinc-500">GST</span>
                          <span>{formatInr(gst)}</span>
                        </div>
                        <div className="text-right">
                          <span className="block text-[10px] text-zinc-500">Total</span>
                          <strong className="text-zinc-950">{formatInr(inv.totalAmount)}</strong>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewInvoice(inv)}
                          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
                        >
                          <Eye className="h-3.5 w-3.5 text-zinc-600" />
                          Preview
                        </button>
                        <a
                          href={fileHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
                        >
                          <FileDown className="h-3.5 w-3.5 text-blue-700" />
                          PDF
                        </a>
                        {needsRegen && (
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void handleRegeneratePdf(inv.id)}
                            className="inline-flex min-h-11 w-full items-center justify-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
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
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>

          <div className="hidden overflow-x-auto rounded-lg border border-zinc-200 bg-white sm:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Invoice No</th>
                  <th className="px-4 py-2.5 font-semibold">Source</th>
                  <th className="px-4 py-2.5 font-semibold">Customer</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Taxable</th>
                  <th className="px-4 py-2.5 text-right font-semibold">GST</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Total</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-xs text-zinc-500">
                      No finalized GST invoices match filters.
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
                          <p className="mt-0.5 text-[11px] font-normal text-zinc-500">
                            {inv.finalizedAt.slice(0, 10)} • {inv.warehouse.code}
                          </p>
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge status={inv.sourceType} />
                          <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
                            {inv.salesOrder
                              ? `${inv.salesOrder.orderNumber} (${inv.salesOrder.trackingNumber})`
                              : inv.ticket?.ticketNo}
                          </p>
                        </td>
                        <td className="px-4 py-2.5">
                          <p>{inv.customerName}</p>
                          {inv.customerGstin && (
                            <p className="font-mono text-[11px] text-zinc-500">
                              {inv.customerGstin}
                            </p>
                          )}
                        </td>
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
                            <button
                              type="button"
                              onClick={() => setPreviewInvoice(inv)}
                              className="inline-flex min-h-9 items-center gap-1 rounded border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
                            >
                              <Eye className="h-3.5 w-3.5 text-zinc-600" />
                              Preview
                            </button>
                            <a
                              href={fileHref}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex min-h-9 items-center gap-1 rounded border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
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

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={ledgerPage === 0}
              onClick={() => setLedgerPage((p) => Math.max(0, p - 1))}
              className="inline-flex min-h-11 items-center gap-1 rounded-md border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={ledgerPage + 1 >= totalLedgerPages}
              onClick={() => setLedgerPage((p) => p + 1)}
              className="inline-flex min-h-11 items-center gap-1 rounded-md border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </TabsContent>
      </Tabs>

      {/* Invoice Detail Preview Drawer */}
      <Sheet
        open={previewInvoice !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewInvoice(null);
        }}
      >
        <SheetContent
          side="right"
          className="w-full sm:max-w-xl overflow-y-auto p-5 sm:p-6"
        >
          {previewInvoice && (
            <div className="space-y-5">
              <SheetHeader className="p-0 text-left">
                <div className="flex flex-wrap items-center gap-2 pr-8">
                  <SheetTitle className="font-mono text-base">
                    {previewInvoice.invoiceNo}
                  </SheetTitle>
                  <StatusBadge status={previewInvoice.sourceType} />
                </div>
                <SheetDescription className="text-xs">
                  Finalized {previewInvoice.finalizedAt.slice(0, 10)} •{" "}
                  {previewInvoice.warehouse.code} ({previewInvoice.warehouse.name})
                </SheetDescription>
              </SheetHeader>

              <div className="grid gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 text-xs sm:grid-cols-2">
                <div>
                  <span className="block text-[10px] font-semibold uppercase text-zinc-500">
                    Billed To
                  </span>
                  <p className="font-semibold text-zinc-900">
                    {previewInvoice.customerName}
                  </p>
                  <p className="font-mono text-zinc-600">
                    GSTIN: {previewInvoice.customerGstin || "URP (Unregistered)"}
                  </p>
                  <p className="font-mono text-zinc-600">
                    Place of Supply: State {previewInvoice.placeOfSupplyStateCode}
                  </p>
                </div>
                <div>
                  <span className="block text-[10px] font-semibold uppercase text-zinc-500">
                    Reference &amp; Dispatch
                  </span>
                  {previewInvoice.salesOrder ? (
                    <>
                      <p className="font-mono font-semibold text-zinc-900">
                        {previewInvoice.salesOrder.orderNumber}
                      </p>
                      <p className="text-zinc-600">
                        Courier: {previewInvoice.salesOrder.courierName}
                      </p>
                      <p className="font-mono text-zinc-600">
                        Tracking: {previewInvoice.salesOrder.trackingNumber}
                      </p>
                    </>
                  ) : (
                    <p className="font-mono font-semibold text-zinc-900">
                      Ticket: {previewInvoice.ticket?.ticketNo || "—"}
                    </p>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-zinc-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Item / HSN</th>
                      <th className="px-3 py-2 text-right font-semibold">Qty</th>
                      <th className="px-3 py-2 text-right font-semibold">Taxable</th>
                      <th className="px-3 py-2 text-right font-semibold">GST</th>
                      <th className="px-3 py-2 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200">
                    {previewInvoice.lines.map((line) => {
                      const lineGst =
                        Number(line.cgstAmount) +
                        Number(line.sgstAmount) +
                        Number(line.igstAmount);
                      return (
                        <tr key={line.id}>
                          <td className="px-3 py-2">
                            <p className="font-medium text-zinc-900">
                              {line.description}
                            </p>
                            <p className="font-mono text-[11px] text-zinc-500">
                              HSN {line.hsn} • Rate {formatInr(line.unitPrice)}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {line.qty}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatInr(line.taxableValue)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatInr(lineGst)} ({line.gstRate}%)
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                            {formatInr(line.lineTotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="space-y-1.5 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 font-mono text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-zinc-600">Taxable Subtotal</span>
                  <span>{formatInr(previewInvoice.subtotal)}</span>
                </div>
                {Number(previewInvoice.igstAmount) > 0 ? (
                  <div className="flex justify-between">
                    <span className="text-zinc-600">IGST</span>
                    <span>{formatInr(previewInvoice.igstAmount)}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span className="text-zinc-600">CGST</span>
                      <span>{formatInr(previewInvoice.cgstAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-600">SGST</span>
                      <span>{formatInr(previewInvoice.sgstAmount)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between">
                  <span className="text-zinc-600">Round Off</span>
                  <span>{formatInr(previewInvoice.roundOff)}</span>
                </div>
                <div className="flex justify-between border-t border-zinc-300 pt-2 text-sm font-bold text-zinc-950">
                  <span>Grand Total</span>
                  <span>{formatInr(previewInvoice.totalAmount)}</span>
                </div>
              </div>

              <div className="no-print flex flex-wrap gap-2">
                <a
                  href={`/api/files/${
                    previewInvoice.privateFiles[0]?.id ?? previewInvoice.id
                  }`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3 text-xs font-medium text-white hover:bg-blue-800"
                >
                  <FileDown className="h-4 w-4" />
                  Download PDF
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                >
                  <Printer className="h-4 w-4" />
                  Print
                </button>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void handleRegeneratePdf(previewInvoice.id)}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      busyId === `regen-${previewInvoice.id}` ? "animate-spin" : ""
                    }`}
                  />
                  Regenerate PDF
                </button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
