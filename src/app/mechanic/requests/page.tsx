"use client";

import { useCallback, useEffect, useState } from "react";
import { FileDown, RefreshCw } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";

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

export default function MechanicRequestsPage() {
  const [partRequests, setPartRequests] = useState<PartReqItem[]>([]);
  const [billingRequests, setBillingRequests] = useState<BillingReqItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/mechanic/portal", { cache: "no-store" });
      const json = await res.json();
      if (res.ok) {
        setPartRequests(json.partRequests || []);
        setBillingRequests(json.billingRequests || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-zinc-950">My Requests</h1>
          <p className="text-xs text-zinc-500">
            Track part issuances &amp; office GST billing confirmations.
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
                <span className="font-mono">{r.product.sku}</span> — {r.product.title}
              </p>
              <div className="flex items-center gap-4 font-mono text-xs tabular-nums text-zinc-600">
                <span>Req: {r.requestedQty}</span>
                <span>Approved/Issued: {r.approvedQty}</span>
              </div>
            </div>
          ))
        )}
      </section>

      <section className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Billing Confirmations ({billingRequests.length})
        </h2>
        {billingRequests.length === 0 ? (
          <div className="rounded-lg border border-zinc-200 bg-white p-5 text-center text-xs text-zinc-500">
            No billing confirmation requests yet.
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
    </div>
  );
}
