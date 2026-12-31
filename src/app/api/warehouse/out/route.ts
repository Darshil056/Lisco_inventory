import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
  requireWarehouseScope,
} from "@/lib/auth";
import { ConflictError, ForbiddenError, handleApiError, NotFoundError, ValidationError } from "@/lib/errors";
import { assertBoxAccountingInvariant } from "@/services/inventory.service";
import {
  enqueueMedusaStockSync,
  processMedusaOutbox,
} from "@/services/medusa.service";
import { verifyExternalInvoice } from "@/services/dashboard-api.service";
import { invalidateInventoryCaches } from "@/lib/cache";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const scopedWhId = getScopedWarehouseId(user);
    const search = (request.nextUrl.searchParams.get("search") || "").trim();
    const invoiceRef = (request.nextUrl.searchParams.get("invoiceRef") || "").trim();
    const { page, pageSize, skip, take } = parsePagination(request.nextUrl, {
      pageSize: 12,
      maxPageSize: 50,
    });

    let allowedSkus: string[] | null = null;
    if (invoiceRef) {
      const refTarget = invoiceRef.toUpperCase();
      const mechDraft = await prisma.mechanicDraftOrder.findFirst({
        where: {
          status: "INVOICED",
          externalInvoiceNo: { equals: refTarget, mode: "insensitive" },
        },
        include: {
          items: { include: { product: { select: { sku: true } } } },
        },
      });
      if (mechDraft) {
        allowedSkus = Array.from(
          new Set(mechDraft.items.map((i) => i.product.sku.trim().toUpperCase()))
        );
      } else {
        const verification = await verifyExternalInvoice(invoiceRef, "SALES");
        if (verification.verified && verification.invoice) {
          allowedSkus = Array.from(
            new Set(
              verification.invoice.items.map((i) => i.sku.trim().toUpperCase())
            )
          );
        } else {
          allowedSkus = [];
        }
      }
    }

    const where = {
      status: "ACTIVE" as const,
      availableQty: { gt: 0 },
      ...(scopedWhId ? { warehouseId: scopedWhId } : {}),
      AND: [
        ...(search
          ? [
              {
                OR: [
                  { barcode: { contains: search, mode: "insensitive" as const } },
                  {
                    product: {
                      sku: { contains: search, mode: "insensitive" as const },
                    },
                  },
                  {
                    product: {
                      title: { contains: search, mode: "insensitive" as const },
                    },
                  },
                ],
              },
            ]
          : []),
        ...(allowedSkus !== null
          ? [
              {
                OR:
                  allowedSkus.length === 0
                    ? [{ id: "__none__" }]
                    : allowedSkus.map((sku) => ({
                        product: {
                          sku: { equals: sku, mode: "insensitive" as const },
                        },
                      })),
              },
            ]
          : []),
      ],
    };

    const [total, boxes] = await Promise.all([
      prisma.boxBatch.count({ where }),
      prisma.boxBatch.findMany({
        where,
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          product: {
            select: {
              id: true,
              sku: true,
              title: true,
              description: true,
              imageDataUrl: true,
            },
          },
        },
        orderBy: { barcode: "asc" },
        skip,
        take,
      }),
    ]);

    const slimBoxes = boxes.map((b) => ({
      ...b,
      product: {
        id: b.product.id,
        sku: b.product.sku,
        title: b.product.title,
        description: b.product.description,
        imageDataUrl: b.product.imageDataUrl
          ? `/api/products/${encodeURIComponent(b.product.sku)}/image`
          : null,
      },
    }));

    return NextResponse.json({
      boxes: slimBoxes,
      pagination: buildPaginationMeta(total, page, pageSize),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const productOutSchema = z.object({
  invoiceRef: z.string().trim().min(2),
  items: z
    .array(
      z.object({
        boxId: z.string().min(1),
        qty: z.coerce.number().int().min(1),
      })
    )
    .min(1),
});

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const body = await request.json();
    const parsed = productOutSchema.parse(body);

    // STRICT RULE: Product OUT updates Medusa IF AND ONLY IF the Order ID /
    // Invoice is verified from the external Dashboard API OR is a finalized
    // INVOICED mechanic draft waiting for dispatch.
    const refTarget = parsed.invoiceRef.trim().toUpperCase();
    const mechDraft = await prisma.mechanicDraftOrder.findFirst({
      where: {
        status: "INVOICED",
        externalInvoiceNo: { equals: refTarget, mode: "insensitive" },
      },
      include: {
        mechanic: { select: { name: true, empCode: true } },
        warehouse: { select: { code: true } },
      },
    });

    let verifiedRefNo = refTarget;
    let verifiedPartyName = "";
    let verifiedSource: "EXTERNAL_API" | "MOCK" | "MECHANIC_DRAFT" = "EXTERNAL_API";
    const allowedQtyBySku = new Map<string, number>();

    if (mechDraft) {
      requireWarehouseScope(actor, mechDraft.warehouseId);
      verifiedRefNo = mechDraft.externalInvoiceNo!;
      verifiedPartyName = `${mechDraft.mechanic.name} (${mechDraft.mechanic.empCode || "MECH"})`;
      verifiedSource = "MECHANIC_DRAFT";
      const mechItems = await prisma.mechanicDraftItem.findMany({
        where: { draftOrderId: mechDraft.id },
        include: { product: { select: { sku: true } } },
      });
      for (const mi of mechItems) {
        const key = mi.product.sku.trim().toUpperCase();
        allowedQtyBySku.set(key, (allowedQtyBySku.get(key) ?? 0) + mi.qty);
      }
    } else {
      const verification = await verifyExternalInvoice(parsed.invoiceRef, "SALES");
      if (!verification.verified || !verification.invoice) {
        throw new ValidationError(
          `Order/Invoice "${parsed.invoiceRef}" was NOT found in the Dashboard API. Medusa stock was NOT updated.`
        );
      }

      if (
        actor.role === "INVENTORY_OPERATOR" &&
        actor.defaultWarehouseCode &&
        verification.invoice.warehouseCode &&
        verification.invoice.warehouseCode.trim().toUpperCase() !==
          actor.defaultWarehouseCode.trim().toUpperCase()
      ) {
        throw new ForbiddenError(
          `Invoice "${verification.invoice.refNo}" belongs to ${verification.invoice.warehouseCode}, not your warehouse (${actor.defaultWarehouseCode}).`
        );
      }

      verifiedRefNo = verification.invoice.refNo;
      verifiedPartyName = verification.invoice.partyName;
      verifiedSource = verification.source;
      for (const invItem of verification.invoice.items) {
        const key = invItem.sku.trim().toUpperCase();
        allowedQtyBySku.set(key, (allowedQtyBySku.get(key) ?? 0) + invItem.qty);
      }
    }

    const alreadySolved = await prisma.stockLedger.findFirst({
      where: {
        referenceType: "DASHBOARD_OUT",
        referenceId: verifiedRefNo,
      },
      select: { id: true },
    });
    if (alreadySolved) {
      throw new ConflictError(
        `Order/Invoice "${verifiedRefNo}" has already been dispatched.`
      );
    }

    // STRICT QUANTITY CAP: reject BEFORE updating local DB or syncing Medusa
    // if operator tries to dispatch a SKU not on the invoice or more than allowed.
    if (allowedQtyBySku.size > 0) {
      const requestedBoxes = await prisma.boxBatch.findMany({
        where: { id: { in: parsed.items.map((i) => i.boxId) } },
        select: { id: true, barcode: true, product: { select: { sku: true } } },
      });
      const boxSkuMap = new Map(
        requestedBoxes.map((b) => [b.id, b.product.sku.trim().toUpperCase()])
      );
      const requestedBySku = new Map<string, number>();
      for (const item of parsed.items) {
        const sku = boxSkuMap.get(item.boxId);
        if (!sku) continue;
        requestedBySku.set(sku, (requestedBySku.get(sku) ?? 0) + item.qty);
      }
      for (const [sku, reqQty] of requestedBySku.entries()) {
        const maxAllowed = allowedQtyBySku.get(sku);
        if (maxAllowed === undefined) {
          throw new ValidationError(
            `Product ${sku} is not in invoice "${verifiedRefNo}". Dispatch rejected and Medusa was NOT updated.`
          );
        }
        if (reqQty > maxAllowed) {
          throw new ValidationError(
            `Quantity exceeds invoice "${verifiedRefNo}" for ${sku}: requested ${reqQty}, allowed ${maxAllowed}. Dispatch rejected and Medusa was NOT updated.`
          );
        }
      }
    }

    const isMechanicInvoice = Boolean(mechDraft);
    const touchedBarcodes: string[] = [];
    const results = await prisma.$transaction(async (tx) => {
      const processed = [];
      for (const item of parsed.items) {
        const box = await tx.boxBatch.findUnique({
          where: { id: item.boxId },
          include: { product: true },
        });
        if (!box) throw new NotFoundError("Scanned box not found");
        requireWarehouseScope(actor, box.warehouseId);

        const updated = isMechanicInvoice
          ? await tx.boxBatch.updateMany({
              where: {
                id: box.id,
                reservedMechanicQty: { gte: item.qty },
              },
              data: {
                reservedMechanicQty: { decrement: item.qty },
                soldQty: { increment: item.qty },
              },
            })
          : await tx.boxBatch.updateMany({
              where: {
                id: box.id,
                status: "ACTIVE",
                availableQty: { gte: item.qty },
              },
              data: {
                availableQty: { decrement: item.qty },
                soldQty: { increment: item.qty },
              },
            });

        if (updated.count !== 1) {
          throw new ConflictError(
            isMechanicInvoice
              ? `Not enough mechanic-reserved stock in box ${box.barcode}`
              : `Not enough available stock in box ${box.barcode}`
          );
        }

        let refreshed = await tx.boxBatch.findUniqueOrThrow({
          where: { id: box.id },
        });
        if (
          refreshed.availableQty === 0 &&
          refreshed.reservedMechanicQty === 0 &&
          refreshed.reservedOrderQty === 0 &&
          refreshed.inTransitQty === 0
        ) {
          refreshed = await tx.boxBatch.update({
            where: { id: refreshed.id },
            data: { status: "EMPTY" },
          });
        }
        assertBoxAccountingInvariant(refreshed);
        touchedBarcodes.push(refreshed.barcode);

        await tx.stockLedger.create({
          data: {
            boxBatchId: refreshed.id,
            warehouseId: refreshed.warehouseId,
            productId: refreshed.productId,
            movementType: "SALE",
            qtyDelta: isMechanicInvoice ? 0 : -item.qty,
            availableAfter: refreshed.availableQty,
            referenceType: "DASHBOARD_OUT",
            referenceId: verifiedRefNo,
            actorId: actor.userId,
            note: `Product OUT against verified invoice ${verifiedRefNo} (${verifiedPartyName})`,
          },
        });

        await enqueueMedusaStockSync(tx, {
          productId: refreshed.productId,
          warehouseId: refreshed.warehouseId,
          eventType: "ORDER_DISPATCHED",
          reason: `Verified OUT ${verifiedRefNo}`,
        });

        processed.push({
          barcode: refreshed.barcode,
          sku: box.product.sku,
          qty: item.qty,
        });
      }
      return processed;
    });

    await Promise.all(touchedBarcodes.map((b) => invalidateInventoryCaches(b)));
    void processMedusaOutbox();

    return NextResponse.json({
      ok: true,
      invoiceRef: verifiedRefNo,
      partyName: verifiedPartyName,
      source: verifiedSource,
      medusaSynced: true,
      items: results,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
