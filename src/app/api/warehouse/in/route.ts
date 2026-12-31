import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
} from "@/lib/auth";
import {
  ConflictError,
  ForbiddenError,
  handleApiError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { bulkIntakeBoxesWithQuantities } from "@/services/inventory.service";
import { generateBoxStickerGraphics } from "@/services/pdf.service";
import { verifyExternalInvoice } from "@/services/dashboard-api.service";
import {
  BoxLabelSyncEntry,
  getMedusaConfig,
  syncBoxLabelsToMedusa,
} from "@/services/medusa.service";

type ProductTypeValue = "PRINTER" | "INK" | "SPARE_PART";

async function findOrSyncProductFromMedusa(
  sku: string,
  fallbackTitle: string,
  fallbackPrice: number,
  details?: {
    title?: string;
    description?: string;
    hsn?: string;
    gstRate?: number;
    uom?: string;
    productType?: ProductTypeValue;
    unitPrice?: number;
  }
) {
  const existing = await prisma.product.findUnique({ where: { sku } });
  if (existing) return existing;

  const config = await getMedusaConfig(prisma);
  let title = details?.title || fallbackTitle || sku;
  let description: string | null = details?.description ?? null;
  let hsn = details?.hsn ?? "84439959";
  let uom = details?.uom ?? "NOS";
  let gstRate = details?.gstRate ?? 18;
  let productType: ProductTypeValue =
    details?.productType ??
    (sku.startsWith("INK")
      ? "INK"
      : sku.startsWith("PRT-LP")
      ? "PRINTER"
      : "SPARE_PART");
  const price = details?.unitPrice ?? fallbackPrice ?? 0;
  let medusaProductId: string | null = null;
  let medusaVariantId: string | null = null;
  let medusaInventoryItemId: string | null = null;

  if (!config.baseUrl.startsWith("internal://")) {
    const base = config.baseUrl.replace(/\/$/, "");
    const headers: Record<string, string> = config.apiKey
      ? config.apiKey.startsWith("sk_")
        ? {
            Authorization: `Basic ${Buffer.from(`${config.apiKey}:`).toString(
              "base64"
            )}`,
          }
        : { Authorization: `Bearer ${config.apiKey}` }
      : {};

    try {
      const [prodRes, invRes] = await Promise.all([
        fetch(`${base}/admin/products?limit=100`, {
          headers,
          signal: AbortSignal.timeout(4000),
        }),
        fetch(`${base}/admin/inventory-items?sku=${encodeURIComponent(sku)}`, {
          headers,
          signal: AbortSignal.timeout(4000),
        }),
      ]);

      if (prodRes.ok) {
        const prodJson = (await prodRes.json()) as {
          products?: Array<{
            id: string;
            title: string;
            description?: string | null;
            metadata?: Record<string, unknown> | null;
            variants?: Array<{ id: string; sku?: string | null }>;
          }>;
        };
        const match = (prodJson.products ?? []).find((p) =>
          (p.variants ?? []).some(
            (v) => v.sku?.trim().toUpperCase() === sku
          )
        );
        if (match) {
          const variant = match.variants?.find(
            (v) => v.sku?.trim().toUpperCase() === sku
          );
          const meta = match.metadata ?? {};
          title = match.title || title;
          description = match.description ?? description;
          if (typeof meta.hsn === "string") hsn = meta.hsn;
          if (typeof meta.uom === "string") uom = meta.uom;
          if (meta.gst_rate !== undefined) gstRate = Number(meta.gst_rate) || 18;
          const rawType = String(meta.product_type ?? "").toUpperCase();
          if (
            rawType === "PRINTER" ||
            rawType === "INK" ||
            rawType === "SPARE_PART"
          ) {
            productType = rawType;
          }
          medusaProductId = match.id;
          medusaVariantId = variant?.id ?? null;
        }
      }

      if (invRes.ok) {
        const invJson = (await invRes.json()) as {
          inventory_items?: Array<{ id: string; sku?: string | null }>;
        };
        const invMatch = (invJson.inventory_items ?? []).find(
          (i) => i.sku?.trim().toUpperCase() === sku
        );
        if (invMatch) medusaInventoryItemId = invMatch.id;
      }

      // If this product is brand-new and doesn't exist in Medusa yet, create it
      // so Medusa's Inventory page stays in sync with Lisco's box-level tracking.
      if (!medusaProductId) {
        const createRes = await fetch(`${base}/admin/products`, {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            description: description ?? undefined,
            status: "published",
            metadata: { hsn, uom, gst_rate: gstRate, product_type: productType },
            variants: [
              {
                title: "Standard",
                sku,
                manage_inventory: true,
                prices: [
                  {
                    amount: Math.round((price || 0) * 100),
                    currency_code: "inr",
                  },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (createRes.ok) {
          const created = (await createRes.json()) as {
            product?: { id?: string; variants?: Array<{ id?: string }> };
          };
          medusaProductId = created.product?.id ?? null;
          medusaVariantId = created.product?.variants?.[0]?.id ?? null;

          // Fetch the newly created inventory_item_id by SKU
          const newInvRes = await fetch(
            `${base}/admin/inventory-items?sku=${encodeURIComponent(sku)}`,
            { headers, signal: AbortSignal.timeout(4000) }
          );
          if (newInvRes.ok) {
            const newInvJson = (await newInvRes.json()) as {
              inventory_items?: Array<{ id: string; sku?: string | null }>;
            };
            const invMatch = (newInvJson.inventory_items ?? []).find(
              (i) => i.sku?.trim().toUpperCase() === sku
            );
            if (invMatch) medusaInventoryItemId = invMatch.id;
          }
        }
      }
    } catch {
      // Proceed with verified invoice line info if Medusa lookup fails
    }
  }

  return prisma.product.upsert({
    where: { sku },
    update: {
      title,
      description,
      productType,
      hsn,
      uom,
      gstRate,
      ...(medusaProductId ? { medusaProductId } : {}),
      ...(medusaVariantId ? { medusaVariantId } : {}),
      ...(medusaInventoryItemId ? { medusaInventoryItemId } : {}),
    },
    create: {
      sku,
      title,
      description,
      productType,
      hsn,
      uom,
      gstRate,
      unitPrice: price || 0,
      medusaProductId,
      medusaVariantId,
      medusaInventoryItemId,
    },
  });
}

const specRowSchema = z.object({
  item: z.string().trim().min(1),
  specification: z.string().trim().min(1),
});

const productInItemSchema = z.object({
  sku: z.string().trim().min(1),
  totalQty: z.coerce.number().int().min(1).max(10000).optional(),
  boxCount: z.coerce.number().int().min(1).max(500).optional(),
  qtyPerBox: z.coerce.number().int().min(1).max(10000).optional(),
  boxes: z
    .array(
      z.object({
        qty: z.coerce.number().int().min(1).max(10000),
      })
    )
    .min(1)
    .max(200)
    .optional(),
  customTitle: z.string().trim().min(1).max(200).optional(),
  productType: z.enum(["PRINTER", "INK", "SPARE_PART"]).optional(),
  description: z.string().max(2000).optional(),
  specifications: z.array(specRowSchema).optional(),
  imageDataUrl: z.string().max(2_000_000).optional().nullable(),
  hsn: z.string().trim().min(1).max(20).optional(),
  gstRate: z.coerce.number().min(0).max(100).optional(),
  uom: z.string().trim().min(1).max(20).optional(),
  unitPrice: z.coerce.number().min(0).max(100000000).optional(),
});

const productInSchema = z.object({
  purchaseInvoiceRef: z.string().trim().min(2),
  items: z.array(productInItemSchema).min(1),
  warehouseId: z.string().optional(),
  lotNo: z.string().optional(),
});

function buildBoxSplit(totalQty: number, boxCount: number, qtyPerBox: number) {
  const requiredBoxes = Math.ceil(totalQty / qtyPerBox);
  if (boxCount !== requiredBoxes) {
    throw new ValidationError(
      `Invalid box split for total qty ${totalQty} at ${qtyPerBox}/box: expected ${requiredBoxes} box(es), got ${boxCount}.`
    );
  }
  const fullBoxes = Math.floor(totalQty / qtyPerBox);
  const remainder = totalQty % qtyPerBox;
  return { fullBoxes, remainder };
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const body = await request.json();
    const parsed = productInSchema.parse(body);

    const verification = await verifyExternalInvoice(
      parsed.purchaseInvoiceRef,
      "PURCHASE"
    );
    if (!verification.verified || !verification.invoice) {
      throw new ValidationError(
        `Purchase Invoice "${parsed.purchaseInvoiceRef}" could not be verified from the Dashboard API`
      );
    }

    const invoiceRef = verification.invoice.refNo;
    if (
      actor.role === "INVENTORY_OPERATOR" &&
      actor.defaultWarehouseCode &&
      verification.invoice.warehouseCode &&
      verification.invoice.warehouseCode.trim().toUpperCase() !==
        actor.defaultWarehouseCode.trim().toUpperCase()
    ) {
      throw new ForbiddenError(
        `Invoice "${invoiceRef}" belongs to ${verification.invoice.warehouseCode}, not your warehouse (${actor.defaultWarehouseCode}).`
      );
    }
    const alreadyReceived = await prisma.boxBatch.findFirst({
      where: { lotNo: invoiceRef },
      select: { id: true },
    });
    if (alreadyReceived) {
      throw new ConflictError(
        `Purchase Invoice "${invoiceRef}" has already been received.`
      );
    }

    // Validate all box quantities AND enforce strict invoice qty cap before creating any boxes
    const invoiceQtyBySku = new Map<string, number>();
    for (const invLine of verification.invoice.items) {
      const key = invLine.sku.trim().toUpperCase();
      invoiceQtyBySku.set(key, (invoiceQtyBySku.get(key) ?? 0) + invLine.qty);
    }

    const splits = parsed.items.map((line) => {
      const sku = line.sku.trim().toUpperCase();
      const maxAllowed = invoiceQtyBySku.get(sku);
      if (maxAllowed === undefined) {
        throw new ValidationError(
          `Product ${sku} is not in Purchase Invoice "${invoiceRef}". Stock was NOT added and Medusa was NOT updated.`
        );
      }

      let quantities: number[];
      if (line.boxes && line.boxes.length > 0) {
        quantities = line.boxes.map((b) => b.qty);
      } else {
        if (!line.totalQty || !line.boxCount || !line.qtyPerBox) {
          throw new ValidationError(
            `Enter box quantities for ${sku}.`
          );
        }
        const split = buildBoxSplit(
          line.totalQty,
          line.boxCount,
          line.qtyPerBox
        );
        quantities = [
          ...Array.from({ length: split.fullBoxes }, () => line.qtyPerBox!),
          ...(split.remainder > 0 ? [split.remainder] : []),
        ];
      }

      const totalQty = quantities.reduce((sum, qty) => sum + qty, 0);
      if (line.totalQty !== undefined && line.totalQty !== totalQty) {
        throw new ValidationError(
          `Total quantity mismatch for ${sku}: entered ${line.totalQty}, boxes add up to ${totalQty}.`
        );
      }
      if (totalQty > maxAllowed) {
        throw new ValidationError(
          `Quantity exceeds Purchase Invoice "${invoiceRef}" for ${sku}: entered ${totalQty}, invoice allows ${maxAllowed}. Stock was NOT added and Medusa was NOT updated.`
        );
      }

      return {
        ...line,
        sku,
        totalQty,
        quantities,
        expectedQtyPerBox: Math.max(...quantities),
      };
    });

    const scopedWhId = getScopedWarehouseId(actor);
    let warehouseId = scopedWhId || parsed.warehouseId || actor.defaultWarehouseId;
    if (!warehouseId) {
      const firstWh = await prisma.warehouse.findFirst({
        where: { isActive: true },
        orderBy: { code: "asc" },
      });
      warehouseId = firstWh?.id;
    }
    if (!warehouseId) {
      throw new NotFoundError("No active warehouse found");
    }

    const warehouse = await prisma.warehouse.findUniqueOrThrow({
      where: { id: warehouseId },
    });

    const lotValue = parsed.lotNo?.trim() || invoiceRef;
    const stickers = [];
    const createdBoxes = [];
    const labelSyncEntries: BoxLabelSyncEntry[] = [];

    for (const line of splits) {
      const invoiceLine = verification.invoice.items.find(
        (i) => i.sku.trim().toUpperCase() === line.sku
      );
      let product = await findOrSyncProductFromMedusa(
        line.sku,
        invoiceLine?.title || line.sku,
        invoiceLine?.unitPrice ?? line.unitPrice ?? 0,
        {
          title: line.customTitle,
          description: line.description,
          hsn: line.hsn,
          gstRate: line.gstRate,
          uom: line.uom,
          productType: line.productType,
          unitPrice: line.unitPrice,
        }
      );

      if (
        line.customTitle ||
        line.productType ||
        line.description !== undefined ||
        line.specifications !== undefined ||
        line.imageDataUrl !== undefined ||
        line.hsn !== undefined ||
        line.gstRate !== undefined ||
        line.uom !== undefined ||
        line.unitPrice !== undefined
      ) {
        product = await prisma.product.update({
          where: { id: product.id },
          data: {
            ...(line.customTitle ? { title: line.customTitle } : {}),
            ...(line.productType ? { productType: line.productType } : {}),
            ...(line.description !== undefined
              ? { description: line.description.trim() || null }
              : {}),
            ...(line.specifications !== undefined
              ? { specifications: line.specifications }
              : {}),
            ...(line.imageDataUrl !== undefined
              ? { imageDataUrl: line.imageDataUrl }
              : {}),
            ...(line.hsn ? { hsn: line.hsn } : {}),
            ...(line.gstRate !== undefined ? { gstRate: line.gstRate } : {}),
            ...(line.uom ? { uom: line.uom } : {}),
            ...(line.unitPrice !== undefined
              ? { unitPrice: line.unitPrice }
              : {}),
          },
        });
      }

      const lineBoxes = await bulkIntakeBoxesWithQuantities({
        warehouseId: warehouse.id,
        productId: product.id,
        quantities: line.quantities,
        lotNo: lotValue,
        actorId: actor.userId,
      });

      for (const box of lineBoxes) {
        const graphic = await generateBoxStickerGraphics(box.barcode);
        const isPartial = box.initialQty < line.expectedQtyPerBox;
        createdBoxes.push(box);
        labelSyncEntries.push({
          barcode: box.barcode,
          qrPayload: box.barcode,
          sku: product.sku,
          medusaProductId: product.medusaProductId,
          warehouseCode: warehouse.code,
          initialQty: box.initialQty,
          availableQty: box.availableQty,
          isPartial,
          lotNo: box.lotNo,
          status: box.status,
          invoiceRef,
        });
        stickers.push({
          boxId: box.id,
          barcode: box.barcode,
          sku: product.sku,
          title: product.title,
          warehouseCode: warehouse.code,
          initialQty: box.initialQty,
          lotNo: box.lotNo,
          isPartial,
          expectedQtyPerBox: line.expectedQtyPerBox,
          code128DataUrl: graphic.code128DataUrl,
          qrSvg: graphic.qrSvg,
        });
      }
    }

    const labelSync = await syncBoxLabelsToMedusa(labelSyncEntries);

    return NextResponse.json(
      {
        ok: true,
        invoiceRef,
        source: verification.source,
        medusaLabelsSynced: labelSync.synced,
        medusaLabelsCount: labelSync.storedCount,
        medusaLabelsMode: labelSync.mode,
        boxes: createdBoxes,
        stickers,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
