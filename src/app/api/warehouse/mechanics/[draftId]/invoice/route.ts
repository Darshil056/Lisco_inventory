import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  requireRole,
  requireWarehouseScope,
} from "@/lib/auth";
import { ConflictError, handleApiError, NotFoundError } from "@/lib/errors";
import { requestFinalInvoiceFromDraft } from "@/services/dashboard-api.service";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ draftId: string }> }
) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const { draftId } = await context.params;

    const draft = await prisma.mechanicDraftOrder.findUnique({
      where: { id: draftId },
      include: {
        mechanic: true,
        warehouse: true,
        items: { include: { product: true, boxBatch: true } },
      },
    });
    if (!draft) throw new NotFoundError("Mechanic draft order not found");
    requireWarehouseScope(actor, draft.warehouseId);
    if (draft.status !== "RESERVED") {
      throw new ConflictError(
        `Final invoice can only be requested for RESERVED drafts (current: ${draft.status})`
      );
    }
    if (draft.items.length === 0) {
      throw new ConflictError("Draft order has no items left to invoice");
    }

    // 1. Request external Dashboard API to generate the invoice number.
    //    Stock stays in RESERVED_MECHANIC until dispatched in Product OUT!
    const invRes = await requestFinalInvoiceFromDraft({
      draftNo: draft.draftNo,
      medusaDraftOrderId: draft.medusaDraftOrderId,
      mechanicName: draft.mechanic.name,
      mechanicEmpCode: draft.mechanic.empCode,
      warehouseCode: draft.warehouse.code,
      items: draft.items.map((i) => ({
        sku: i.product.sku,
        title: i.product.title,
        qty: i.qty,
        unitPrice: Number(i.unitPrice),
      })),
    });

    // 2. Mark draft as INVOICED — now selectable in Product OUT (/warehouse/out)
    //    to actually move RESERVED_MECHANIC -> SOLD and update Medusa.
    const updatedDraft = await prisma.mechanicDraftOrder.update({
      where: { id: draft.id },
      data: {
        status: "INVOICED",
        externalInvoiceNo: invRes.invoiceNo,
        externalInvoiceUrl: invRes.invoiceUrl,
        invoicedAt: new Date(),
      },
    });

    return NextResponse.json({
      ok: true,
      draft: updatedDraft,
      invoiceNo: invRes.invoiceNo,
      source: invRes.source,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
