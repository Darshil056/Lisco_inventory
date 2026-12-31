import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  MANAGER_OR_ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
  requireWarehouseScope,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import {
  finalizeDirectCustodySalesInvoice,
  finalizeMechanicSalesInvoice,
  finalizeOrderSalesInvoice,
  persistPrivateInvoicePdf,
} from "@/services/invoice.service";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(MANAGER_OR_ADMIN_ROLES);
    const scopedWarehouseId = getScopedWarehouseId(user);

    const { searchParams } = request.nextUrl;
    const search = (searchParams.get("search") || "").trim();
    const sourceType = (searchParams.get("sourceType") || "ALL").toUpperCase();
    const page = Math.max(0, Number(searchParams.get("page") || 0));
    const take = Math.min(50, Math.max(1, Number(searchParams.get("take") || 20)));

    const invoiceWhere: Prisma.SalesInvoiceWhereInput = {};
    if (scopedWarehouseId) {
      invoiceWhere.warehouseId = scopedWarehouseId;
    }
    if (sourceType === "ORDER" || sourceType === "MECHANIC") {
      invoiceWhere.sourceType = sourceType;
    }
    if (search) {
      invoiceWhere.OR = [
        { invoiceNo: { contains: search, mode: "insensitive" } },
        { customerName: { contains: search, mode: "insensitive" } },
        { customerGstin: { contains: search, mode: "insensitive" } },
        { salesOrder: { orderNumber: { contains: search, mode: "insensitive" } } },
        { salesOrder: { trackingNumber: { contains: search, mode: "insensitive" } } },
        { ticket: { ticketNo: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [
      invoices,
      invoicesTotal,
      readyOrders,
      pendingBillingRequests,
      openCustodyItems,
      templates,
    ] = await Promise.all([
      prisma.salesInvoice.findMany({
        where: invoiceWhere,
        orderBy: { finalizedAt: "desc" },
        skip: page * take,
        take,
        select: {
          id: true,
          invoiceNo: true,
          sourceType: true,
          customerName: true,
          customerGstin: true,
          placeOfSupplyStateCode: true,
          paymentTerms: true,
          paidAmount: true,
          balanceDue: true,
          templateNotes: true,
          subtotal: true,
          cgstAmount: true,
          sgstAmount: true,
          igstAmount: true,
          roundOff: true,
          totalAmount: true,
          pdfStorageKey: true,
          finalizedAt: true,
          warehouse: { select: { code: true, name: true, stateCode: true } },
          salesOrder: {
            select: { orderNumber: true, courierName: true, trackingNumber: true },
          },
          ticket: { select: { ticketNo: true } },
          privateFiles: { select: { id: true, fileName: true } },
          lines: {
            select: {
              id: true,
              hsn: true,
              description: true,
              qty: true,
              unitPrice: true,
              taxableValue: true,
              gstRate: true,
              cgstAmount: true,
              sgstAmount: true,
              igstAmount: true,
              lineTotal: true,
            },
          },
        },
      }),
      prisma.salesInvoice.count({ where: invoiceWhere }),
      prisma.salesOrder.findMany({
        where: {
          status: { in: ["RESERVED", "PACKED"] },
          ...(scopedWarehouseId ? { warehouseId: scopedWarehouseId } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 40,
        select: {
          id: true,
          orderNumber: true,
          customerName: true,
          shippingAddress: true,
          placeOfSupplyStateCode: true,
          status: true,
          courierName: true,
          trackingNumber: true,
          warehouse: { select: { id: true, code: true, stateCode: true } },
          items: {
            select: {
              id: true,
              qtyOrdered: true,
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
                select: {
                  qtyReserved: true,
                  boxBatch: { select: { barcode: true } },
                },
              },
            },
          },
        },
      }),
      prisma.billingConfirmationRequest.findMany({
        where: {
          status: "PENDING",
          ...(scopedWarehouseId ? { ticket: { warehouseId: scopedWarehouseId } } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 60,
        select: {
          id: true,
          qtyUsed: true,
          customerName: true,
          notes: true,
          status: true,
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
        where: {
          status: "ISSUED",
          ...(scopedWarehouseId ? { warehouseId: scopedWarehouseId } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 80,
        select: {
          id: true,
          qtyIssued: true,
          qtyReturned: true,
          qtySold: true,
          qtyDamaged: true,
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
      prisma.invoiceTemplate.findMany({
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      }),
    ]);

    const orderWarehouseIds = Array.from(
      new Set(readyOrders.map((o) => o.warehouse.id))
    );
    const orderProductIds = Array.from(
      new Set(readyOrders.flatMap((o) => o.items.map((it) => it.product.id)))
    );

    const shelfBoxes =
      orderWarehouseIds.length > 0 && orderProductIds.length > 0
        ? await prisma.boxBatch.findMany({
            where: {
              status: "ACTIVE",
              warehouseId: { in: orderWarehouseIds },
              productId: { in: orderProductIds },
              OR: [{ availableQty: { gt: 0 } }, { reservedOrderQty: { gt: 0 } }],
            },
            orderBy: { barcode: "asc" },
            take: 100,
            select: {
              id: true,
              barcode: true,
              warehouseId: true,
              productId: true,
              availableQty: true,
              reservedOrderQty: true,
              warehouse: { select: { code: true } },
              product: { select: { sku: true } },
            },
          })
        : [];

    return NextResponse.json({
      invoices,
      invoicesTotal,
      readyOrders,
      pendingBillingRequests,
      openCustodyItems,
      shelfBoxes,
      templates,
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
    invoiceTemplateId: z.string().optional(),
    paidAmount: z.coerce.number().min(0).optional(),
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
    invoiceTemplateId: z.string().optional(),
    paidAmount: z.coerce.number().min(0).optional(),
  }),
  z.object({
    sourceType: z.literal("MECHANIC_DIRECT"),
    invoiceTemplateId: z.string().optional(),
    paidAmount: z.coerce.number().min(0).optional(),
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
    const actor = await requireRole(MANAGER_OR_ADMIN_ROLES);
    const body = await request.json();
    const parsed = invoiceSchema.parse(body);

    if (parsed.sourceType === "ORDER") {
      const order = await prisma.salesOrder.findUnique({
        where: { id: parsed.salesOrderId },
        select: { warehouseId: true },
      });
      if (order) requireWarehouseScope(actor, order.warehouseId);
      const invoice = await finalizeOrderSalesInvoice({
        salesOrderId: parsed.salesOrderId,
        courierName: parsed.courierName,
        trackingNumber: parsed.trackingNumber,
        scannedBoxes: parsed.scannedBoxes,
        invoiceTemplateId: parsed.invoiceTemplateId,
        paidAmount: parsed.paidAmount,
        actorId: actor.userId,
      });
      return NextResponse.json({ invoice }, { status: 201 });
    }

    if (parsed.sourceType === "MECHANIC_DIRECT") {
      const invoice = await finalizeDirectCustodySalesInvoice({
        items: parsed.items,
        invoiceTemplateId: parsed.invoiceTemplateId,
        paidAmount: parsed.paidAmount,
        actorId: actor.userId,
      });
      return NextResponse.json({ invoice }, { status: 201 });
    }

    if (parsed.sourceType === "REGENERATE_PDF") {
      const existing = await prisma.salesInvoice.findUnique({
        where: { id: parsed.invoiceId },
        select: { warehouseId: true },
      });
      if (existing) requireWarehouseScope(actor, existing.warehouseId);
      const res = await persistPrivateInvoicePdf(parsed.invoiceId, actor.userId);
      return NextResponse.json({
        ok: true,
        privateFileId: res.privateFile.id,
        storageKey: res.storageKey,
      });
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
