import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ADMIN_ROLES, requireRole } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import {
  finalizeDirectCustodySalesInvoice,
  finalizeMechanicSalesInvoice,
  finalizeOrderSalesInvoice,
  persistPrivateInvoicePdf,
} from "@/services/invoice.service";

export async function GET() {
  try {
    await requireRole(ADMIN_ROLES);

    const [invoices, readyOrders, pendingBillingRequests, openCustodyItems] =
      await Promise.all([
        prisma.salesInvoice.findMany({
          orderBy: { finalizedAt: "desc" },
          take: 40,
          include: {
            warehouse: { select: { code: true, name: true, stateCode: true } },
            salesOrder: {
              select: { orderNumber: true, courierName: true, trackingNumber: true },
            },
            ticket: { select: { ticketNo: true } },
            lines: true,
            privateFiles: { select: { id: true, fileName: true } },
          },
        }),
        prisma.salesOrder.findMany({
          where: { status: { in: ["RESERVED", "PACKED"] } },
          orderBy: { createdAt: "desc" },
          include: {
            warehouse: { select: { id: true, code: true, stateCode: true } },
            items: {
              include: {
                product: {
                  select: {
                    id: true,
                    sku: true,
                    title: true,
                    unitPrice: true,
                    gstRate: true,
                  },
                },
                allocations: {
                  include: { boxBatch: { select: { barcode: true } } },
                },
              },
            },
          },
        }),
        prisma.billingConfirmationRequest.findMany({
          where: { status: "PENDING" },
          orderBy: { createdAt: "desc" },
          include: {
            ticket: {
              select: {
                id: true,
                ticketNo: true,
                customerName: true,
                customerStateCode: true,
                customerGstin: true,
                warehouse: { select: { code: true, stateCode: true } },
              },
            },
            mechanic: { select: { name: true, empCode: true } },
            product: {
              select: { sku: true, title: true, unitPrice: true, gstRate: true },
            },
          },
        }),
        prisma.mechanicCustodyItem.findMany({
          where: { status: "ISSUED" },
          orderBy: { createdAt: "desc" },
          include: {
            ticket: {
              select: {
                id: true,
                ticketNo: true,
                customerName: true,
                customerStateCode: true,
                customerGstin: true,
                warehouse: { select: { code: true, stateCode: true } },
              },
            },
            mechanic: { select: { id: true, name: true, empCode: true } },
            product: {
              select: {
                id: true,
                sku: true,
                title: true,
                unitPrice: true,
                gstRate: true,
              },
            },
            boxBatch: { select: { barcode: true } },
            billingRequests: {
              where: { status: "PENDING" },
              select: { id: true, qtyUsed: true },
            },
          },
        }),
      ]);

    return NextResponse.json({
      invoices,
      readyOrders,
      pendingBillingRequests,
      openCustodyItems,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const invoiceSchema = z.discriminatedUnion("sourceType", [
  z.object({
    sourceType: z.literal("ORDER"),
    salesOrderId: z.string().min(1),
    courierName: z.string().min(2).optional(),
    trackingNumber: z.string().min(3).optional(),
    scannedBoxes: z
      .array(
        z.object({
          barcode: z.string().min(1),
          qty: z.coerce.number().int().min(1),
        })
      )
      .optional(),
  }),
  z.object({
    sourceType: z.literal("MECHANIC"),
    billingRequestIds: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    sourceType: z.literal("MECHANIC_DIRECT"),
    items: z
      .array(
        z.object({
          custodyItemId: z.string().min(1),
          qtyUsed: z.coerce.number().int().min(1),
        })
      )
      .min(1),
  }),
  z.object({
    sourceType: z.literal("REGENERATE_PDF"),
    invoiceId: z.string().min(1),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const body = await request.json();
    const parsed = invoiceSchema.parse(body);

    if (parsed.sourceType === "ORDER") {
      const invoice = await finalizeOrderSalesInvoice({
        salesOrderId: parsed.salesOrderId,
        courierName: parsed.courierName,
        trackingNumber: parsed.trackingNumber,
        scannedBoxes: parsed.scannedBoxes,
        actorId: actor.userId,
      });
      return NextResponse.json({ invoice }, { status: 201 });
    }

    if (parsed.sourceType === "MECHANIC_DIRECT") {
      const invoice = await finalizeDirectCustodySalesInvoice({
        items: parsed.items,
        actorId: actor.userId,
      });
      return NextResponse.json({ invoice }, { status: 201 });
    }

    if (parsed.sourceType === "REGENERATE_PDF") {
      const res = await persistPrivateInvoicePdf(parsed.invoiceId, actor.userId);
      return NextResponse.json({
        ok: true,
        privateFileId: res.privateFile.id,
        storageKey: res.storageKey,
      });
    }

    const invoice = await finalizeMechanicSalesInvoice({
      billingRequestIds: parsed.billingRequestIds,
      actorId: actor.userId,
    });
    return NextResponse.json({ invoice }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
