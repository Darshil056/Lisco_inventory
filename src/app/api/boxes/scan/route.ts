import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ADMIN_ROLES,
  MANAGER_OR_ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
  requireWarehouseScope,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import {
  adjustBoxStock,
  markBoxDamaged,
  scanBoxByBarcode,
} from "@/services/inventory.service";
import { directIssueBoxToMechanic } from "@/services/mechanic.service";
import { generateBoxStickerGraphics } from "@/services/pdf.service";
import { prisma } from "@/lib/db";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const scopedWarehouseId = getScopedWarehouseId(user);
    const barcode = request.nextUrl.searchParams.get("barcode") || "";
    const dossier = await scanBoxByBarcode(barcode);
    requireWarehouseScope(user, dossier.warehouseId);
    const sticker = await generateBoxStickerGraphics(dossier.barcode);

    const [warehouses, openTickets, activeOrders] = await Promise.all([
      prisma.warehouse.findMany({ where: { isActive: true }, orderBy: { code: "asc" } }),
      prisma.serviceTicket.findMany({
        where: {
          status: { in: ["OPEN", "IN_PROGRESS", "PENDING_RECONCILIATION"] },
          ...(scopedWarehouseId ? { warehouseId: scopedWarehouseId } : {}),
        },
        include: {
          mechanic: { select: { id: true, name: true, empCode: true } },
          warehouse: { select: { id: true, code: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.salesOrder.findMany({
        where: {
          status: { in: ["RESERVED", "PACKED"] },
          ...(scopedWarehouseId ? { warehouseId: scopedWarehouseId } : {}),
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    return NextResponse.json({
      box: dossier,
      sticker: {
        ...sticker,
        sku: dossier.product.sku,
        title: dossier.product.title,
        warehouseCode: dossier.warehouse.code,
        initialQty: dossier.initialQty,
        lotNo: dossier.lotNo,
      },
      warehouses,
      openTickets,
      activeOrders,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const scanActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("SCAN"),
    barcode: z.string().min(1),
  }),
  z.object({
    action: z.literal("MARK_DAMAGED"),
    boxId: z.string().min(1),
    qty: z.coerce.number().int().min(1),
    reason: z.string().min(2).max(200),
    idempotencyKey: z.string().optional(),
  }),
  z.object({
    action: z.literal("DIRECT_ISSUE_MECHANIC"),
    boxId: z.string().min(1),
    ticketId: z.string().min(1),
    qty: z.coerce.number().int().min(1),
  }),
  z.object({
    action: z.literal("ADJUST_STOCK"),
    boxId: z.string().min(1),
    mode: z.enum(["ADD", "REMOVE", "SET_EXACT"]),
    qty: z.coerce.number().int().min(1).optional(),
    targetAvailableQty: z.coerce.number().int().min(0).optional(),
    lotNo: z.string().optional(),
    reason: z.string().trim().min(3).max(200),
    idempotencyKey: z.string().optional(),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const body = await request.json();
    const parsed = scanActionSchema.parse(body);

    if (parsed.action === "SCAN") {
      const dossier = await scanBoxByBarcode(parsed.barcode);
      requireWarehouseScope(actor, dossier.warehouseId);
      const sticker = await generateBoxStickerGraphics(dossier.barcode);
      return NextResponse.json({
        box: dossier,
        sticker: {
          ...sticker,
          sku: dossier.product.sku,
          title: dossier.product.title,
          warehouseCode: dossier.warehouse.code,
          initialQty: dossier.initialQty,
          lotNo: dossier.lotNo,
        },
      });
    }

    if (parsed.action === "MARK_DAMAGED") {
      await requireRole(MANAGER_OR_ADMIN_ROLES);
      const existingBox = await prisma.boxBatch.findUnique({
        where: { id: parsed.boxId },
        select: { warehouseId: true },
      });
      if (existingBox) requireWarehouseScope(actor, existingBox.warehouseId);
      const box = await markBoxDamaged({
        boxId: parsed.boxId,
        qty: parsed.qty,
        reason: parsed.reason,
        actorId: actor.userId,
        idempotencyKey: parsed.idempotencyKey,
      });
      return NextResponse.json({ box });
    }

    if (parsed.action === "ADJUST_STOCK") {
      await requireRole(MANAGER_OR_ADMIN_ROLES);
      const existingBox = await prisma.boxBatch.findUnique({
        where: { id: parsed.boxId },
        select: { warehouseId: true },
      });
      if (existingBox) requireWarehouseScope(actor, existingBox.warehouseId);
      const box = await adjustBoxStock({
        boxId: parsed.boxId,
        mode: parsed.mode,
        qty: parsed.qty,
        targetAvailableQty: parsed.targetAvailableQty,
        lotNo: parsed.lotNo,
        reason: parsed.reason,
        actorId: actor.userId,
        idempotencyKey: parsed.idempotencyKey,
      });
      return NextResponse.json({ box });
    }

    const existingBox = await prisma.boxBatch.findUnique({
      where: { id: parsed.boxId },
      select: { warehouseId: true },
    });
    if (existingBox) requireWarehouseScope(actor, existingBox.warehouseId);

    const result = await directIssueBoxToMechanic({
      boxId: parsed.boxId,
      ticketId: parsed.ticketId,
      qty: parsed.qty,
      actorId: actor.userId,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
