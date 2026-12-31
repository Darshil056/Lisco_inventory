import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  MANAGER_OR_ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
  requireWarehouseScope,
} from "@/lib/auth";
import { ConflictError, handleApiError, NotFoundError } from "@/lib/errors";
import { finalizeMechanicSalesInvoice } from "@/services/invoice.service";

export async function GET() {
  try {
    const user = await requireRole(MANAGER_OR_ADMIN_ROLES);
    const scopedWarehouseId = getScopedWarehouseId(user);

    const billingRequests = await prisma.billingConfirmationRequest.findMany({
      where: scopedWarehouseId
        ? { ticket: { warehouseId: scopedWarehouseId } }
        : undefined,
      orderBy: { createdAt: "desc" },
      include: {
        ticket: true,
        mechanic: { select: { id: true, name: true, empCode: true } },
        product: { select: { id: true, sku: true, title: true, unitPrice: true, gstRate: true } },
        custodyItem: { include: { boxBatch: { select: { barcode: true } } } },
        salesInvoice: { select: { id: true, invoiceNo: true, totalAmount: true } },
      },
    });

    return NextResponse.json({ billingRequests });
  } catch (err) {
    return handleApiError(err);
  }
}

const decisionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("REJECT"),
    billingRequestId: z.string().min(1),
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal("APPROVE_AND_INVOICE"),
    billingRequestIds: z.array(z.string().min(1)).min(1),
    invoiceTemplateId: z.string().optional(),
    paidAmount: z.coerce.number().min(0).optional(),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(MANAGER_OR_ADMIN_ROLES);
    const body = await request.json();
    const parsed = decisionSchema.parse(body);

    if (parsed.action === "REJECT") {
      const req = await prisma.billingConfirmationRequest.findUnique({
        where: { id: parsed.billingRequestId },
        include: { ticket: { select: { warehouseId: true } } },
      });
      if (!req) throw new NotFoundError("Billing confirmation request not found");
      requireWarehouseScope(actor, req.ticket.warehouseId);
      if (req.status !== "PENDING") {
        throw new ConflictError(`Request is already ${req.status}`);
      }
      const updated = await prisma.billingConfirmationRequest.update({
        where: { id: req.id },
        data: {
          status: "REJECTED",
          notes: parsed.notes?.trim() || req.notes,
          reviewedById: actor.userId,
          reviewedAt: new Date(),
        },
      });
      return NextResponse.json({ billingRequest: updated });
    }

    const invoice = await finalizeMechanicSalesInvoice({
      billingRequestIds: parsed.billingRequestIds,
      invoiceTemplateId: parsed.invoiceTemplateId,
      paidAmount: parsed.paidAmount,
      actorId: actor.userId,
    });
    return NextResponse.json({ invoice }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
