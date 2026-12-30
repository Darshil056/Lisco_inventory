import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import {
  submitBillingConfirmationRequest,
  submitMechanicPartRequest,
} from "@/services/mechanic.service";

export async function GET() {
  try {
    const mechanic = await requireRole(["MECHANIC"]);

    const [tickets, partRequests, custodyItems, billingRequests, products] =
      await Promise.all([
        prisma.serviceTicket.findMany({
          where: { mechanicId: mechanic.userId },
          orderBy: { createdAt: "desc" },
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
          },
        }),
        prisma.mechanicPartRequest.findMany({
          where: { mechanicId: mechanic.userId },
          orderBy: { createdAt: "desc" },
          include: {
            ticket: { select: { ticketNo: true, customerName: true } },
            product: { select: { id: true, sku: true, title: true } },
            warehouse: { select: { code: true } },
          },
        }),
        prisma.mechanicCustodyItem.findMany({
          where: { mechanicId: mechanic.userId },
          orderBy: { createdAt: "desc" },
          include: {
            ticket: {
              select: {
                id: true,
                ticketNo: true,
                customerName: true,
                salesInvoices: {
                  select: {
                    id: true,
                    invoiceNo: true,
                    privateFiles: { select: { id: true } },
                  },
                },
              },
            },
            product: { select: { id: true, sku: true, title: true, unitPrice: true } },
            boxBatch: { select: { barcode: true } },
            warehouse: { select: { code: true } },
            billingRequests: {
              select: { id: true, qtyUsed: true, status: true },
            },
          },
        }),
        prisma.billingConfirmationRequest.findMany({
          where: { mechanicId: mechanic.userId },
          orderBy: { createdAt: "desc" },
          include: {
            ticket: { select: { ticketNo: true } },
            product: { select: { sku: true, title: true } },
            salesInvoice: {
              select: {
                id: true,
                invoiceNo: true,
                totalAmount: true,
                privateFiles: { select: { id: true } },
              },
            },
          },
        }),
        prisma.product.findMany({
          orderBy: { sku: "asc" },
          select: { id: true, sku: true, title: true, unitPrice: true, uom: true },
        }),
      ]);

    return NextResponse.json({
      mechanic,
      tickets,
      partRequests,
      custodyItems,
      billingRequests,
      products,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const mechanicActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("SUBMIT_PART_REQUEST"),
    ticketId: z.string().min(1),
    productId: z.string().min(1),
    requestedQty: z.coerce.number().int().min(1),
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal("SUBMIT_MULTI_PART_REQUEST"),
    ticketId: z.string().min(1),
    items: z
      .array(
        z.object({
          productId: z.string().min(1),
          requestedQty: z.coerce.number().int().min(1),
        })
      )
      .min(1, "Add at least one part"),
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal("SUBMIT_BILLING_REQUEST"),
    custodyItemId: z.string().min(1),
    qtyUsed: z.coerce.number().int().min(1),
    notes: z.string().optional(),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const mechanic = await requireRole(["MECHANIC"]);
    const body = await request.json();
    const parsed = mechanicActionSchema.parse(body);

    if (parsed.action === "SUBMIT_PART_REQUEST") {
      const req = await submitMechanicPartRequest({
        ticketId: parsed.ticketId,
        mechanicId: mechanic.userId,
        productId: parsed.productId,
        requestedQty: parsed.requestedQty,
        notes: parsed.notes,
      });
      return NextResponse.json({ partRequest: req }, { status: 201 });
    }

    if (parsed.action === "SUBMIT_MULTI_PART_REQUEST") {
      const partRequests = [];
      for (const item of parsed.items) {
        const req = await submitMechanicPartRequest({
          ticketId: parsed.ticketId,
          mechanicId: mechanic.userId,
          productId: item.productId,
          requestedQty: item.requestedQty,
          notes: parsed.notes,
        });
        partRequests.push(req);
      }
      return NextResponse.json({ partRequests }, { status: 201 });
    }

    const billingReq = await submitBillingConfirmationRequest({
      mechanicId: mechanic.userId,
      custodyItemId: parsed.custodyItemId,
      qtyUsed: parsed.qtyUsed,
      notes: parsed.notes,
    });
    return NextResponse.json({ billingRequest: billingReq }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
