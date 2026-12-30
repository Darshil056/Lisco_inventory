"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import {
  AlertTriangle,
  FileDown,
  FilterX,
  Plus,
  ScanBarcode,
  ShoppingCart,
  Truck,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import { useAdminSession } from "@/components/admin/admin-session-context";
import { StatusBadge } from "@/components/status-badge";

interface OrderRow {
  id: string;
  orderNumber: string;
  medusaOrderId: string;
  customerName: string;
  shippingAddress: string;
  status: string;
  courierName: string | null;
  trackingNumber: string | null;
  warehouse: { id: string; code: string };
  items: Array<{
    id: string;
    productId: string;
    qtyOrdered: number;
    qtyReserved: number;
    qtyPacked: number;
    product: { id: string; sku: string; title: string };
    allocations: Array<{
      qtyReserved: number;
      boxBatch: { barcode: string };
    }>;
  }>;
  invoices: Array<{
    id: string;
    invoiceNo: string;
    privateFiles: Array<{ id: string }>;
  }>;
}

interface ActiveBoxOpt {
  id: string;
  barcode: string;
  warehouseId: string;
  productId: string;
  availableQty: number;
  reservedOrderQty: number;
  warehouse: { id: string; code: string };
  product: { id: string; sku: string; title: string };
}

interface WarehouseOpt {
  id: string;
  code: string;
  name: string;
}

interface ProductOpt {
  id: string;
  sku: string;
  title: string;
}

const createOrderSchema = z.object({
  orderNumber: z.string().optional(),
  warehouseId: z.string().min(1, "Warehouse is required"),
  productId: z.string().min(1, "Product is required"),
  qty: z.coerce.number().int().min(1, "Qty must be at least 1"),
  customerName: z.string().min(2, "Customer Name is required"),
  stateCode: z.string().length(2, "2-digit state code"),
  shippingAddress: z.string().min(4, "Shipping Address is required"),
});

type CreateOrderValues = z.infer<typeof createOrderSchema>;

function OrdersContent() {
  const { isManagerOrAdmin } = useAdminSession();
  const searchParams = useSearchParams();
  const queryBarcode = (searchParams.get("barcode") || "").trim().toUpperCase();

  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseOpt[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [activeBoxes, setActiveBoxes] = useState<ActiveBoxOpt[]>([]);
  const [barcodeFilter, setBarcodeFilter] = useState(queryBarcode);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [scannerOrderId, setScannerOrderId] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    resetField,
    watch,
    formState: { isSubmitting },
  } = useForm<CreateOrderValues>({
    resolver: zodResolver(createOrderSchema),
    defaultValues: {
      orderNumber: "",
      warehouseId: "",
      productId: "",
      qty: 2,
      customerName: "",
      stateCode: "24",
      shippingAddress: "",
    },
  });

  const selectedWarehouseId = watch("warehouseId");
  const selectedProductId = watch("productId");

  const [courierMap, setCourierMap] = useState<Record<string, string>>({});
  const [trackingMap, setTrackingMap] = useState<Record<string, string>>({});
  const [scanMap, setScanMap] = useState<Record<string, string>>({});

  useEffect(() => {
    setBarcodeFilter(queryBarcode);
  }, [queryBarcode]);

  const loadOrders = useCallback(async () => {
    try {
      const res = await fetch("/api/orders/dispatch", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load orders");
      const loadedWarehouses = json.warehouses || [];
      const loadedProducts = json.products || [];
      setOrders(json.orders || []);
      setWarehouses(loadedWarehouses);
      setProducts(loadedProducts);
      setActiveBoxes(json.activeBoxes || []);
      if (loadedWarehouses[0]?.id && !getValues("warehouseId")) {
        setValue("warehouseId", loadedWarehouses[0].id);
      }
      if (loadedProducts[0]?.id && !getValues("productId")) {
        setValue("productId", loadedProducts[0].id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Load error");
    }
  }, [getValues, setValue]);

  useEffect(() => {
    if (warehouses.length > 0 && !getValues("warehouseId")) {
      setValue("warehouseId", warehouses[0].id);
    }
  }, [warehouses, getValues, setValue]);

  useEffect(() => {
    if (products.length > 0 && !getValues("productId")) {
      setValue("productId", products[0].id);
    }
  }, [products, getValues, setValue]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const filterBox = useMemo(() => {
    if (!barcodeFilter) return null;
    return (
      activeBoxes.find((b) => b.barcode.toUpperCase() === barcodeFilter) ?? null
    );
  }, [activeBoxes, barcodeFilter]);

  const matchingOrderIds = useMemo(() => {
    if (!barcodeFilter) return new Set<string>();
    return new Set(
      orders
        .filter((o) =>
          o.items.some((it) =>
            it.allocations.some(
              (a) => a.boxBatch.barcode.toUpperCase() === barcodeFilter
            )
          )
        )
        .map((o) => o.id)
    );
  }, [orders, barcodeFilter]);

  const visibleOrders = useMemo(() => {
    if (!barcodeFilter) return orders;
    const allocatedMatches = orders.filter((o) => matchingOrderIds.has(o.id));
    const hasPendingAllocated = allocatedMatches.some(
      (o) => o.status === "RESERVED" || o.status === "PACKED"
    );
    if (hasPendingAllocated) return allocatedMatches;
    const pendingOrders = orders.filter(
      (o) => o.status === "RESERVED" || o.status === "PACKED"
    );
    const seen = new Set(allocatedMatches.map((o) => o.id));
    return [...allocatedMatches, ...pendingOrders.filter((o) => !seen.has(o.id))];
  }, [orders, barcodeFilter, matchingOrderIds]);

  const onCreateOrder = handleSubmit(
    async (values) => {
      const resolvedOrderNumber =
        values.orderNumber?.trim() ||
        `ORD-${Math.floor(1000 + Math.random() * 9000)}`;
      try {
        const res = await fetch("/api/orders/dispatch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "CREATE_ORDER",
            orderNumber: resolvedOrderNumber,
            warehouseId: values.warehouseId,
            customerName: values.customerName,
            shippingAddress: values.shippingAddress,
            placeOfSupplyStateCode: values.stateCode,
            items: [{ productId: values.productId, qty: values.qty }],
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to lock order");
        toast.success(
          `Order ${json.order.orderNumber} created — stock reserved and online store updated`
        );
        resetField("orderNumber");
        resetField("customerName");
        resetField("shippingAddress");
        await loadOrders();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Order error");
      }
    },
    (errors) => {
      const firstError = Object.values(errors)[0]?.message;
      toast.error(firstError || "Please check order form fields");
    }
  );

  async function handleCancel(salesOrderId: string) {
    setBusyId(`cancel-${salesOrderId}`);
    try {
      const res = await fetch("/api/orders/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CANCEL_ORDER", salesOrderId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Cancel failed");
      toast.info("Order cancelled and reserved stock returned to available inventory");
      await loadOrders();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusyId(null);
    }
  }

  function orderMatchesBox(order: OrderRow, box: ActiveBoxOpt | null): boolean {
    if (!box) return false;
    return (
      order.warehouse.id === box.warehouseId &&
      order.items.some((it) => it.product.id === box.productId)
    );
  }

  function getDefaultScanString(order: OrderRow): string {
    if (
      barcodeFilter &&
      !matchingOrderIds.has(order.id) &&
      filterBox &&
      orderMatchesBox(order, filterBox)
    ) {
      const matchingItem = order.items.find(
        (it) => it.product.id === filterBox.productId
      );
      const qty = Math.min(
        matchingItem?.qtyOrdered ?? 1,
        filterBox.availableQty || matchingItem?.qtyOrdered || 1
      );
      return `${barcodeFilter}:${qty}`;
    }
    return order.items
      .flatMap((it) =>
        it.allocations.map((a) => `${a.boxBatch.barcode}:${a.qtyReserved}`)
      )
      .join(", ");
  }

  function handleOrderBoxScan(order: OrderRow, scannedCode: string) {
    const barcode = scannedCode.trim().toUpperCase();
    const box = activeBoxes.find((b) => b.barcode.toUpperCase() === barcode);
    if (!box) {
      toast.error(`Box ${barcode} is not an active shelf box`);
      return;
    }
    if (box.warehouseId !== order.warehouse.id) {
      toast.error(
        `Box ${barcode} is in ${box.warehouse.code}, expected ${order.warehouse.code}`
      );
      return;
    }
    const matchingItem = order.items.find((it) => it.product.id === box.productId);
    if (!matchingItem) {
      toast.error(
        `Box ${barcode} SKU (${box.product.sku}) does not belong to order ${order.orderNumber}`
      );
      return;
    }
    const alreadyAllocatedInBox =
      matchingItem.allocations.find(
        (a) => a.boxBatch.barcode.toUpperCase() === barcode
      )?.qtyReserved ?? 0;
    const maxForBox = box.availableQty + alreadyAllocatedInBox;
    if (maxForBox < 1) {
      toast.error(`Box ${barcode} has 0 available units`);
      return;
    }

    const currentStr = (scanMap[order.id] ?? getDefaultScanString(order)).trim();
    const parts = currentStr
      ? currentStr
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean)
      : [];
    const existingIdx = parts.findIndex((p) =>
      p.toUpperCase().startsWith(`${barcode}:`)
    );
    const takeQty = Math.min(matchingItem.qtyOrdered, maxForBox);
    if (existingIdx >= 0) {
      const [, prevQ] = parts[existingIdx].split(":");
      const nextQ = Math.min(maxForBox, (Number(prevQ) || 0) + 1);
      parts[existingIdx] = `${barcode}:${nextQ}`;
    } else {
      parts.push(`${barcode}:${takeQty}`);
    }
    setScanMap((m) => ({ ...m, [order.id]: parts.join(", ") }));
    toast.success(`Added ${barcode} (${box.product.sku}) to pack list`);
  }

  async function handleDispatchAndInvoice(order: OrderRow) {
    const courierName = (courierMap[order.id] ?? order.courierName ?? "").trim();
    const trackingNumber = (trackingMap[order.id] ?? order.trackingNumber ?? "").trim();
    if (!courierName || !trackingNumber) {
      toast.error("Courier Name and Tracking Number are mandatory before dispatch");
      return;
    }

    const effectiveScan = (scanMap[order.id] ?? getDefaultScanString(order)).trim();
    const scannedBoxes = effectiveScan
      ? effectiveScan.split(",").map((part) => {
          const [barcode, q] = part.trim().split(":");
          return {
            barcode: barcode.trim().toUpperCase(),
            qty: Number(q || order.items[0]?.qtyOrdered || 1),
          };
        })
      : order.items.flatMap((it) =>
          it.allocations.map((a) => ({
            barcode: a.boxBatch.barcode,
            qty: a.qtyReserved,
          }))
        );

    setBusyId(`dispatch-${order.id}`);
    try {
      const action = isManagerOrAdmin ? "DISPATCH_AND_INVOICE" : "PACK_ORDER";
      const res = await fetch("/api/orders/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          salesOrderId: order.id,
          courierName,
          trackingNumber,
          scannedBoxes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Dispatch failed");
      if (!isManagerOrAdmin) {
        toast.success(
          `Order ${order.orderNumber} packed & tracking saved — ready for Admin GST Invoice`
        );
      } else if (json.invoice?.pdfError) {
        toast.warning(
          `Invoiced (${json.invoice.invoiceNo}) — PDF failed, regenerate from Invoices`
        );
      } else {
        toast.success(
          `Invoiced (${json.invoice.invoiceNo}) — items marked sold and tracking synced`
        );
      }
      await loadOrders();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Dispatch error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          Customer Orders &amp; Dispatch
        </h1>
        <p className="text-xs text-zinc-500">
          Reserve stock for orders, scan boxes while packing, add courier tracking details, and generate the GST invoice.
        </p>
      </div>

      {barcodeFilter && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-300 bg-sky-50 px-4 py-3 text-xs text-sky-950">
          <div className="flex items-center gap-2">
            <ScanBarcode className="h-4 w-4 text-sky-700" />
            <span>
              Filtered by Box:{" "}
              <strong className="font-mono">{barcodeFilter}</strong>{" "}
              {filterBox
                ? `(${filterBox.warehouse.code} • ${filterBox.product.sku} • In Stock: ${filterBox.availableQty})`
                : ""}
              {matchingOrderIds.size > 0
                ? ` — ${matchingOrderIds.size} matching order(s)`
                : " — showing matching warehouse and product orders"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setBarcodeFilter("")}
            className="inline-flex min-h-9 items-center gap-1 rounded-md border border-sky-300 bg-white px-2.5 font-medium text-sky-900 hover:bg-sky-100"
          >
            <FilterX className="h-3.5 w-3.5" />
            Clear Box Filter
          </button>
        </div>
      )}

      {isManagerOrAdmin && (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <ShoppingCart className="h-4 w-4 text-sky-700" />
            New Customer Order
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={onCreateOrder} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-12">
            <div className="space-y-1 lg:col-span-2">
              <label className="block text-xs font-medium text-zinc-600">
                Order No (Optional)
              </label>
              <input
                {...register("orderNumber")}
                placeholder="e.g. ORD-1001"
                className="min-h-11 w-full min-w-0 rounded-md border border-zinc-300 px-3 font-mono text-base uppercase sm:text-sm"
              />
            </div>

            <div className="space-y-1 lg:col-span-2">
              <label className="block text-xs font-medium text-zinc-600">
                Warehouse
              </label>
              <select
                value={selectedWarehouseId}
                onChange={(e) => setValue("warehouseId", e.target.value)}
                className="min-h-11 w-full min-w-0 rounded-md border border-zinc-300 bg-white px-3 text-base sm:text-sm"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1 lg:col-span-4">
              <label className="block text-xs font-medium text-zinc-600">
                Product
              </label>
              <select
                value={selectedProductId}
                onChange={(e) => setValue("productId", e.target.value)}
                className="min-h-11 w-full min-w-0 rounded-md border border-zinc-300 bg-white px-3 text-base sm:text-sm"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} — {p.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1 lg:col-span-1">
              <label className="block text-xs font-medium text-zinc-600">
                Qty
              </label>
              <input
                required
                type="number"
                min={1}
                {...register("qty")}
                placeholder="Qty"
                className="min-h-11 w-full min-w-0 rounded-md border border-zinc-300 px-3 font-mono text-base tabular-nums"
              />
            </div>

            <div className="space-y-1 lg:col-span-3">
              <label className="block text-xs font-medium text-zinc-600">
                Customer Name
              </label>
              <input
                required
                {...register("customerName")}
                placeholder="Enter customer name"
                className="min-h-11 w-full min-w-0 rounded-md border border-zinc-300 px-3 text-base sm:text-sm"
              />
            </div>

            <div className="space-y-1 lg:col-span-2">
              <label className="block text-xs font-medium text-zinc-600">
                State Code
              </label>
              <input
                required
                maxLength={2}
                {...register("stateCode")}
                placeholder="24"
                aria-label="State Code"
                className="min-h-11 w-full min-w-0 rounded-md border border-zinc-300 px-3 font-mono text-base sm:text-sm"
              />
            </div>

            <div className="space-y-1 lg:col-span-7">
              <label className="block text-xs font-medium text-zinc-600">
                Shipping Address
              </label>
              <input
                required
                {...register("shippingAddress")}
                placeholder="Enter full shipping address"
                className="min-h-11 w-full min-w-0 rounded-md border border-zinc-300 px-3 text-base sm:text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !selectedWarehouseId || !selectedProductId}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-sky-700 px-4 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50 sm:col-span-2 lg:col-span-3"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {isSubmitting ? "Creating..." : "Create Order & Reserve Stock"}
              </span>
            </button>
          </form>
        </CardContent>
      </Card>
      )}

      <div className="space-y-3">
        {visibleOrders.map((order) => {
          const isHighlighted = Boolean(barcodeFilter && matchingOrderIds.has(order.id));
          const hasMismatchFilter = Boolean(
            barcodeFilter &&
              !matchingOrderIds.has(order.id) &&
              (order.status === "RESERVED" || order.status === "PACKED") &&
              (!filterBox || !orderMatchesBox(order, filterBox))
          );

          return (
            <Card
              key={order.id}
              className={isHighlighted ? "border-sky-400 ring-1 ring-sky-300" : undefined}
            >
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm font-semibold">
                      <span className="font-mono">{order.orderNumber}</span> •{" "}
                      {order.customerName}
                    </CardTitle>
                    <p className="text-xs text-zinc-500">
                      WH: <span className="font-mono">{order.warehouse.code}</span> •{" "}
                      {order.shippingAddress}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {hasMismatchFilter && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
                        <AlertTriangle className="h-3 w-3" />
                        Box {barcodeFilter} is for a different warehouse or product
                      </span>
                    )}
                    <StatusBadge status={order.status} />
                  </div>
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
                        Qty: <strong>{it.qtyOrdered}</strong> • Boxes:{" "}
                        {it.allocations
                          .map((a) => `${a.boxBatch.barcode}:${a.qtyReserved}`)
                          .join(", ")}
                      </span>
                    </div>
                  ))}
                </div>

                {(order.status === "RESERVED" || order.status === "PACKED") && (
                  <div className="space-y-2.5 rounded-md border border-zinc-200 bg-zinc-50 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-600">
                        Pack Boxes &amp; Add Shipping Details
                      </span>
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
                          : "Scan Box"}
                      </button>
                    </div>

                    {scannerOrderId === order.id && (
                      <BarcodeScanner
                        autoFocus
                        continuous
                        buttonLabel="Add Box"
                        placeholder={`Scan box in ${order.warehouse.code}...`}
                        onScan={(b) => handleOrderBoxScan(order, b)}
                      />
                    )}

                    <div className="grid gap-2.5 sm:grid-cols-4">
                      <input
                        value={scanMap[order.id] ?? getDefaultScanString(order)}
                        onChange={(e) =>
                          setScanMap((m) => ({ ...m, [order.id]: e.target.value }))
                        }
                        placeholder="BX-2026-00001:2"
                        className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base uppercase sm:text-xs"
                      />
                      <input
                        value={courierMap[order.id] ?? order.courierName ?? ""}
                        onChange={(e) =>
                          setCourierMap((m) => ({ ...m, [order.id]: e.target.value }))
                        }
                        placeholder="Courier (e.g. BlueDart)"
                        className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 text-base sm:text-sm"
                      />
                      <input
                        value={trackingMap[order.id] ?? order.trackingNumber ?? ""}
                        onChange={(e) =>
                          setTrackingMap((m) => ({ ...m, [order.id]: e.target.value }))
                        }
                        placeholder="Tracking # (Mandatory)"
                        className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base uppercase sm:text-sm"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void handleDispatchAndInvoice(order)}
                          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                        >
                          <Truck className="h-3.5 w-3.5" />
                          {busyId === `dispatch-${order.id}`
                            ? "Saving..."
                            : isManagerOrAdmin
                            ? "Dispatch & Invoice"
                            : "Pack & Save Tracking"}
                        </button>
                        {isManagerOrAdmin && (
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void handleCancel(order.id)}
                            className="inline-flex min-h-11 items-center justify-center rounded-md border border-rose-300 bg-white px-3 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                            title="Cancel Order & Release Lock"
                          >
                            <XCircle className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    {!isManagerOrAdmin && order.status === "PACKED" && (
                      <p className="text-xs font-medium text-amber-800">
                        Packed — Awaiting Manager/Admin GST Invoice
                      </p>
                    )}
                  </div>
                )}

                {order.status === "DISPATCHED" && order.invoices[0] && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
                    <span className="font-mono">
                      Courier: {order.courierName} • Tracking: {order.trackingNumber} • Invoice:{" "}
                      <strong>{order.invoices[0].invoiceNo}</strong>
                    </span>
                    <a
                      href={`/api/files/${
                        order.invoices[0].privateFiles[0]?.id ?? order.invoices[0].id
                      }`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold underline"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      GST Invoice PDF
                    </a>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

export default function OrdersPage() {
  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-lg bg-zinc-200" />}>
      <OrdersContent />
    </Suspense>
  );
}
