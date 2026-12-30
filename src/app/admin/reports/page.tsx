"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Download,
  Eye,
  FileDown,
  Printer,
  RefreshCw,
  Search,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ProductReviewData,
  ProductReviewDialog,
  ProductSpecRow,
} from "@/components/admin/product-review-dialog";
import { StatusBadge } from "@/components/status-badge";
import { formatInr } from "@/lib/utils";

interface WarehouseOpt {
  id: string;
  code: string;
  name: string;
}

interface StockSummaryRow {
  warehouseCode: string;
  warehouseName: string;
  sku: string;
  title: string;
  productType?: string;
  hsn?: string;
  gstRate?: number;
  unitPrice?: number;
  uom?: string;
  description?: string | null;
  specifications?: ProductSpecRow[] | null;
  imageDataUrl?: string | null;
  boxes: number;
  available: number;
  reservedMechanic: number;
  reservedOrder: number;
  inTransit: number;
  sold: number;
  damaged: number;
  availableValueInr: number;
}

interface BoxInventoryRow {
  id: string;
  barcode: string;
  lotNo: string;
  warehouseCode: string;
  sku: string;
  title: string;
  productType?: string;
  hsn?: string;
  gstRate?: number;
  unitPrice?: number;
  uom?: string;
  description?: string | null;
  specifications?: ProductSpecRow[] | null;
  imageDataUrl?: string | null;
  initialQty: number;
  availableQty: number;
  reservedMechanicQty?: number;
  reservedOrderQty?: number;
  inTransitQty?: number;
  lockedQty: number;
  soldQty: number;
  damagedQty: number;
  status: string;
}

interface MechanicCustodyRow {
  mechanicId: string;
  name: string;
  empCode: string;
  issued: number;
  returned: number;
  sold: number;
  damaged: number;
  openPending: number;
  penaltyTotal: number;
}

interface GstRegisterRow {
  id: string;
  invoiceNo: string;
  finalizedAt: string;
  sourceType: string;
  referenceNo: string;
  trackingNumber: string;
  warehouseCode: string;
  customerName: string;
  customerGstin: string;
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
  fileId: string;
}

interface MovementAuditRow {
  id: string;
  createdAt: string;
  movementType: string;
  barcode: string;
  warehouseCode: string;
  sku: string;
  qtyDelta: number;
  availableAfter: number;
  actorName: string;
  referenceType: string;
  referenceId: string;
  note: string;
}

type ReportTab = "stock" | "boxes" | "mechanics" | "gst" | "audit";

function csvEscape(val: unknown): string {
  const str = val === null || val === undefined ? "" : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsv(filename: string, headers: string[], rows: unknown[][]) {
  const lines = [
    headers.map(csvEscape).join(","),
    ...rows.map((r) => r.map(csvEscape).join(",")),
  ];
  const blob = new Blob([lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function AdminReportsPage() {
  const [activeTab, setActiveTab] = useState<ReportTab>("stock");
  const [warehouses, setWarehouses] = useState<WarehouseOpt[]>([]);
  const [warehouseId, setWarehouseId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sourceType, setSourceType] = useState("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [reviewProd, setReviewProd] = useState<ProductReviewData | null>(null);

  const [stockSummary, setStockSummary] = useState<StockSummaryRow[]>([]);
  const [boxInventory, setBoxInventory] = useState<BoxInventoryRow[]>([]);
  const [mechanicCustody, setMechanicCustody] = useState<MechanicCustodyRow[]>([]);
  const [gstRegister, setGstRegister] = useState<GstRegisterRow[]>([]);
  const [movementAudit, setMovementAudit] = useState<MovementAuditRow[]>([]);
  const [todayStamp, setTodayStamp] = useState("");

  useEffect(() => {
    setTodayStamp(new Date().toISOString().slice(0, 10));
  }, []);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (warehouseId) qs.set("warehouseId", warehouseId);
      if (dateFrom) qs.set("dateFrom", dateFrom);
      if (dateTo) qs.set("dateTo", dateTo);
      if (sourceType !== "ALL") qs.set("sourceType", sourceType);
      if (search.trim()) qs.set("search", search.trim());
      qs.set("tab", activeTab);

      const res = await fetch(`/api/admin/reports?${qs.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load reports");
      setWarehouses(json.warehouses || []);
      setStockSummary(json.stockSummary || []);
      setBoxInventory(json.boxInventory || []);
      setMechanicCustody(json.mechanicCustody || []);
      setGstRegister(json.gstRegister || []);
      setMovementAudit(json.movementAudit || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Report error");
    } finally {
      setLoading(false);
    }
  }, [activeTab, dateFrom, dateTo, search, sourceType, warehouseId]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  function handleExportCsv() {
    const stamp = new Date().toISOString().slice(0, 10);
    if (activeTab === "stock") {
      downloadCsv(
        `lisco-stock-summary-${stamp}.csv`,
        [
          "Warehouse",
          "SKU",
          "Title",
          "Total Boxes",
          "Available",
          "Mech Bag",
          "Order Lock",
          "In-Transit",
          "Sold",
          "Damaged",
          "Available Stock Value (INR)",
        ],
        stockSummary.map((r) => [
          r.warehouseCode,
          r.sku,
          r.title,
          r.boxes,
          r.available,
          r.reservedMechanic,
          r.reservedOrder,
          r.inTransit,
          r.sold,
          r.damaged,
          r.availableValueInr.toFixed(2),
        ])
      );
    } else if (activeTab === "boxes") {
      downloadCsv(
        `lisco-box-inventory-${stamp}.csv`,
        [
          "Box Barcode",
          "Lot No",
          "Warehouse",
          "SKU",
          "Title",
          "Initial",
          "Available",
          "Locked",
          "Sold",
          "Damaged",
          "Status",
        ],
        boxInventory.map((b) => [
          b.barcode,
          b.lotNo,
          b.warehouseCode,
          b.sku,
          b.title,
          b.initialQty,
          b.availableQty,
          b.lockedQty,
          b.soldQty,
          b.damagedQty,
          b.status,
        ])
      );
    } else if (activeTab === "mechanics") {
      downloadCsv(
        `lisco-mechanic-custody-${stamp}.csv`,
        [
          "Mechanic",
          "Emp Code",
          "Issued",
          "Returned",
          "Sold",
          "Damaged",
          "Open Pending",
          "Penalty Dues (INR)",
        ],
        mechanicCustody.map((m) => [
          m.name,
          m.empCode,
          m.issued,
          m.returned,
          m.sold,
          m.damaged,
          m.openPending,
          m.penaltyTotal.toFixed(2),
        ])
      );
    } else if (activeTab === "gst") {
      downloadCsv(
        `lisco-gst-register-${stamp}.csv`,
        [
          "Invoice No",
          "Date",
          "Source",
          "Reference",
          "Warehouse",
          "Customer",
          "Customer GSTIN",
          "Taxable",
          "CGST",
          "SGST",
          "IGST",
          "Total (INR)",
        ],
        gstRegister.map((g) => [
          g.invoiceNo,
          g.finalizedAt.slice(0, 10),
          g.sourceType,
          g.referenceNo,
          g.warehouseCode,
          g.customerName,
          g.customerGstin,
          g.subtotal.toFixed(2),
          g.cgstAmount.toFixed(2),
          g.sgstAmount.toFixed(2),
          g.igstAmount.toFixed(2),
          g.totalAmount.toFixed(2),
        ])
      );
    } else {
      downloadCsv(
        `lisco-stock-audit-${stamp}.csv`,
        [
          "Timestamp",
          "Movement",
          "Box",
          "Warehouse",
          "SKU",
          "Delta",
          "Available After",
          "Actor",
          "Reference",
          "Note",
        ],
        movementAudit.map((m) => [
          m.createdAt,
          m.movementType,
          m.barcode,
          m.warehouseCode,
          m.sku,
          m.qtyDelta,
          m.availableAfter,
          m.actorName,
          `${m.referenceType}:${m.referenceId}`,
          m.note,
        ])
      );
    }
    toast.success(`Exported ${activeTab} CSV`);
  }

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Reports &amp; Exports
          </h1>
          <p className="text-xs text-zinc-500">
            View stock totals, box details, mechanic parts, GST tax records, and stock activity history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-900 hover:bg-zinc-50"
          >
            <Download className="h-3.5 w-3.5 text-blue-700" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-800"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Report
          </button>
        </div>
      </div>

      {/* Filters */}
      <Card className="no-print">
        <CardContent className="grid gap-2.5 pt-4 sm:grid-cols-2 lg:grid-cols-6">
          <select
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            aria-label="Report Warehouse Filter"
            className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 text-base font-medium sm:text-xs"
          >
            <option value="">All Warehouses</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Date From"
            className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base sm:text-xs"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Date To"
            className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base sm:text-xs"
          />

          <select
            value={sourceType}
            onChange={(e) => setSourceType(e.target.value)}
            aria-label="Invoice Source Filter"
            className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 text-base font-medium sm:text-xs"
          >
            <option value="ALL">All Sources</option>
            <option value="ORDER">Customer Orders</option>
            <option value="MECHANIC">Mechanic Jobs</option>
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product, box ID, or invoice..."
              aria-label="Report Search"
              className="min-h-11 w-full rounded-md border border-zinc-300 bg-white pl-8 pr-3 font-mono text-base sm:text-xs"
            />
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadReports()}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </CardContent>
      </Card>

      <div className="hidden print:block border-b border-black pb-2">
        <h2 className="text-base font-bold">
          Lisco CRM Report — {activeTab.toUpperCase()}
        </h2>
        <p className="text-xs">
          {todayStamp ? `Generated: ${todayStamp}` : "Generated report"}
          {dateFrom ? ` • From: ${dateFrom}` : ""}
          {dateTo ? ` • To: ${dateTo}` : ""}
        </p>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as ReportTab)}
        className="space-y-4"
      >
        <TabsList className="no-print">
          <TabsTrigger value="stock" className="min-h-11">
            Stock Summary ({stockSummary.length})
          </TabsTrigger>
          <TabsTrigger value="boxes" className="min-h-11">
            Boxes ({boxInventory.length})
          </TabsTrigger>
          <TabsTrigger value="mechanics" className="min-h-11">
            Mechanic Parts ({mechanicCustody.length})
          </TabsTrigger>
          <TabsTrigger value="gst" className="min-h-11">
            GST Tax Register ({gstRegister.length})
          </TabsTrigger>
          <TabsTrigger value="audit" className="min-h-11">
            Stock History ({movementAudit.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="stock">
          <div className="no-print space-y-2 sm:hidden">
            {stockSummary.length === 0 ? (
              <Card>
                <CardContent className="py-6 text-center text-xs text-zinc-500">
                  No stock summary rows match filters.
                </CardContent>
              </Card>
            ) : (
              stockSummary.map((r) => (
                <Card key={`m-${r.warehouseCode}:${r.sku}`}>
                  <CardContent className="space-y-2 pt-3.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono font-semibold text-zinc-950">
                          {r.sku} • {r.warehouseCode}
                        </p>
                        <p className="text-[11px] text-zinc-500">{r.title}</p>
                      </div>
                      <strong className="font-mono tabular-nums text-emerald-700">
                        {formatInr(r.availableValueInr)}
                      </strong>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px] tabular-nums">
                      <div className="rounded bg-emerald-50 p-1.5 text-emerald-800">Avail: <strong>{r.available}</strong></div>
                      <div className="rounded bg-amber-50 p-1.5 text-amber-800">Mech: <strong>{r.reservedMechanic}</strong></div>
                      <div className="rounded bg-sky-50 p-1.5 text-sky-800">Ord: <strong>{r.reservedOrder}</strong></div>
                      <div className="rounded bg-violet-50 p-1.5 text-violet-800">Trf: <strong>{r.inTransit}</strong></div>
                      <div className="rounded bg-indigo-50 p-1.5 text-indigo-800">Sold: <strong>{r.sold}</strong></div>
                      <div className="rounded bg-rose-50 p-1.5 text-rose-800">Dmg: <strong>{r.damaged}</strong></div>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-zinc-200 bg-white sm:block print:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Warehouse</th>
                  <th className="px-3 py-2.5 font-semibold">Product</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Boxes</th>
                  <th className="px-3 py-2.5 text-right font-semibold">In Stock</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Mechanic</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Order</th>
                  <th className="px-3 py-2.5 text-right font-semibold">In Transit</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Sold</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Damaged</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Stock Value</th>
                  <th className="no-print px-3 py-2.5 text-right font-semibold">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {stockSummary.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-8 text-center text-zinc-500">
                      No stock summary rows match filters.
                    </td>
                  </tr>
                ) : (
                  stockSummary.map((r) => (
                    <tr key={`${r.warehouseCode}:${r.sku}`}>
                      <td className="px-3 py-2 font-mono font-semibold">{r.warehouseCode}</td>
                      <td className="px-3 py-2">
                        <span className="font-mono font-semibold">{r.sku}</span>
                        <p className="text-[11px] text-zinc-500">{r.title}</p>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{r.boxes}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                        {r.available}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{r.reservedMechanic}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{r.reservedOrder}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{r.inTransit}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{r.sold}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{r.damaged}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                        {formatInr(r.availableValueInr)}
                      </td>
                      <td className="no-print px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setReviewProd({
                              sku: r.sku,
                              title: r.title,
                              productType: r.productType,
                              hsn: r.hsn,
                              gstRate: r.gstRate,
                              unitPrice: r.unitPrice,
                              uom: r.uom,
                              description: r.description,
                              specifications: r.specifications,
                              imageDataUrl: r.imageDataUrl,
                              stock: {
                                boxes: r.boxes,
                                available: r.available,
                                reservedMechanic: r.reservedMechanic,
                                reservedOrder: r.reservedOrder,
                                inTransit: r.inTransit,
                                sold: r.sold,
                                damaged: r.damaged,
                              },
                            })
                          }
                          aria-label={`Review ${r.sku}`}
                          className="inline-flex min-h-8 items-center gap-1 rounded border border-zinc-300 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
                        >
                          <Eye className="h-3.5 w-3.5 text-blue-700" />
                          View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="boxes">
          <div className="no-print space-y-2 sm:hidden">
            {boxInventory.map((b) => (
              <Card key={`mb-${b.id}`}>
                <CardContent className="space-y-2 pt-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link
                        href={`/admin/inventory/scanner?barcode=${encodeURIComponent(b.barcode)}`}
                        className="font-mono font-semibold text-blue-700 hover:underline"
                      >
                        {b.barcode}
                      </Link>
                      <p className="font-mono text-[11px] text-zinc-500">
                        {b.warehouseCode} • {b.sku} {b.lotNo ? `• ${b.lotNo}` : ""}
                      </p>
                    </div>
                    <StatusBadge status={b.status} />
                  </div>
                  <div className="grid grid-cols-5 gap-1 font-mono text-[11px] tabular-nums">
                    <div className="rounded bg-zinc-50 p-1.5">Init: <strong>{b.initialQty}</strong></div>
                    <div className="rounded bg-emerald-50 p-1.5 text-emerald-800">Avl: <strong>{b.availableQty}</strong></div>
                    <div className="rounded bg-amber-50 p-1.5 text-amber-800">Lck: <strong>{b.lockedQty}</strong></div>
                    <div className="rounded bg-indigo-50 p-1.5 text-indigo-800">Sld: <strong>{b.soldQty}</strong></div>
                    <div className="rounded bg-rose-50 p-1.5 text-rose-800">Dmg: <strong>{b.damagedQty}</strong></div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-zinc-200 bg-white sm:block print:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Box ID</th>
                  <th className="px-3 py-2.5 font-semibold">Batch</th>
                  <th className="px-3 py-2.5 font-semibold">Warehouse</th>
                  <th className="px-3 py-2.5 font-semibold">Product</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Starting</th>
                  <th className="px-3 py-2.5 text-right font-semibold">In Stock</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Reserved</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Sold</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Damaged</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="no-print px-3 py-2.5 text-right font-semibold">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {boxInventory.map((b) => (
                  <tr key={b.id}>
                    <td className="px-3 py-2 font-mono font-semibold">
                      <Link
                        href={`/admin/inventory/scanner?barcode=${encodeURIComponent(b.barcode)}`}
                        className="text-blue-700 hover:underline"
                      >
                        {b.barcode}
                      </Link>
                    </td>
                    <td className="px-3 py-2 font-mono text-zinc-500">{b.lotNo || "—"}</td>
                    <td className="px-3 py-2 font-mono">{b.warehouseCode}</td>
                    <td className="px-3 py-2 font-mono">{b.sku}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{b.initialQty}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                      {b.availableQty}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{b.lockedQty}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{b.soldQty}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{b.damagedQty}</td>
                    <td className="px-3 py-2">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="no-print px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setReviewProd({
                            sku: b.sku,
                            title: b.title,
                            productType: b.productType,
                            hsn: b.hsn,
                            gstRate: b.gstRate,
                            unitPrice: b.unitPrice,
                            uom: b.uom,
                            description: b.description,
                            specifications: b.specifications,
                            imageDataUrl: b.imageDataUrl,
                            stock: {
                              initial: b.initialQty,
                              available: b.availableQty,
                              reservedMechanic: b.reservedMechanicQty ?? 0,
                              reservedOrder: b.reservedOrderQty ?? 0,
                              inTransit: b.inTransitQty ?? 0,
                              sold: b.soldQty,
                              damaged: b.damagedQty,
                            },
                          })
                        }
                        aria-label={`Review ${b.sku}`}
                        className="inline-flex min-h-8 items-center gap-1 rounded border border-zinc-300 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
                      >
                        <Eye className="h-3.5 w-3.5 text-blue-700" />
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="mechanics">
          <div className="no-print space-y-2 sm:hidden">
            {mechanicCustody.map((m) => (
              <Card key={`mm-${m.mechanicId}`}>
                <CardContent className="space-y-2 pt-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-zinc-950">{m.name}</span>
                    <span className="font-mono text-[11px] text-zinc-500">{m.empCode || "—"}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px] tabular-nums">
                    <div className="rounded bg-zinc-50 p-1.5">Iss: <strong>{m.issued}</strong></div>
                    <div className="rounded bg-emerald-50 p-1.5">Ret: <strong>{m.returned}</strong></div>
                    <div className="rounded bg-indigo-50 p-1.5">Sold: <strong>{m.sold}</strong></div>
                    <div className="rounded bg-rose-50 p-1.5">Dmg: <strong>{m.damaged}</strong></div>
                    <div className="rounded bg-amber-50 p-1.5 text-amber-800">Pend: <strong>{m.openPending}</strong></div>
                    <div className="rounded bg-rose-50 p-1.5 text-rose-700 font-semibold">{formatInr(m.penaltyTotal)}</div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-zinc-200 bg-white sm:block print:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Mechanic</th>
                  <th className="px-3 py-2.5 font-semibold">Emp Code</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Issued</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Returned</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Sold</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Damaged</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Open Pending</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Penalty Dues</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {mechanicCustody.map((m) => (
                  <tr key={m.mechanicId}>
                    <td className="px-3 py-2 font-medium">{m.name}</td>
                    <td className="px-3 py-2 font-mono">{m.empCode || "—"}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{m.issued}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{m.returned}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{m.sold}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{m.damaged}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold text-amber-700 tabular-nums">
                      {m.openPending}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold text-rose-700 tabular-nums">
                      {formatInr(m.penaltyTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="gst">
          <div className="no-print space-y-2 sm:hidden">
            {gstRegister.map((g) => (
              <Card key={`mg-${g.id}`}>
                <CardContent className="space-y-2 pt-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono font-semibold text-zinc-950">{g.invoiceNo}</p>
                      <p className="text-[11px] text-zinc-500">
                        {g.finalizedAt.slice(0, 10)} • {g.warehouseCode} • {g.referenceNo}
                      </p>
                    </div>
                    <StatusBadge status={g.sourceType} />
                  </div>
                  <p className="font-medium text-zinc-900">
                    {g.customerName} <span className="font-mono text-[11px] text-zinc-500">{g.customerGstin}</span>
                  </p>
                  <div className="flex items-center justify-between gap-2 rounded border border-zinc-200 bg-zinc-50 p-2 font-mono tabular-nums">
                    <span>Taxable {formatInr(g.subtotal)}</span>
                    <strong className="text-zinc-950">{formatInr(g.totalAmount)}</strong>
                  </div>
                  <a
                    href={`/api/files/${g.fileId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded border border-zinc-300 bg-white text-xs font-medium text-zinc-900 hover:bg-zinc-50"
                  >
                    <FileDown className="h-3.5 w-3.5 text-blue-700" />
                    Download PDF
                  </a>
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-zinc-200 bg-white sm:block print:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Invoice No</th>
                  <th className="px-3 py-2.5 font-semibold">Source</th>
                  <th className="px-3 py-2.5 font-semibold">Customer / GSTIN</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Taxable</th>
                  <th className="px-3 py-2.5 text-right font-semibold">CGST</th>
                  <th className="px-3 py-2.5 text-right font-semibold">SGST</th>
                  <th className="px-3 py-2.5 text-right font-semibold">IGST</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Total</th>
                  <th className="no-print px-3 py-2.5 text-right font-semibold">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {gstRegister.map((g) => (
                  <tr key={g.id}>
                    <td className="px-3 py-2 font-mono font-semibold">
                      {g.invoiceNo}
                      <p className="text-[11px] font-normal text-zinc-500">
                        {g.finalizedAt.slice(0, 10)} • {g.warehouseCode}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={g.sourceType} />
                      <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
                        {g.referenceNo}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      <p className="font-medium">{g.customerName}</p>
                      <p className="font-mono text-[11px] text-zinc-500">
                        {g.customerGstin}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatInr(g.subtotal)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatInr(g.cgstAmount)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatInr(g.sgstAmount)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatInr(g.igstAmount)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                      {formatInr(g.totalAmount)}
                    </td>
                    <td className="no-print px-3 py-2 text-right">
                      <a
                        href={`/api/files/${g.fileId}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-8 items-center gap-1 rounded border border-zinc-300 px-2 text-[11px] font-medium hover:bg-zinc-100"
                      >
                        <FileDown className="h-3 w-3 text-blue-700" />
                        PDF
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="audit">
          <div className="no-print space-y-2 sm:hidden">
            {movementAudit.map((m) => (
              <Card key={`ma-${m.id}`}>
                <CardContent className="space-y-1.5 pt-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/admin/inventory/scanner?barcode=${encodeURIComponent(m.barcode)}`}
                      className="font-mono font-semibold text-blue-700 hover:underline"
                    >
                      {m.barcode}
                    </Link>
                    <StatusBadge status={m.movementType} />
                  </div>
                  <p className="font-mono text-[11px] text-zinc-500">
                    {m.createdAt.slice(0, 19).replace("T", " ")} • {m.warehouseCode} • {m.sku}
                  </p>
                  <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                    <span>Delta: <strong>{m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta}</strong></span>
                    <span>Avail: <strong>{m.availableAfter}</strong></span>
                  </div>
                  <p className="text-[11px] text-zinc-600">{m.actorName} — {m.note}</p>
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-zinc-200 bg-white sm:block print:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Time</th>
                  <th className="px-3 py-2.5 font-semibold">Action</th>
                  <th className="px-3 py-2.5 font-semibold">Box / Product</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Change</th>
                  <th className="px-3 py-2.5 text-right font-semibold">In Stock</th>
                  <th className="px-3 py-2.5 font-semibold">Updated By</th>
                  <th className="px-3 py-2.5 font-semibold">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {movementAudit.map((m) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2 font-mono text-[11px] text-zinc-500">
                      {m.createdAt.slice(0, 19).replace("T", " ")}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={m.movementType} />
                    </td>
                    <td className="px-3 py-2 font-mono">
                      <Link
                        href={`/admin/inventory/scanner?barcode=${encodeURIComponent(m.barcode)}`}
                        className="font-semibold text-blue-700 hover:underline"
                      >
                        {m.barcode}
                      </Link>
                      <p className="text-[11px] text-zinc-500">
                        {m.warehouseCode} • {m.sku}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                      {m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {m.availableAfter}
                    </td>
                    <td className="px-3 py-2">{m.actorName}</td>
                    <td className="px-3 py-2 text-zinc-600">{m.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>
      </Tabs>
      <ProductReviewDialog
        product={reviewProd}
        open={Boolean(reviewProd)}
        onOpenChange={(o) => !o && setReviewProd(null)}
      />
    </div>
  );
}
