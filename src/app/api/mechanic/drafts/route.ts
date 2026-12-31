import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import {
  ConflictError,
  ForbiddenError,
  handleApiError,
  NotFoundError,
} from "@/lib/errors";
import { assertBoxAccountingInvariant } from "@/services/inventory.service";
import {
  createMedusaDraftOrder,
  enqueueMedusaStockSync,
  processMedusaOutbox,
} from "@/services/medusa.service";
import { invalidateInventoryCaches } from "@/lib/cache";
import {
  buildPaginationMeta,
  paginateArray,
  parsePagination,
} from "@/lib/pagination";

export async function GET(request: NextRequest) {
  try {
    const mechanic = await requireRole(["MECHANIC"]);
    const search = (request.nextUrl.searchParams.get("search") || "").trim();
    const { page, pageSize, skip, take } = parsePagination(request.nextUrl, {
      pageSize: 10,
      maxPageSize: 50,
    });
    const pPage = Math.max(
      1,
      Number(request.nextUrl.searchParams.get("ppage") || 1) || 1
    );
    const pPageSize = Math.min(
      50,
      Math.max(
        1,
        Number(request.nextUrl.searchParams.get("ppageSize") || 12) || 12
      )
    );

    const [ackTotal, pendingAck, reservedDrafts] = await Promise.all([
      prisma.mechanicDraftOrder.count({
        where: { mechanicId: mechanic.userId, status: "PENDING_ACK" },
      }),
      prisma.mechanicDraftOrder.findMany({
        where: { mechanicId: mechanic.userId, status: "PENDING_ACK" },
        orderBy: { createdAt: "desc" },
        skip,
        take,
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  sku: true,
                  title: true,
                  imageDataUrl: true,
                  description: true,
                },
              },
              boxBatch: { select: { id: true, barcode: true } },
            },
          },
        },
      }),
      prisma.mechanicDraftOrder.findMany({
        where: { mechanicId: mechanic.userId, status: "RESERVED" },
        include: {
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  sku: true,
                  title: true,
                  imageDataUrl: true,
                  description: true,
                },
              },
            },
          },
        },
      }),
    ]);

    const productMap = new Map<
      string,
      {
        productId: string;
        sku: string;
        title: string;
        imageDataUrl: string | null;
        description: string | null;
        totalQty: number;
      }
    >();

    for (const draft of reservedDrafts) {
      for (const item of draft.items) {
        const existing = productMap.get(item.productId);
        if (existing) {
          existing.totalQty += item.qty;
        } else {
          productMap.set(item.productId, {
            productId: item.productId,
            sku: item.product.sku,
            title: item.product.title,
            imageDataUrl: item.product.imageDataUrl,
            description: item.product.description,
            totalQty: item.qty,
          });
        }
      }
    }

    let allProducts = Array.from(productMap.values());
    if (search) {
      const q = search.toLowerCase();
      allProducts = allProducts.filter(
        (p) =>
          p.sku.toLowerCase().includes(q) ||
          p.title.toLowerCase().includes(q) ||
          (p.description?.toLowerCase().includes(q) ?? false)
      );
    }
    const pagedProducts = paginateArray(allProducts, pPage, pPageSize);

    const slimPendingAck = pendingAck.map((d) => ({
      ...d,
      items: d.items.map((item) => ({
        ...item,
        product: {
          ...item.product,
          imageDataUrl: item.product.imageDataUrl
            ? `/api/products/${encodeURIComponent(item.product.sku)}/image`
            : null,
        },
      })),
    }));

    const slimMyProducts = pagedProducts.items.map((p) => ({
      ...p,
      imageDataUrl: p.imageDataUrl
        ? `/api/products/${encodeURIComponent(p.sku)}/image`
        : null,
    }));

    return NextResponse.json({
      pendingAck: slimPendingAck,
      myProducts: slimMyProducts,
      pagination: buildPaginationMeta(ackTotal, page, pageSize),
      productsPagination: pagedProducts.pagination,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const ackSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ACKNOWLEDGE_RECEIPT"),
    draftOrderId: z.string().min(1),
  }),
  z.object({
    action: z.literal("REPORT_ISSUE"),
    draftOrderId: z.string().min(1),
    note: z.string().trim().min(2).max(500),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const mechanic = await requireRole(["MECHANIC"]);
    const body = await request.json();
    const parsed = ackSchema.parse(body);

    const draft = await prisma.mechanicDraftOrder.findUnique({
      where: { id: parsed.draftOrderId },
      include: {
        mechanic: true,
        warehouse: true,
        items: { include: { product: true, boxBatch: true } },
      },
    });
    if (!draft) throw new NotFoundError("Assigned part handoff not found");
    if (draft.mechanicId !== mechanic.userId) {
      throw new ForbiddenError("This handoff is assigned to a different mechanic");
    }
    if (draft.status !== "PENDING_ACK") {
      throw new ConflictError(`Already handled (status: ${draft.status})`);
    }

    if (parsed.action === "REPORT_ISSUE") {
      const updated = await prisma.mechanicDraftOrder.update({
        where: { id: draft.id },
        data: {
          status: "DISPUTED",
          ackNote: parsed.note,
          acknowledgedAt: new Date(),
        },
      });
      return NextResponse.json({ draft: updated });
    }

    const touchedBarcodes: string[] = [];

    // 1. Reserve stock locally in PostgreSQL
    await prisma.$transaction(async (tx) => {
      for (const item of draft.items) {
        const updatedBox = await tx.boxBatch.updateMany({
          where: {
            id: item.boxBatchId,
            status: "ACTIVE",
            availableQty: { gte: item.qty },
          },
          data: {
            availableQty: { decrement: item.qty },
            reservedMechanicQty: { increment: item.qty },
          },
        });
        if (updatedBox.count !== 1) {
          throw new ConflictError(
            `Not enough stock left in box ${item.boxBatch.barcode}`
          );
        }

        const refreshed = await tx.boxBatch.findUniqueOrThrow({
          where: { id: item.boxBatchId },
        });
        assertBoxAccountingInvariant(refreshed);
        touchedBarcodes.push(refreshed.barcode);

        await tx.stockLedger.create({
          data: {
            boxBatchId: refreshed.id,
            warehouseId: refreshed.warehouseId,
            productId: refreshed.productId,
            movementType: "RESERVE_MECHANIC",
            qtyDelta: -item.qty,
            availableAfter: refreshed.availableQty,
            referenceType: "MECH_DRAFT_ACK",
            referenceId: draft.draftNo,
            actorId: mechanic.userId,
            note: `Mechanic ${draft.mechanic.name} accepted ${draft.draftNo}`,
          },
        });

        await enqueueMedusaStockSync(tx, {
          productId: refreshed.productId,
          warehouseId: refreshed.warehouseId,
          eventType: "MECHANIC_ISSUED",
          reason: `Reserved for ${draft.mechanic.name} (${draft.draftNo})`,
        });
      }
    });

    // 2. Create Draft Order + Reservation Items in Medusa so both Draft Orders
    //    and Inventory/Reservations pages reflect Reserved qty immediately
    const medusaRes = await createMedusaDraftOrder({
      draftNo: draft.draftNo,
      mechanicEmail: draft.mechanic.email,
      mechanicName: draft.mechanic.name,
      medusaStockLocationId: draft.warehouse.medusaStockLocationId,
      items: draft.items.map((i) => ({
        medusaVariantId: i.product.medusaVariantId,
        medusaInventoryItemId: i.product.medusaInventoryItemId,
        sku: i.product.sku,
        title: i.product.title,
        qty: i.qty,
        unitPrice: Number(i.unitPrice),
      })),
    });

    const updatedDraft = await prisma.mechanicDraftOrder.update({
      where: { id: draft.id },
      data: {
        status: "RESERVED",
        medusaDraftOrderId: medusaRes.medusaDraftOrderId,
        acknowledgedAt: new Date(),
      },
    });

    await Promise.all(touchedBarcodes.map((b) => invalidateInventoryCaches(b)));
    void processMedusaOutbox();

    return NextResponse.json({
      ok: true,
      draft: updatedDraft,
      medusaDraftOrderId: medusaRes.medusaDraftOrderId,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
