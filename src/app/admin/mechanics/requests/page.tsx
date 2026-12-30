"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Plus, ScanBarcode, XCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAdminSession } from "@/components/admin/admin-session-context";
import { StatusBadge } from "@/components/status-badge";

interface PartRequestRow {
  id: string;
  requestedQty: number;
  approvedQty: number;
  status: string;
  notes: string | null;
  warehouseId: string;
  productId: string;
  ticket: { ticketNo: string; customerName: string };
  mechanic: { name: string; empCode: string | null };
  warehouse: { code: string };
  product: { id: string; sku: string; title: string };
}

interface ActiveBoxOpt {
  id: string;
  barcode: string;
  warehouseId: string;
  productId: string;
  availableQty: number;
  warehouse: { code: string };
  product: { sku: string };
}

interface ProductOpt {
  id: string;
  sku: string;
  title: string;
}

interface MechanicOpt {
  id: string;
  name: string;
  empCode: string | null;
}

interface WarehouseOpt {
  id: string;
  code: string;
  name: string;
}

export default function MechanicRequestsAdminPage() {
  const { isManagerOrAdmin } = useAdminSession();
  const [view, setView] = useState<"OPEN" | "RECONCILED" | "ALL">("OPEN");
  const [requests, setRequests] = useState<PartRequestRow[]>([]);
  const [activeBoxes, setActiveBoxes] = useState<ActiveBoxOpt[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [mechanics, setMechanics] = useState<MechanicOpt[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseOpt[]>([]);

  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});
  const [prodMap, setProdMap] = useState<Record<string, string>>({});
  const [boxMap, setBoxMap] = useState<Record<string, string>>({});
  const [scanInputMap, setScanInputMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create ticket dialog
  const [ticketOpen, setTicketOpen] = useState(false);
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custAddress, setCustAddress] = useState("");
  const [custStateCode, setCustStateCode] = useState("24");
  const [custGstin, setCustGstin] = useState("");
  const [printerModel, setPrinterModel] = useState("");
  const [issueSummary, setIssueSummary] = useState("");
  const [mechId, setMechId] = useState("");
  const [whId, setWhId] = useState("");
  const [creatingTicket, setCreatingTicket] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch(`/api/mechanics/requests?view=${view}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Load failed");
      setRequests(json.requests || []);
      setActiveBoxes(json.activeBoxes || []);
      setProducts(json.products || []);
      setMechanics(json.mechanics || []);
      setWarehouses(json.warehouses || []);
      if (json.mechanics?.[0]?.id) {
        setMechId((prev) => prev || json.mechanics[0].id);
      }
      if (json.warehouses?.[0]?.id) {
        setWhId((prev) => prev || json.warehouses[0].id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error loading requests");
    }
  }, [view]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function applyDirectBoxScan(req: PartRequestRow, rawBarcode: string) {
    const code = rawBarcode.trim().toUpperCase();
    setScanInputMap((m) => ({ ...m, [req.id]: code }));
    if (!code) return;
    const overrideProductId = prodMap[req.id] ?? req.productId;
    const match = activeBoxes.find(
      (b) =>
        b.barcode.toUpperCase() === code &&
        b.warehouseId === req.warehouseId &&
        b.productId === overrideProductId
    );
    if (match) {
      setBoxMap((m) => ({ ...m, [req.id]: match.id }));
      toast.success(`Matched box ${match.barcode} (Avail: ${match.availableQty})`);
    }
  }

  async function handleApprove(req: PartRequestRow) {
    const approvedQty = qtyMap[req.id] ?? req.requestedQty;
    const overrideProductId = prodMap[req.id] ?? req.productId;
    const scannedCode = scanInputMap[req.id]?.trim().toUpperCase();
    const scannedMatch = scannedCode
      ? activeBoxes.find(
          (b) =>
            b.barcode.toUpperCase() === scannedCode &&
            b.warehouseId === req.warehouseId &&
            b.productId === overrideProductId
        )
      : undefined;

    if (scannedCode && !scannedMatch) {
      toast.error(
        `Scanned box ${scannedCode} not found in ${req.warehouse.code} for selected SKU`
      );
      return;
    }

    const matchingBoxes = activeBoxes.filter(
      (b) =>
        b.warehouseId === req.warehouseId &&
        b.productId === overrideProductId &&
        b.availableQty >= approvedQty
    );
    const boxId = scannedMatch?.id || boxMap[req.id] || matchingBoxes[0]?.id;
    if (!boxId) {
      toast.error("Select/scan an active physical Box with enough available qty");
      return;
    }

    setBusyId(`approve-${req.id}`);
    try {
      const res = await fetch("/api/mechanics/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "APPROVE_AND_ISSUE",
          requestId: req.id,
          approvedQty,
          boxId,
          overrideProductId,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Issue failed");
      toast.success(
        `Issued ${approvedQty} unit(s) to ${req.mechanic.name}'s Van Custody`
      );
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(requestId: string) {
    setBusyId(`reject-${requestId}`);
    try {
      const res = await fetch("/api/mechanics/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REJECT", requestId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Reject failed");
      toast.info("Part request rejected");
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    setCreatingTicket(true);
    try {
      const res = await fetch("/api/mechanics/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_TICKET",
          customerName: custName,
          customerPhone: custPhone,
          customerAddress: custAddress,
          customerStateCode: custStateCode.trim() || "24",
          customerGstin: custGstin.trim().toUpperCase() || undefined,
          printerModel,
          issueSummary,
          mechanicId: mechId,
          warehouseId: whId,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create ticket");
      toast.success(`Ticket ${json.ticket.ticketNo} assigned`);
      setTicketOpen(false);
      setCustName("");
      setCustPhone("");
      setCustAddress("");
      setCustGstin("");
      setCustStateCode("24");
      setPrinterModel("");
      setIssueSummary("");
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setCreatingTicket(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Mechanic Part Requests
          </h1>
          <p className="text-xs text-zinc-500">
            Approve part requests and pick a box to issue them. Stock updates only after you issue the parts.
          </p>
        </div>

        <Dialog open={ticketOpen} onOpenChange={setTicketOpen}>
          {isManagerOrAdmin && (
            <DialogTrigger asChild>
              <button
                type="button"
                className="inline-flex min-h-11 items-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800"
              >
                <Plus className="h-4 w-4" />
                New Service Job
              </button>
            </DialogTrigger>
          )}
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New Service Job</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleCreateTicket} className="space-y-3">
              <input
                required
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
                placeholder="Customer Name"
                className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
              />
              <input
                required
                value={custPhone}
                onChange={(e) => setCustPhone(e.target.value)}
                placeholder="Customer Phone"
                className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
              />
              <input
                required
                value={custAddress}
                onChange={(e) => setCustAddress(e.target.value)}
                placeholder="Site Address"
                className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  maxLength={2}
                  value={custStateCode}
                  onChange={(e) => setCustStateCode(e.target.value)}
                  placeholder="State (24)"
                  aria-label="Customer State Code"
                  className="min-h-11 rounded-md border border-zinc-300 px-3 font-mono text-sm"
                />
                <input
                  maxLength={15}
                  value={custGstin}
                  onChange={(e) => setCustGstin(e.target.value)}
                  placeholder="Customer GSTIN (Optional)"
                  aria-label="Customer GSTIN"
                  className="col-span-2 min-h-11 rounded-md border border-zinc-300 px-3 font-mono text-sm uppercase"
                />
              </div>
              <input
                required
                value={printerModel}
                onChange={(e) => setPrinterModel(e.target.value)}
                placeholder="Printer Model"
                className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
              />
              <input
                required
                value={issueSummary}
                onChange={(e) => setIssueSummary(e.target.value)}
                placeholder="Issue Summary"
                className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={mechId}
                  onChange={(e) => setMechId(e.target.value)}
                  className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 text-sm"
                >
                  {mechanics.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.empCode})
                    </option>
                  ))}
                </select>
                <select
                  value={whId}
                  onChange={(e) => setWhId(e.target.value)}
                  className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 text-sm"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={creatingTicket}
                className="min-h-11 w-full rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {creatingTicket ? "Assigning..." : "Create & Assign Ticket"}
              </button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <Tabs
        value={view}
        onValueChange={(v) => setView(v as "OPEN" | "RECONCILED" | "ALL")}
      >
        <TabsList>
          <TabsTrigger value="OPEN" className="min-h-10">
            Pending Approval
          </TabsTrigger>
          <TabsTrigger value="RECONCILED" className="min-h-10">
            Issued / History
          </TabsTrigger>
          <TabsTrigger value="ALL" className="min-h-10">
            All Requests
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="space-y-3">
        {requests.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-zinc-500">
              No mechanic part requests in this view.
            </CardContent>
          </Card>
        ) : (
          requests.map((req) => {
            const selectedProductId = prodMap[req.id] ?? req.productId;
            const selectedQty = qtyMap[req.id] ?? req.requestedQty;
            const candidateBoxes = activeBoxes.filter(
              (b) =>
                b.warehouseId === req.warehouseId &&
                b.productId === selectedProductId &&
                b.availableQty > 0
            );
            const selectedBoxId = boxMap[req.id] || candidateBoxes[0]?.id || "";

            return (
              <Card key={req.id}>
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm font-semibold">
                        <span className="font-mono">{req.ticket.ticketNo}</span> —{" "}
                        {req.mechanic.name} ({req.mechanic.empCode || "MECH"})
                      </CardTitle>
                      <p className="text-xs text-zinc-500">
                        Customer: {req.ticket.customerName} • WH:{" "}
                        <span className="font-mono">{req.warehouse.code}</span>
                      </p>
                    </div>
                    <StatusBadge status={req.status} />
                  </div>
                </CardHeader>

                <CardContent className="space-y-3">
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <span>
                      Requested Product:{" "}
                      <strong className="font-mono">{req.product.sku}</strong> (
                      {req.product.title})
                    </span>
                    <span className="font-mono tabular-nums">
                      Requested Qty: <strong>{req.requestedQty}</strong>
                    </span>
                    {req.approvedQty > 0 ? (
                      <span className="font-mono tabular-nums text-emerald-700">
                        Issued: <strong>{req.approvedQty}</strong>
                      </span>
                    ) : null}
                  </div>

                  {req.status === "PENDING" && (
                    <div className="grid gap-2.5 rounded-md border border-zinc-200 bg-zinc-50 p-3 sm:grid-cols-5">
                      <select
                        value={selectedProductId}
                        onChange={(e) => {
                          setProdMap((p) => ({ ...p, [req.id]: e.target.value }));
                          setBoxMap((b) => {
                            const next = { ...b };
                            delete next[req.id];
                            return next;
                          });
                        }}
                        aria-label="Change Product"
                        className="min-h-11 rounded-md border border-zinc-300 bg-white px-2.5 text-base sm:text-xs"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.sku} — {p.title}
                          </option>
                        ))}
                      </select>

                      <input
                        type="number"
                        min={1}
                        max={req.requestedQty}
                        value={selectedQty}
                        onChange={(e) =>
                          setQtyMap((q) => ({
                            ...q,
                            [req.id]: Number(e.target.value),
                          }))
                        }
                        aria-label="Quantity to Issue"
                        className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base tabular-nums sm:text-sm"
                      />

                      <div className="relative">
                        <ScanBarcode className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                        <input
                          value={scanInputMap[req.id] ?? ""}
                          onChange={(e) => applyDirectBoxScan(req, e.target.value)}
                          placeholder="Scan BX-..."
                          aria-label={`Scan Box Barcode ${req.id}`}
                          className="min-h-11 w-full rounded-md border border-zinc-300 bg-white pl-8 pr-2 font-mono text-base uppercase sm:text-xs"
                        />
                      </div>

                      <select
                        value={selectedBoxId}
                        onChange={(e) =>
                          setBoxMap((b) => ({ ...b, [req.id]: e.target.value }))
                        }
                        aria-label="Scan Box to Issue"
                        className="min-h-11 rounded-md border border-zinc-300 bg-white px-2.5 font-mono text-base sm:text-xs"
                      >
                        {candidateBoxes.length === 0 ? (
                          <option value="">No stock box in {req.warehouse.code}</option>
                        ) : (
                          candidateBoxes.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.barcode} (Avail: {b.availableQty})
                            </option>
                          ))
                        )}
                      </select>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void handleApprove(req)}
                          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-md bg-emerald-700 px-3 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {busyId === `approve-${req.id}` ? "Issuing..." : "Issue"}
                        </button>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void handleReject(req.id)}
                          className="inline-flex min-h-11 items-center justify-center gap-1 rounded-md border border-rose-300 bg-white px-3 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          {busyId === `reject-${req.id}` ? "..." : "Reject"}
                        </button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
