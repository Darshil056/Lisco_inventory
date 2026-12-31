import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  requireRole,
  requireWarehouseScope,
} from "@/lib/auth";
import { ConflictError, handleApiError, NotFoundError } from "@/lib/errors";
import { assertBoxAccountingInvariant } from "@/services/inventory.service";
import {
  enqueueMedusaStockSync,
  processMedusaOutbox,
  updateMedusaDraftOrder,
} from "@/services/medusa.service";
import { invalidateInventoryCaches } from "@/lib/cache";

const patchDraftSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: z.string().min(1),
        qty: z.coerce.number().int().min(0),
      })
    )
    .min(1),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ draftId: string }> }
) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const { draftId } = await context.params;
    const body = await request.json();
    const parsed = patchDraftSchema.parse(body);

    const touchedBarcodes: string[] = [];

    const updatedDraft = await prisma.$transaction(async (tx) => {
      const draft = await tx.mechanicDraftOrder.findUnique({
        where: { id: draftId },
        include: {
          items: { include: { product: true, boxBatch: true } },
        },
      });
      if (!draft) throw new NotFoundError("Mechanic draft order not found");
      requireWarehouseScope(actor, draft.warehouseId);
      if (draft.status !== "RESERVED" && draft.status !== "PENDING_ACK") {
        throw new ConflictError(
          `Only WAITING ACK or RESERVED draft orders can be edited (current: ${draft.status})`
        );
      }

      const qtyByItemId = new Map(parsed.items.map((i) => [i.itemId, i.qty]));
      for (const item of draft.items) {
        if (!qtyByItemId.has(item.id)) continue;
        const nextQty = qtyByItemId.get(item.id)!;
        if (nextQty > item.qty) {
          throw new ConflictError(
            `You can only reduce quantities on a draft (${item.product.sku}: max ${item.qty})`
          );
        }
        const releaseQty = item.qty - nextQty;
        if (releaseQty === 0) continue;

        if (draft.status === "RESERVED") {
          const updatedBox = await tx.boxBatch.updateMany({
            where: {
              id: item.boxBatchId,
              reservedMechanicQty: { gte: releaseQty },
            },
            data: {
              reservedMechanicQty: { decrement: releaseQty },
              availableQty: { increment: releaseQty },
              status: "ACTIVE",
            },
          });
          if (updatedBox.count !== 1) {
            throw new ConflictError(`Could not release stock on ${item.boxBatch.barcode}`);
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
              movementType: "RETURN_MECHANIC",
              qtyDelta: releaseQty,
              availableAfter: refreshed.availableQty,
              referenceType: "DRAFT_EDIT",
              referenceId: draft.draftNo,
              actorId: actor.userId,
              note: `Reduced draft ${draft.draftNo} by ${releaseQty} unit(s)`,
            },
          });

          await enqueueMedusaStockSync(tx, {
            productId: refreshed.productId,
            warehouseId: refreshed.warehouseId,
            eventType: "MECHANIC_RETURNED",
            reason: `Draft ${draft.draftNo} reduced`,
          });
        }

        if (nextQty === 0) {
          await tx.mechanicDraftItem.delete({ where: { id: item.id } });
        } else {
          await tx.mechanicDraftItem.update({
            where: { id: item.id },
            data: { qty: nextQty },
          });
        }
      }

      const remainingCount = await tx.mechanicDraftItem.count({
        where: { draftOrderId: draft.id },
      });
      if (remainingCount === 0) {
        await tx.mechanicDraftOrder.update({
          where: { id: draft.id },
          data: { status: "CANCELLED" },
        });
      }

      return tx.mechanicDraftOrder.findUniqueOrThrow({
        where: { id: draft.id },
        include: {
          mechanic: { select: { id: true, name: true, empCode: true } },
          warehouse: { select: { id: true, code: true } },
          items: { include: { product: true, boxBatch: true } },
        },
      });
    });

    // Update the Draft Order in Medusa first so availability reflects the change
    if (updatedDraft.medusaDraftOrderId) {
      await updateMedusaDraftOrder({
        medusaDraftOrderId: updatedDraft.medusaDraftOrderId,
        items: updatedDraft.items.map((i) => ({
          medusaVariantId: i.product.medusaVariantId,
          sku: i.product.sku,
          title: i.product.title,
          qty: i.qty,
          unitPrice: Number(i.unitPrice),
        })),
      });
    }

    await Promise.all(touchedBarcodes.map((b) => invalidateInventoryCaches(b)));
    void processMedusaOutbox();

    return NextResponse.json({ draft: updatedDraft });
  } catch (err) {
    return handleApiError(err);
  }
}
