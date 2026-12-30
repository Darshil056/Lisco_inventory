import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  MANAGER_OR_ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
  requireWarehouseScope,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import {
  cancelSalesOrderLock,
  createAndLockSalesOrder,
  packOrderWithTracking,
} from "@/services/order.service";
import { finalizeOrderSalesInvoice } from "@/services/invoice.service";

export async function GET() {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const scopedWarehouseId = getScopedWarehouseId(user);

    const [orders, warehouses, products, activeBoxes] = await Promise.all([
      prisma.salesOrder.findMany({
        where: scopedWarehouseId ? { warehouseId: scopedWarehouseId } : undefined,
        orderBy: { createdAt: "desc" },
        take: 40,
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, title: true } },
              allocations: {
                include: {
                  boxBatch: { select: { id: true, barcode: true, availableQty: true } },
                },
              },
            },
          },
          invoices: {
            include: { privateFiles: { select: { id: true } } },
          },
        },
      }),
      prisma.warehouse.findMany({
        where: {
          isActive: true,
          ...(scopedWarehouseId ? { id: scopedWarehouseId } : {}),
        },
        orderBy: { code: "asc" },
      }),
      prisma.product.findMany({ orderBy: { sku: "asc" } }),
      prisma.boxBatch.findMany({
        where: {
          status: "ACTIVE",
          ...(scopedWarehouseId ? { warehouseId: scopedWarehouseId } : {}),
        },
        include: {
          warehouse: { select: { id: true, code: true } },
          product: { select: { id: true, sku: true, title: true } },
        },
        orderBy: { barcode: "asc" },
      }),
    ]);

    return NextResponse.json({ orders, warehouses, products, activeBoxes });
  } catch (err) {
    return handleApiError(err);
  }
}

const orderActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("CREATE_ORDER"),
    orderNumber: z.string().min(3),
    warehouseId: z.string().min(1),
    customerName: z.string().min(2),
    customerPhone: z.string().optional(),
    customerGstin: z.string().optional(),
    shippingAddress: z.string().min(4),
    placeOfSupplyStateCode: z.string().length(2).default("24"),
    items: z
      .array(
        z.object({
          productId: z.string().min(1),
          qty: z.coerce.number().int().min(1),
        })
      )
      .min(1),
  }),
  z.object({
    action: z.literal("CANCEL_ORDER"),
    salesOrderId: z.string().min(1),
  }),
  z.object({
    action: z.literal("PACK_ORDER"),
    salesOrderId: z.string().min(1),
    courierName: z.string().min(2),
    trackingNumber: z.string().min(3),
    scannedBoxes: z
      .array(
        z.object({
          barcode: z.string().min(1),
          qty: z.coerce.number().int().min(1),
        })
      )
      .min(1),
  }),
  z.object({
    action: z.literal("DISPATCH_AND_INVOICE"),
    salesOrderId: z.string().min(1),
    courierName: z.string().min(2),
    trackingNumber: z.string().min(3),
    scannedBoxes: z
      .array(
        z.object({
          barcode: z.string().min(1),
          qty: z.coerce.number().int().min(1),
        })
      )
      .min(1),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const body = await request.json();
    const parsed = orderActionSchema.parse(body);

    if (parsed.action === "CREATE_ORDER") {
      await requireRole(MANAGER_OR_ADMIN_ROLES);
      requireWarehouseScope(actor, parsed.warehouseId);
      const order = await createAndLockSalesOrder({
        medusaOrderId: `med_ord_${crypto.randomUUID()}`,
        orderNumber: parsed.orderNumber,
        warehouseId: parsed.warehouseId,
        customerName: parsed.customerName,
        customerPhone: parsed.customerPhone,
        customerGstin: parsed.customerGstin,
        shippingAddress: parsed.shippingAddress,
        placeOfSupplyStateCode: parsed.placeOfSupplyStateCode,
        items: parsed.items,
        actorId: actor.userId,
      });
      return NextResponse.json({ order }, { status: 201 });
    }

    if (parsed.action === "CANCEL_ORDER") {
      await requireRole(MANAGER_OR_ADMIN_ROLES);
      const existingOrder = await prisma.salesOrder.findUnique({
        where: { id: parsed.salesOrderId },
        select: { warehouseId: true },
      });
      if (existingOrder) requireWarehouseScope(actor, existingOrder.warehouseId);
      const order = await cancelSalesOrderLock({
        salesOrderId: parsed.salesOrderId,
        actorId: actor.userId,
      });
      return NextResponse.json({ order });
    }

    if (parsed.action === "PACK_ORDER") {
      const existingOrder = await prisma.salesOrder.findUnique({
        where: { id: parsed.salesOrderId },
        select: { warehouseId: true },
      });
      if (existingOrder) requireWarehouseScope(actor, existingOrder.warehouseId);
      const order = await packOrderWithTracking({
        salesOrderId: parsed.salesOrderId,
        courierName: parsed.courierName,
        trackingNumber: parsed.trackingNumber,
        scannedBoxes: parsed.scannedBoxes,
        actorId: actor.userId,
      });
      return NextResponse.json({ order });
    }

    await requireRole(MANAGER_OR_ADMIN_ROLES);
    const existingOrder = await prisma.salesOrder.findUnique({
      where: { id: parsed.salesOrderId },
      select: { warehouseId: true },
    });
    if (existingOrder) requireWarehouseScope(actor, existingOrder.warehouseId);
    const invoice = await finalizeOrderSalesInvoice({
      salesOrderId: parsed.salesOrderId,
      courierName: parsed.courierName,
      trackingNumber: parsed.trackingNumber,
      scannedBoxes: parsed.scannedBoxes,
      actorId: actor.userId,
    });
    return NextResponse.json({ invoice }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
