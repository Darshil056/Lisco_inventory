"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Eye,
  ImagePlus,
  PackagePlus,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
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
import {
  ProductReviewData,
  ProductReviewDialog,
} from "@/components/admin/product-review-dialog";
import { useAdminSession } from "@/components/admin/admin-session-context";
import { StatusBadge } from "@/components/status-badge";

type ProductTypeOpt = "PRINTER" | "INK" | "SPARE_PART";

interface SpecRow {
  item: string;
  specification: string;
}

const DEFAULT_PRINTER_SPECS: SpecRow[] = [
  { item: "Model", specification: "" },
  { item: "Print Head", specification: "" },
  { item: "Print Technology", specification: "" },
  { item: "Resolution", specification: "" },
  { item: "Curing System", specification: "" },
  { item: "Ink", specification: "" },
  { item: "Color Configuration", specification: "" },
  { item: "Ink Supply System", specification: "" },
  { item: "Ink Tank", specification: "" },
  { item: "Media Thickness", specification: "" },
  { item: "Media Type", specification: "" },
  { item: "Printing Size", specification: "" },
  { item: "Printing Speed", specification: "" },
  { item: "Data Interface", specification: "" },
  { item: "Working Environment", specification: "" },
  { item: "Software", specification: "" },
  { item: "Power Requirements", specification: "" },
  { item: "Power Consumption", specification: "" },
  { item: "Installation Dimension", specification: "" },
  { item: "N.W./G.W.", specification: "" },
];

function cloneDefaultPrinterSpecs(): SpecRow[] {
  return DEFAULT_PRINTER_SPECS.map((row) => ({ ...row }));
}

function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.readAsDataURL(file);
  });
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
  hsn: string;
  uom: string;
  unitPrice: string;
  gstRate: string;
  productType?: ProductTypeOpt;
  description?: string | null;
  specifications?: SpecRow[] | null;
  imageDataUrl?: string | null;
}

interface RecentBox {
  id: string;
  barcode: string;
  initialQty: number;
  availableQty: number;
  status: string;
  lotNo: string | null;
  warehouse: { code: string };
  product: { id?: string; sku: string; title: string };
}

export default function IncomingIntakePage() {
  const { isManagerOrAdmin } = useAdminSession();
  const [warehouses, setWarehouses] = useState<WarehouseOpt[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [recentBoxes, setRecentBoxes] = useState<RecentBox[]>([]);
  const [warehouseId, setWarehouseId] = useState("");
  const [productId, setProductId] = useState("");
  const [productQuery, setProductQuery] = useState("");
  const [boxCount, setBoxCount] = useState(5);
  const [qtyPerBox, setQtyPerBox] = useState(10);
  const [lotNo, setLotNo] = useState("");
  const [intakeDescription, setIntakeDescription] = useState("");
  const [intakeImageUrl, setIntakeImageUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [stickers, setStickers] = useState<StickerItem[]>([]);

  // Box table search & status filter
  const [boxSearch, setBoxSearch] = useState("");
  const [boxStatus, setBoxStatus] = useState("ALL");

  // Add New Product modal state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [newProductType, setNewProductType] =
    useState<ProductTypeOpt>("SPARE_PART");
  const [newSku, setNewSku] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newHsn, setNewHsn] = useState("84439959");
  const [newGstRate, setNewGstRate] = useState("18");
  const [newPrice, setNewPrice] = useState("4500");
  const [newUom, setNewUom] = useState("NOS");
  const [newDescription, setNewDescription] = useState("");
  const [newSpecs, setNewSpecs] = useState<SpecRow[]>(cloneDefaultPrinterSpecs);
  const [newImageUrl, setNewImageUrl] = useState<string | null>(null);

  // Edit Product modal
  const [editProd, setEditProd] = useState<ProductOpt | null>(null);
  const [editSpecs, setEditSpecs] = useState<SpecRow[]>(cloneDefaultPrinterSpecs);
  const [savingProduct, setSavingProduct] = useState(false);

  // Product review dialog
  const [reviewProd, setReviewProd] = useState<ProductReviewData | null>(null);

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
      if (json.warehouses?.[0]?.id && !warehouseId) {
        setWarehouseId(json.warehouses[0].id);
      }
      if (json.products?.[0]?.id && !productId) {
        setProductId(json.products[0].id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Load error");
    }
  }, [boxSearch, boxStatus, productId, warehouseId]);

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

  // Sync Photo & Description in the "Add Incoming Boxes" form whenever product changes
  useEffect(() => {
    setIntakeDescription(selectedProduct?.description ?? "");
    setIntakeImageUrl(selectedProduct?.imageDataUrl ?? null);
  }, [selectedProduct]);

  // Detect if typed SKU already exists in database — if so, auto-fill all details!
  const matchedExistingProduct = useMemo(() => {
    const normalized = newSku.trim().toUpperCase();
    if (!normalized) return null;
    return products.find((p) => p.sku.toUpperCase() === normalized) ?? null;
  }, [newSku, products]);

  useEffect(() => {
    if (!matchedExistingProduct) return;
    setNewProductType(matchedExistingProduct.productType ?? "SPARE_PART");
    setNewTitle(matchedExistingProduct.title);
    setNewHsn(matchedExistingProduct.hsn);
    setNewGstRate(String(matchedExistingProduct.gstRate));
    setNewPrice(String(matchedExistingProduct.unitPrice));
    setNewUom(matchedExistingProduct.uom);
    setNewDescription(matchedExistingProduct.description ?? "");
    setNewImageUrl(matchedExistingProduct.imageDataUrl ?? null);
    setNewSpecs(
      Array.isArray(matchedExistingProduct.specifications) &&
        matchedExistingProduct.specifications.length > 0
        ? matchedExistingProduct.specifications.map((r) => ({ ...r }))
        : cloneDefaultPrinterSpecs()
    );
  }, [matchedExistingProduct]);

  function openNewProductModal() {
    setNewProductType("SPARE_PART");
    setNewSku("");
    setNewTitle("");
    setNewHsn("84439959");
    setNewGstRate("18");
    setNewPrice("4500");
    setNewUom("NOS");
    setNewDescription("");
    setNewSpecs(cloneDefaultPrinterSpecs());
    setNewImageUrl(null);
    setProductModalOpen(true);
  }

  function openEditProductModal(prod: ProductOpt) {
    setEditProd({
      ...prod,
      productType: prod.productType ?? "SPARE_PART",
      description: prod.description ?? "",
    });
    setEditSpecs(
      Array.isArray(prod.specifications) && prod.specifications.length > 0
        ? prod.specifications.map((r) => ({ ...r }))
        : cloneDefaultPrinterSpecs()
    );
  }

  async function handleIntakeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!intakeImageUrl) {
      toast.error("Please upload a product photo before receiving boxes");
      return;
    }
    setSubmitting(true);
    try {
      // Save updated photo/description for the existing product if changed
      if (
        selectedProduct &&
        ((intakeDescription || "") !== (selectedProduct.description || "") ||
          (intakeImageUrl || null) !== (selectedProduct.imageDataUrl || null))
      ) {
        await fetch("/api/inventory/intake", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "UPDATE_PRODUCT",
            productId: selectedProduct.id,
            title: selectedProduct.title,
            hsn: selectedProduct.hsn,
            gstRate: Number(selectedProduct.gstRate),
            unitPrice: Number(selectedProduct.unitPrice),
            uom: selectedProduct.uom,
            productType: selectedProduct.productType ?? "SPARE_PART",
            description: intakeDescription,
            imageDataUrl: intakeImageUrl,
          }),
        });
      }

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
        `Added ${json.boxes.length} boxes (${json.totalUnits} items) and updated store stock`
      );
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Intake error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleProductPhotoPick(
    e: React.ChangeEvent<HTMLInputElement>,
    target: "new" | "edit" | "intake"
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 1_500_000) {
      toast.error("Image must be under 1.5 MB");
      return;
    }
    try {
      const dataUrl = await readImageAsDataUrl(file);
      if (target === "new") {
        setNewImageUrl(dataUrl);
      } else if (target === "intake") {
        setIntakeImageUrl(dataUrl);
      } else {
        setEditProd((prev) => (prev ? { ...prev, imageDataUrl: dataUrl } : prev));
      }
    } catch {
      toast.error("Could not load image");
    }
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!newImageUrl) {
      toast.error("Please upload a product photo before saving");
      return;
    }
    setSavingProduct(true);
    try {
      const cleanedSpecs =
        newProductType === "PRINTER"
          ? newSpecs.filter((r) => r.item.trim().length > 0)
          : undefined;

      // If SKU already exists, update its photo & description/specs automatically!
      if (matchedExistingProduct) {
        const res = await fetch("/api/inventory/intake", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "UPDATE_PRODUCT",
            productId: matchedExistingProduct.id,
            title: newTitle,
            hsn: newHsn,
            gstRate: Number(newGstRate),
            unitPrice: Number(newPrice),
            uom: newUom || "NOS",
            productType: newProductType,
            description: newProductType === "PRINTER" ? null : newDescription,
            specifications: cleanedSpecs ?? null,
            imageDataUrl: newImageUrl,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to update product");
        toast.success(`Updated existing product ${json.product.sku}`);
        setProductModalOpen(false);
        await loadData();
        setProductId(json.product.id);
        return;
      }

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
          uom: newUom || "NOS",
          productType: newProductType,
          description: newProductType === "PRINTER" ? undefined : newDescription,
          specifications: cleanedSpecs,
          imageDataUrl: newImageUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create product");
      toast.success(`Product ${json.product.sku} added successfully`);
      setProductModalOpen(false);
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
    if (!editProd.imageDataUrl) {
      toast.error("Please upload a product photo before saving changes");
      return;
    }
    setSavingProduct(true);
    try {
      const prodType = editProd.productType ?? "SPARE_PART";
      const cleanedSpecs =
        prodType === "PRINTER"
          ? editSpecs.filter((r) => r.item.trim().length > 0)
          : null;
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
          productType: prodType,
          description: prodType === "PRINTER" ? null : editProd.description ?? "",
          specifications: cleanedSpecs,
          imageDataUrl: editProd.imageDataUrl ?? null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update product");
      toast.success(`Updated product ${json.product.sku}`);
      setEditProd(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setSavingProduct(false);
    }
  }

  function updateSpecRow(
    target: "new" | "edit",
    index: number,
    field: "item" | "specification",
    value: string
  ) {
    const setter = target === "new" ? setNewSpecs : setEditSpecs;
    setter((rows) =>
      rows.map((r, i) => (i === index ? { ...r, [field]: value } : r))
    );
  }

  function addSpecRow(target: "new" | "edit") {
    const setter = target === "new" ? setNewSpecs : setEditSpecs;
    setter((rows) => [...rows, { item: "", specification: "" }]);
  }

  function removeSpecRow(target: "new" | "edit", index: number) {
    const setter = target === "new" ? setNewSpecs : setEditSpecs;
    setter((rows) => rows.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Receive Stock &amp; Print Box Labels
          </h1>
          <p className="text-xs text-zinc-500">
            Add incoming boxes to your warehouse, automatically create a barcode &amp; QR label for each box, and update your online store stock.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {selectedProduct && (
            <>
              <button
                type="button"
                onClick={() =>
                  setReviewProd({
                    sku: selectedProduct.sku,
                    title: selectedProduct.title,
                    productType: selectedProduct.productType,
                    hsn: selectedProduct.hsn,
                    gstRate: selectedProduct.gstRate,
                    unitPrice: selectedProduct.unitPrice,
                    uom: selectedProduct.uom,
                    description: selectedProduct.description,
                    specifications: selectedProduct.specifications,
                    imageDataUrl: selectedProduct.imageDataUrl,
                  })
                }
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-zinc-300 bg-white px-3.5 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
              >
                <Eye className="h-4 w-4 text-blue-700" />
                Review Product
              </button>
              {isManagerOrAdmin && (
                <button
                  type="button"
                  onClick={() => openEditProductModal(selectedProduct)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-md border border-zinc-300 bg-white px-3.5 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
                >
                  <Pencil className="h-4 w-4 text-zinc-600" />
                  Edit Product
                </button>
              )}
            </>
          )}
          <Dialog open={productModalOpen} onOpenChange={setProductModalOpen}>
            {isManagerOrAdmin && (
              <DialogTrigger asChild>
                <button
                  type="button"
                  onClick={openNewProductModal}
                  className="inline-flex min-h-11 items-center gap-2 rounded-md border border-zinc-300 bg-white px-3.5 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
                >
                  <Plus className="h-4 w-4 text-blue-700" />
                  Add New Product
                </button>
              </DialogTrigger>
            )}
            <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-2xl overflow-y-auto p-4 sm:p-6">
              <DialogHeader>
                <DialogTitle>
                  {matchedExistingProduct
                    ? `Update Existing Product (${matchedExistingProduct.sku})`
                    : "Add New Product"}
                </DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreateProduct} className="space-y-4">
                {/* Step 1: Product Type */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-zinc-700">
                    1. Product Type
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { value: "PRINTER", label: "Printer" },
                        { value: "INK", label: "Ink" },
                        { value: "SPARE_PART", label: "Spare Part" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setNewProductType(opt.value)}
                        className={`min-h-11 rounded-md border text-sm font-medium transition ${
                          newProductType === opt.value
                            ? "border-blue-700 bg-blue-700 text-white"
                            : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Product Code (with auto-fill lookup) */}
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    Product Code (type an existing code to auto-fill details)
                  </label>
                  <input
                    required
                    value={newSku}
                    onChange={(e) => setNewSku(e.target.value)}
                    placeholder="e.g. KNC-INK-M1L or H1612GI"
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm uppercase"
                  />
                  {matchedExistingProduct && (
                    <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
                      Found in database — details filled automatically. Just update the{" "}
                      <strong>photo</strong> or{" "}
                      <strong>
                        {newProductType === "PRINTER"
                          ? "specifications"
                          : "description"}
                      </strong>{" "}
                      and save.
                    </p>
                  )}
                </div>

                {/* Photo upload */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-zinc-700">
                    Product Photo <span className="text-rose-600">*</span>
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    <label
                      className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border bg-white px-3.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 ${
                        newImageUrl ? "border-emerald-300" : "border-rose-300"
                      }`}
                    >
                      <ImagePlus className="h-4 w-4 text-blue-700" />
                      {newImageUrl ? "Change Photo" : "Upload Photo"}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleProductPhotoPick(e, "new")}
                        className="hidden"
                      />
                    </label>
                    {newImageUrl && (
                      <div className="relative flex items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 p-1">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={newImageUrl}
                          alt="Product preview"
                          className="h-10 w-10 rounded object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setNewImageUrl(null)}
                          aria-label="Remove photo"
                          className="rounded p-1 text-zinc-500 hover:bg-zinc-200"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Standard fields (auto-filled when existing) */}
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    Product Name
                  </label>
                  <input
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    disabled={Boolean(matchedExistingProduct)}
                    placeholder="e.g. Konica Magenta Ink 1L"
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm disabled:bg-zinc-100 disabled:text-zinc-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700">
                      HSN Code
                    </label>
                    <input
                      required
                      value={newHsn}
                      onChange={(e) => setNewHsn(e.target.value)}
                      disabled={Boolean(matchedExistingProduct)}
                      placeholder="84439959"
                      className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm disabled:bg-zinc-100 disabled:text-zinc-600"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700">
                      GST (%)
                    </label>
                    <input
                      required
                      type="number"
                      value={newGstRate}
                      onChange={(e) => setNewGstRate(e.target.value)}
                      disabled={Boolean(matchedExistingProduct)}
                      placeholder="18"
                      className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm disabled:bg-zinc-100 disabled:text-zinc-600"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700">
                      Unit Price (₹)
                    </label>
                    <input
                      required
                      type="number"
                      value={newPrice}
                      onChange={(e) => setNewPrice(e.target.value)}
                      disabled={Boolean(matchedExistingProduct)}
                      placeholder="4500"
                      className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm disabled:bg-zinc-100 disabled:text-zinc-600"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700">
                      Unit
                    </label>
                    <input
                      required
                      value={newUom}
                      onChange={(e) => setNewUom(e.target.value)}
                      disabled={Boolean(matchedExistingProduct)}
                      placeholder="NOS"
                      className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm uppercase disabled:bg-zinc-100 disabled:text-zinc-600"
                    />
                  </div>
                </div>

                {/* Type-specific details */}
                {newProductType === "PRINTER" ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-zinc-700">
                        Printer Specifications Table
                      </label>
                      <button
                        type="button"
                        onClick={() => addSpecRow("new")}
                        className="inline-flex min-h-9 items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 text-xs font-medium text-blue-800 hover:bg-blue-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Row
                      </button>
                    </div>
                    <div className="max-h-72 overflow-y-auto rounded-md border border-zinc-300">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-red-600 text-white">
                          <tr>
                            <th className="w-2/5 px-2.5 py-2 font-semibold">
                              Item
                            </th>
                            <th className="px-2.5 py-2 font-semibold">
                              Specification
                            </th>
                            <th className="w-9 px-1 py-2" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-200 bg-white">
                          {newSpecs.map((row, idx) => (
                            <tr key={idx}>
                              <td className="p-1.5">
                                <input
                                  value={row.item}
                                  onChange={(e) =>
                                    updateSpecRow("new", idx, "item", e.target.value)
                                  }
                                  placeholder="Item name"
                                  className="min-h-9 w-full rounded border border-zinc-200 px-2 text-xs font-medium"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  value={row.specification}
                                  onChange={(e) =>
                                    updateSpecRow(
                                      "new",
                                      idx,
                                      "specification",
                                      e.target.value
                                    )
                                  }
                                  placeholder="Enter specification"
                                  className="min-h-9 w-full rounded border border-zinc-200 px-2 text-xs"
                                />
                              </td>
                              <td className="p-1 text-center">
                                <button
                                  type="button"
                                  onClick={() => removeSpecRow("new", idx)}
                                  aria-label="Remove row"
                                  className="rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700">
                      {newProductType === "INK"
                        ? "Ink Description"
                        : "Spare Part Description"}
                    </label>
                    <input
                      value={newDescription}
                      onChange={(e) => setNewDescription(e.target.value)}
                      placeholder="Enter product description..."
                      className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingProduct}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {savingProduct
                    ? "Saving..."
                    : matchedExistingProduct
                    ? "Update Photo & Details"
                    : "Save Product"}
                </button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <Card className="no-print">
        <CardHeader>
          <CardTitle className="text-sm font-semibold">Add Incoming Boxes</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleIntakeSubmit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-600">
                Warehouse
              </label>
              <select
                required
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base sm:text-sm"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1 lg:col-span-2">
              <label className="block text-xs font-medium text-zinc-600">
                Product (Search &amp; Select)
              </label>
              <div className="grid gap-2 sm:grid-cols-5">
                <div className="relative sm:col-span-2">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="Search code or name..."
                    aria-label="Search Product"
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
                    <option value="">No matching products found</option>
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
              <label className="block text-xs font-medium text-zinc-600">
                Boxes × Items per Box
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  type="number"
                  min={1}
                  max={200}
                  value={boxCount}
                  onChange={(e) => setBoxCount(Number(e.target.value))}
                  aria-label="Number of Boxes"
                  placeholder="Boxes"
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
                  placeholder="Items"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-base tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-600">
                Batch / Lot No. (Optional)
              </label>
              <input
                value={lotNo}
                onChange={(e) => setLotNo(e.target.value)}
                placeholder="LOT-2026-12"
                className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-base sm:text-sm"
              />
            </div>

            {selectedProduct && (
              <div className="sm:col-span-2 lg:col-span-5 grid gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 sm:grid-cols-12">
                <div className="space-y-1 sm:col-span-3">
                  <label className="block text-xs font-medium text-zinc-600">
                    Product Photo <span className="text-rose-600">*</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <label
                      className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-100 ${
                        intakeImageUrl ? "border-emerald-300" : "border-rose-300"
                      }`}
                    >
                      <ImagePlus className="h-4 w-4 text-blue-700" />
                      <span>{intakeImageUrl ? "Change Photo" : "Upload Photo"}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleProductPhotoPick(e, "intake")}
                        className="hidden"
                      />
                    </label>
                    {intakeImageUrl && (
                      <div className="flex items-center gap-1 rounded border border-zinc-200 bg-white p-0.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={intakeImageUrl}
                          alt="Product preview"
                          className="h-9 w-9 rounded object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setIntakeImageUrl(null)}
                          aria-label="Remove photo"
                          className="rounded p-1 text-zinc-500 hover:bg-zinc-100"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-1 sm:col-span-5">
                  <label className="block text-xs font-medium text-zinc-600">
                    Description (Optional — auto-saved to product)
                  </label>
                  <input
                    value={intakeDescription}
                    onChange={(e) => setIntakeDescription(e.target.value)}
                    placeholder="Add or update description..."
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm"
                  />
                </div>

                <div className="flex flex-col justify-center space-y-0.5 text-xs text-zinc-600 sm:col-span-4">
                  <span className="font-medium text-zinc-700">
                    Auto-filled from DB ({selectedProduct.productType === "PRINTER" ? "Printer" : selectedProduct.productType === "INK" ? "Ink" : "Spare Part"})
                  </span>
                  <span className="font-mono text-[11px]">
                    HSN: {selectedProduct.hsn} • GST: {selectedProduct.gstRate}% • ₹{selectedProduct.unitPrice} / {selectedProduct.uom}
                  </span>
                </div>
              </div>
            )}

            <div className="sm:col-span-2 lg:col-span-5 flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="font-mono text-xs text-zinc-600 tabular-nums">
                Total Items: <strong>{boxCount * qtyPerBox}</strong> ({boxCount} box labels will be created)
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
          <h2 className="text-sm font-semibold text-zinc-900">Recently Added Boxes</h2>
          <div className="flex flex-wrap gap-2">
            <input
              value={boxSearch}
              onChange={(e) => setBoxSearch(e.target.value)}
              placeholder="Search box ID or product..."
              aria-label="Search Boxes"
              className="min-h-10 rounded-md border border-zinc-300 bg-white px-3 font-mono text-base uppercase sm:min-h-9 sm:text-xs"
            />
            <select
              value={boxStatus}
              onChange={(e) => setBoxStatus(e.target.value)}
              aria-label="Filter Box Status"
              className="min-h-10 rounded-md border border-zinc-300 bg-white px-2.5 text-base font-medium sm:min-h-9 sm:text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">In Stock</option>
              <option value="IN_TRANSIT">In Transit</option>
              <option value="EMPTY">Empty</option>
            </select>
          </div>
        </div>
        {/* Mobile Box Cards (<640px) */}
        <div className="space-y-2 sm:hidden">
          {recentBoxes.length === 0 ? (
            <Card>
              <CardContent className="py-6 text-center text-xs text-zinc-500">
                No boxes match your search.
              </CardContent>
            </Card>
          ) : (
            recentBoxes.map((b) => (
              <Card key={b.id}>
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
                  <p className="font-medium text-zinc-800">
                    <span className="font-mono">{b.product.sku}</span> • {b.warehouse.code}
                  </p>
                  <p className="text-[11px] text-zinc-500">{b.product.title}</p>
                  <div className="flex items-center gap-4 pt-0.5 font-mono tabular-nums">
                    <span>
                      Init: <strong>{b.initialQty}</strong>
                    </span>
                    <span className="text-emerald-700">
                      Avail: <strong>{b.availableQty}</strong>
                    </span>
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
                <th className="px-4 py-2.5 font-semibold">Box ID</th>
                <th className="px-4 py-2.5 font-semibold">Warehouse</th>
                <th className="px-4 py-2.5 font-semibold">Product</th>
                <th className="px-4 py-2.5 text-right font-semibold">Starting Qty</th>
                <th className="px-4 py-2.5 text-right font-semibold">In Stock</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 text-right font-semibold">Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {recentBoxes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-xs text-zinc-500">
                    No boxes match your search.
                  </td>
                </tr>
              ) : (
                recentBoxes.map((b) => {
                  const fullProd = products.find((p) => p.sku === b.product.sku);
                  return (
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
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setReviewProd({
                              sku: b.product.sku,
                              title: b.product.title,
                              productType: fullProd?.productType,
                              hsn: fullProd?.hsn,
                              gstRate: fullProd?.gstRate,
                              unitPrice: fullProd?.unitPrice,
                              uom: fullProd?.uom,
                              description: fullProd?.description,
                              specifications: fullProd?.specifications,
                              imageDataUrl: fullProd?.imageDataUrl,
                              stock: {
                                initial: b.initialQty,
                                available: b.availableQty,
                              },
                            })
                          }
                          aria-label={`Review ${b.product.sku}`}
                          className="inline-flex min-h-8 items-center gap-1 rounded border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
                        >
                          <Eye className="h-3.5 w-3.5 text-blue-700" />
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Product Modal */}
      <Dialog open={Boolean(editProd)} onOpenChange={(o) => !o && setEditProd(null)}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-2xl overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Edit Product ({editProd?.sku})</DialogTitle>
          </DialogHeader>
          {editProd && (
            <form onSubmit={handleUpdateProduct} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-zinc-700">
                  Product Type
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { value: "PRINTER", label: "Printer" },
                      { value: "INK", label: "Ink" },
                      { value: "SPARE_PART", label: "Spare Part" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        setEditProd({ ...editProd, productType: opt.value })
                      }
                      className={`min-h-10 rounded-md border text-xs font-medium transition ${
                        (editProd.productType ?? "SPARE_PART") === opt.value
                          ? "border-blue-700 bg-blue-700 text-white"
                          : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-zinc-700">
                  Product Photo <span className="text-rose-600">*</span>
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <label
                    className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 ${
                      editProd.imageDataUrl ? "border-emerald-300" : "border-rose-300"
                    }`}
                  >
                    <ImagePlus className="h-4 w-4 text-blue-700" />
                    {editProd.imageDataUrl ? "Change Photo" : "Upload Photo"}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleProductPhotoPick(e, "edit")}
                      className="hidden"
                    />
                  </label>
                  {editProd.imageDataUrl && (
                    <div className="flex items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 p-1">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={editProd.imageDataUrl}
                        alt="Product preview"
                        className="h-10 w-10 rounded object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEditProd({ ...editProd, imageDataUrl: null })
                        }
                        aria-label="Remove photo"
                        className="rounded p-1 text-zinc-500 hover:bg-zinc-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-zinc-700">
                  Product Name
                </label>
                <input
                  required
                  value={editProd.title}
                  onChange={(e) =>
                    setEditProd({ ...editProd, title: e.target.value })
                  }
                  placeholder="Product Name"
                  className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    HSN Code
                  </label>
                  <input
                    required
                    value={editProd.hsn}
                    onChange={(e) =>
                      setEditProd({ ...editProd, hsn: e.target.value })
                    }
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    Unit
                  </label>
                  <input
                    required
                    value={editProd.uom}
                    onChange={(e) =>
                      setEditProd({ ...editProd, uom: e.target.value })
                    }
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm uppercase"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    GST (%)
                  </label>
                  <input
                    required
                    type="number"
                    value={editProd.gstRate}
                    onChange={(e) =>
                      setEditProd({ ...editProd, gstRate: e.target.value })
                    }
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    Unit Price (₹)
                  </label>
                  <input
                    required
                    type="number"
                    value={editProd.unitPrice}
                    onChange={(e) =>
                      setEditProd({ ...editProd, unitPrice: e.target.value })
                    }
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 font-mono text-sm"
                  />
                </div>
              </div>

              {(editProd.productType ?? "SPARE_PART") === "PRINTER" ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-zinc-700">
                      Printer Specifications Table
                    </label>
                    <button
                      type="button"
                      onClick={() => addSpecRow("edit")}
                      className="inline-flex min-h-9 items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 text-xs font-medium text-blue-800 hover:bg-blue-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Row
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto rounded-md border border-zinc-300">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-red-600 text-white">
                        <tr>
                          <th className="w-2/5 px-2.5 py-2 font-semibold">Item</th>
                          <th className="px-2.5 py-2 font-semibold">
                            Specification
                          </th>
                          <th className="w-9 px-1 py-2" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 bg-white">
                        {editSpecs.map((row, idx) => (
                          <tr key={idx}>
                            <td className="p-1.5">
                              <input
                                value={row.item}
                                onChange={(e) =>
                                  updateSpecRow("edit", idx, "item", e.target.value)
                                }
                                placeholder="Item name"
                                className="min-h-9 w-full rounded border border-zinc-200 px-2 text-xs font-medium"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                value={row.specification}
                                onChange={(e) =>
                                  updateSpecRow(
                                    "edit",
                                    idx,
                                    "specification",
                                    e.target.value
                                  )
                                }
                                placeholder="Enter specification"
                                className="min-h-9 w-full rounded border border-zinc-200 px-2 text-xs"
                              />
                            </td>
                            <td className="p-1 text-center">
                              <button
                                type="button"
                                onClick={() => removeSpecRow("edit", idx)}
                                aria-label="Remove row"
                                className="rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-zinc-700">
                    Description
                  </label>
                  <input
                    value={editProd.description ?? ""}
                    onChange={(e) =>
                      setEditProd({ ...editProd, description: e.target.value })
                    }
                    placeholder="Enter product description..."
                    className="min-h-11 w-full rounded-md border border-zinc-300 px-3 text-sm"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={savingProduct}
                className="min-h-11 w-full rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {savingProduct ? "Saving..." : "Save Changes"}
              </button>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <ProductReviewDialog
        product={reviewProd}
        open={Boolean(reviewProd)}
        onOpenChange={(o) => !o && setReviewProd(null)}
      />
    </div>
  );
}
