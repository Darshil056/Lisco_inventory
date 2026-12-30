"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { PackagePlus, Pencil, Plus, Search } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  StickerItem,
  StickerPrintSheet,
} from "@/components/admin/sticker-print-sheet";
import { StatusBadge } from "@/components/status-badge";

interface WarehouseOpt {
  id: string;
  code: string;
  name: string;
}

interface ProductOpt {
  id: string;
  sku: string;
  title: string;
  hsn: string;
  uom: string;
  unitPrice: string;
  gstRate: string;
}

interface RecentBox {
  id: string;
  barcode: string;
  initialQty: number;
  availableQty: number;
  status: string;
  lotNo: string | null;
  warehouse: { code: string };
  product: { sku: string; title: string };
}

export default function IncomingIntakePage() {
  const [warehouses, setWarehouses] = useState<WarehouseOpt[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [recentBoxes, setRecentBoxes] = useState<RecentBox[]>([]);
  const [warehouseId, setWarehouseId] = useState("");
  const [productId, setProductId] = useState("");
  const [productQuery, setProductQuery] = useState("");
  const [boxCount, setBoxCount] = useState(5);
  const [qtyPerBox, setQtyPerBox] = useState(10);
  const [lotNo, setLotNo] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [stickers, setStickers] = useState<StickerItem[]>([]);

  // Box table search & status filter
  const [boxSearch, setBoxSearch] = useState("");
  const [boxStatus, setBoxStatus] = useState("ALL");

  // Inline new SKU modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [newSku, setNewSku] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newHsn, setNewHsn] = useState("84439959");
  const [newGstRate, setNewGstRate] = useState("18");
  const [newPrice, setNewPrice] = useState("4500");

  // Edit SKU modal
  const [editProd, setEditProd] = useState<ProductOpt | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (boxSearch.trim()) qs.set("boxSearch", boxSearch.trim());
      if (boxStatus !== "ALL") qs.set("boxStatus", boxStatus);
      const res = await fetch(`/api/inventory/intake?${qs.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load intake data");
      setWarehouses(json.warehouses || []);
      setProducts(json.products || []);
      setRecentBoxes(json.recentBoxes || []);
      if (json.warehouses?.[0]?.id) {
        setWarehouseId((prev) => prev || json.warehouses[0].id);
      }
      if (json.products?.[0]?.id) {
        setProductId((prev) => prev || json.products[0].id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Load error");
    }
  }, [boxSearch, boxStatus]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.sku.toLowerCase().includes(q) || p.title.toLowerCase().includes(q)
    );
  }, [products, productQuery]);

  useEffect(() => {
    if (
      filteredProducts.length > 0 &&
      !filteredProducts.some((p) => p.id === productId)
    ) {
      setProductId(filteredProducts[0].id);
    }
  }, [filteredProducts, productId]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) ?? null,
    [products, productId]
  );

  async function handleIntakeSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/inventory/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "INTAKE",
          warehouseId,
          productId,
          boxCount,
          qtyPerBox,
          lotNo: lotNo || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Intake failed");
      setStickers(json.stickers || []);
      toast.success(
        `Created ${json.boxes.length} boxes (${json.totalUnits} units) & queued Medusa stock push`
      );
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Intake error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    setSavingProduct(true);
    try {
      const res = await fetch("/api/inventory/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_PRODUCT",
          sku: newSku,
          title: newTitle,
          hsn: newHsn,
          gstRate: Number(newGstRate),
          unitPrice: Number(newPrice),
          uom: "NOS",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create product");
      toast.success(`SKU ${json.product.sku} created in Medusa & cached locally`);
      setProductModalOpen(false);
      setNewSku("");
      setNewTitle("");
      setProductQuery("");
      await loadData();
      setProductId(json.product.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setSavingProduct(false);
    }
  }

  async function handleUpdateProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!editProd) return;
    setSavingProduct(true);
    try {
      const res = await fetch("/api/inventory/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_PRODUCT",
          productId: editProd.id,
          title: editProd.title,
          hsn: editProd.hsn,
          gstRate: Number(editProd.gstRate),
          unitPrice: Number(editProd.unitPrice),
          uom: editProd.uom,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update SKU");
      toast.success(`Updated SKU ${json.product.sku}`);
      setEditProd(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setSavingProduct(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Module 2: Bulk Box Intake &amp; Barcode Stickers
          </h1>
          <p className="text-xs text-zinc-500">
            Creates atomic BoxBatch rows (<span className="font-mono">BX-YYYY-NNNNN</span>), 1 Code 128 + QR sticker per box, and pushes +Available to Medusa.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {selectedProduct && (
            <button
              type="button"
              onClick={() => setEditProd({ ...selectedProduct })}
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-zinc-300 bg-white px-3.5 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
            >
              <Pencil className="h-4 w-4 text-zinc-600" />
              Edit Selected SKU
            </button>
          )}
          <Dialog open={productModalOpen} onOpenChange={setProductModalOpen}>
            <DialogTrigger asChild>
              <button
                type="button"
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-zinc-300 bg-white px-3.5 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
              >
                <Plus className="h-4 w-4 text-blue-700" />
                Add New Product SKU
              </button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create Medusa Catalog SKU</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreateProduct} className="space-y-3">
                <input
                  required
                  value={newSku}
                  onChange={(e) => setNewSku(e.target.value)}
                  placeholder="SKU (e.g. KNC-INK-M1L)"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm uppercase"
                />
                <input
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Product Title"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    required
                    value={newHsn}
                    onChange={(e) => setNewHsn(e.target.value)}
                    placeholder="HSN"
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                  />
                  <input
                    required
                    type="number"
                    value={newGstRate}
                    onChange={(e) => setNewGstRate(e.target.value)}
                    placeholder="GST %"
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                  />
                  <input
                    required
                    type="number"
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    placeholder="Rate INR"
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {savingProduct ? "Saving..." : "Save SKU to Medusa & Local Cache"}
                </button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <Card className="no-print">
        <CardHeader>
          <CardTitle className="text-sm font-semibold">Receive Cartons Into Warehouse</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleIntakeSubmit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <label className="text-xs font-medium text-zinc-600">Warehouse</label>
              <select
                required
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1 lg:col-span-2">
              <label className="text-xs font-medium text-zinc-600">
                Medusa Product SKU (Search &amp; Select)
              </label>
              <div className="grid gap-2 sm:grid-cols-5">
                <div className="relative sm:col-span-2">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="Filter SKU/Title..."
                    aria-label="Filter Product SKU"
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white pl-8 pr-2 text-base sm:text-xs"
                  />
                </div>
                <select
                  required
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base sm:col-span-3 sm:text-sm"
                >
                  {filteredProducts.length === 0 ? (
                    <option value="">No SKU matches filter</option>
                  ) : (
                    filteredProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.title}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-zinc-600">Boxes × Qty/Box</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  type="number"
                  min={1}
                  max={200}
                  value={boxCount}
                  onChange={(e) => setBoxCount(Number(e.target.value))}
                  aria-label="Number of Boxes"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-base tabular-nums"
                />
                <input
                  required
                  type="number"
                  min={1}
                  max={10000}
                  value={qtyPerBox}
                  onChange={(e) => setQtyPerBox(Number(e.target.value))}
                  aria-label="Quantity per Box"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-base tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-zinc-600">Lot (Optional)</label>
              <input
                value={lotNo}
                onChange={(e) => setLotNo(e.target.value)}
                placeholder="LOT-2026-12"
                className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-5 flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="font-mono text-xs text-zinc-600 tabular-nums">
                Total Units Incoming: <strong>{boxCount * qtyPerBox}</strong> ({boxCount} unique box stickers)
              </p>
              <button
                type="submit"
                disabled={submitting || !warehouseId || !productId}
                className="inline-flex min-h-11 items-center gap-2 rounded-md bg-blue-700 px-5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <PackagePlus className="h-4 w-4" />
                {submitting ? "Generating Boxes..." : "Receive Boxes & Generate Stickers"}
              </button>
            </div>
          </form>
        </CardContent>
      </Card>

      <StickerPrintSheet stickers={stickers} />

      <div className="no-print space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-900">Recent Physical Boxes</h2>
          <div className="flex flex-wrap gap-2">
            <input
              value={boxSearch}
              onChange={(e) => setBoxSearch(e.target.value)}
              placeholder="Search BX-... or SKU"
              aria-label="Search Boxes"
              className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base uppercase sm:min-h-9 sm:text-xs"
            />
            <select
              value={boxStatus}
              onChange={(e) => setBoxStatus(e.target.value)}
              aria-label="Filter Box Status"
              className="min-h-11 rounded-md border border-zinc-300 bg-white px-2.5 text-base font-medium sm:min-h-9 sm:text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="IN_TRANSIT">IN_TRANSIT</option>
              <option value="EMPTY">EMPTY</option>
            </select>
          </div>
        </div>
        <div className="space-y-2 sm:hidden">
          {recentBoxes.length === 0 ? (
            <Card>
              <CardContent className="py-6 text-center text-xs text-zinc-500">
                No physical boxes match the current filter.
              </CardContent>
            </Card>
          ) : (
            recentBoxes.map((b) => (
              <Card key={`m-${b.id}`}>
                <CardContent className="space-y-1.5 pt-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/admin/inventory/scanner?barcode=${encodeURIComponent(b.barcode)}`}
                      className="font-mono font-semibold text-blue-700 hover:underline"
                    >
                      {b.barcode}
                    </Link>
                    <StatusBadge status={b.status} />
                  </div>
                  <p className="font-mono text-[11px] text-zinc-600">
                    {b.warehouse.code} • {b.product.sku}
                  </p>
                  <p className="text-[11px] text-zinc-500">{b.product.title}</p>
                  <div className="flex justify-between font-mono tabular-nums pt-1">
                    <span>Init: <strong>{b.initialQty}</strong></span>
                    <span className="text-emerald-700">Avail: <strong>{b.availableQty}</strong></span>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
        <div className="hidden overflow-x-auto rounded-lg border border-zinc-200 bg-white sm:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Box Barcode</th>
                <th className="px-4 py-2.5 font-semibold">Warehouse</th>
                <th className="px-4 py-2.5 font-semibold">SKU / Product</th>
                <th className="px-4 py-2.5 text-right font-semibold">Initial</th>
                <th className="px-4 py-2.5 text-right font-semibold">Available</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {recentBoxes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-xs text-zinc-500">
                    No physical boxes match the current filter.
                  </td>
                </tr>
              ) : (
                recentBoxes.map((b) => (
                  <tr key={b.id} className="hover:bg-zinc-50">
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/admin/inventory/scanner?barcode=${encodeURIComponent(b.barcode)}`}
                        className="font-mono font-semibold text-blue-700 hover:underline"
                      >
                        {b.barcode}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs">{b.warehouse.code}</td>
                    <td className="px-4 py-2.5">
                      <span className="font-mono text-xs font-semibold">{b.product.sku}</span>
                      <p className="text-xs text-zinc-500">{b.product.title}</p>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{b.initialQty}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                      {b.availableQty}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={b.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Product Modal */}
      <Dialog open={Boolean(editProd)} onOpenChange={(o) => !o && setEditProd(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit SKU ({editProd?.sku})</DialogTitle>
          </DialogHeader>
          {editProd && (
            <form onSubmit={handleUpdateProduct} className="space-y-3">
              <input
                required
                value={editProd.title}
                onChange={(e) =>
                  setEditProd({ ...editProd, title: e.target.value })
                }
                placeholder="Product Title"
                className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={editProd.hsn}
                  onChange={(e) =>
                    setEditProd({ ...editProd, hsn: e.target.value })
                  }
                  placeholder="HSN"
                  className="min-h-11 rounded-md border border-zinc-300 px-3 font-mono text-sm"
                />
                <input
                  required
                  value={editProd.uom}
                  onChange={(e) =>
                    setEditProd({ ...editProd, uom: e.target.value })
                  }
                  placeholder="UOM"
                  className="min-h-11 rounded-md border border-zinc-300 px-3 font-mono text-sm uppercase"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  type="number"
                  value={editProd.gstRate}
                  onChange={(e) =>
                    setEditProd({ ...editProd, gstRate: e.target.value })
                  }
                  placeholder="GST %"
                  className="min-h-11 rounded-md border border-zinc-300 px-3 font-mono text-sm"
                />
                <input
                  required
                  type="number"
                  value={editProd.unitPrice}
                  onChange={(e) =>
                    setEditProd({ ...editProd, unitPrice: e.target.value })
                  }
                  placeholder="Unit Price INR"
                  className="min-h-11 rounded-md border border-zinc-300 px-3 font-mono text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={savingProduct}
                className="min-h-11 w-full rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {savingProduct ? "Saving..." : "Update Product SKU"}
              </button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
