import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ADMIN_ROLES, requireRole } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import {
  initiateWarehouseTransfer,
  receiveWarehouseTransfer,
} from "@/services/transfer.service";
import { generateBoxStickerGraphics } from "@/services/pdf.service";

export async function GET() {
  try {
    await requireRole(ADMIN_ROLES);

    const [warehouses, activeBoxes, transfers] = await Promise.all([
      prisma.warehouse.findMany({
        where: { isActive: true },
        orderBy: { code: "asc" },
      }),
      prisma.boxBatch.findMany({
        where: { status: "ACTIVE", availableQty: { gt: 0 } },
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          product: { select: { id: true, sku: true, title: true } },
        },
        orderBy: { barcode: "asc" },
      }),
      prisma.warehouseTransfer.findMany({
        orderBy: { createdAt: "desc" },
        take: 40,
        include: {
          fromWarehouse: { select: { id: true, code: true, name: true } },
          toWarehouse: { select: { id: true, code: true, name: true } },
          sourceBox: { select: { id: true, barcode: true } },
          transitBox: {
            select: {
              id: true,
              barcode: true,
              product: { select: { sku: true, title: true } },
            },
          },
        },
      }),
    ]);

    return NextResponse.json({ warehouses, activeBoxes, transfers });
  } catch (err) {
    return handleApiError(err);
  }
}

const transferSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("INITIATE"),
    fromWarehouseId: z.string().min(1),
    toWarehouseId: z.string().min(1),
    boxId: z.string().min(1),
    qty: z.coerce.number().int().min(1),
  }),
  z.object({
    action: z.literal("RECEIVE"),
    transferId: z.string().optional(),
    barcode: z.string().optional(),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const body = await request.json();
    const parsed = transferSchema.parse(body);

    if (parsed.action === "INITIATE") {
      const transfer = await initiateWarehouseTransfer({
        fromWarehouseId: parsed.fromWarehouseId,
        toWarehouseId: parsed.toWarehouseId,
        boxId: parsed.boxId,
        qty: parsed.qty,
        actorId: actor.userId,
      });
      const sticker = await generateBoxStickerGraphics(transfer.transitBox.barcode);
      return NextResponse.json(
        {
          transfer,
          transitSticker: {
            ...sticker,
            sku: transfer.transitBox.product.sku,
            title: transfer.transitBox.product.title,
            warehouseCode: transfer.toWarehouse.code,
            initialQty: transfer.qty,
          },
        },
        { status: 201 }
      );
    }

    const received = await receiveWarehouseTransfer({
      transferId: parsed.transferId,
      barcode: parsed.barcode,
      actorId: actor.userId,
    });
    return NextResponse.json({ transfer: received });
  } catch (err) {
    return handleApiError(err);
  }
}
