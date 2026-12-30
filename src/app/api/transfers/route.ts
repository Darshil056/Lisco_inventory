import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
  requireWarehouseScope,
} from "@/lib/auth";
import { ForbiddenError, handleApiError, NotFoundError } from "@/lib/errors";
import {
  initiateWarehouseTransfer,
  receiveWarehouseTransfer,
} from "@/services/transfer.service";
import { generateBoxStickerGraphics } from "@/services/pdf.service";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const scopedWarehouseId = getScopedWarehouseId(user);

    const { searchParams } = request.nextUrl;
    const statusParam = (searchParams.get("status") || "ALL").toUpperCase();
    const search = (searchParams.get("search") || "").trim();
    const page = Math.max(0, Number(searchParams.get("page") || 0));
    const take = Math.min(100, Math.max(1, Number(searchParams.get("take") || 20)));

    const where: Prisma.WarehouseTransferWhereInput = {};
    if (statusParam === "IN_TRANSIT" || statusParam === "RECEIVED") {
      where.status = statusParam;
    }
    const scopeFilter: Prisma.WarehouseTransferWhereInput | undefined =
      scopedWarehouseId
        ? {
            OR: [
              { fromWarehouseId: scopedWarehouseId },
              { toWarehouseId: scopedWarehouseId },
            ],
          }
        : undefined;
    const andFilters: Prisma.WarehouseTransferWhereInput[] = [];
    if (scopeFilter) andFilters.push(scopeFilter);
    if (search) {
      andFilters.push({
        OR: [
          { transferNo: { contains: search, mode: "insensitive" } },
          { sourceBox: { barcode: { contains: search, mode: "insensitive" } } },
          { transitBox: { barcode: { contains: search, mode: "insensitive" } } },
          {
            transitBox: {
              product: { sku: { contains: search, mode: "insensitive" } },
            },
          },
          {
            transitBox: {
              product: { title: { contains: search, mode: "insensitive" } },
            },
          },
        ],
      });
    }
    if (andFilters.length > 0) where.AND = andFilters;

    const [
      warehouses,
      activeBoxes,
      transfers,
      transfersTotal,
      inTransitCount,
      receivedCount,
    ] = await Promise.all([
      prisma.warehouse.findMany({
        where: { isActive: true },
        orderBy: { code: "asc" },
      }),
      prisma.boxBatch.findMany({
        where: {
          status: "ACTIVE",
          availableQty: { gt: 0 },
          ...(scopedWarehouseId ? { warehouseId: scopedWarehouseId } : {}),
        },
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          product: { select: { id: true, sku: true, title: true } },
        },
        orderBy: { barcode: "asc" },
      }),
      prisma.warehouseTransfer.findMany({
        where,
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        skip: page * take,
        take,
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
      prisma.warehouseTransfer.count({ where }),
      prisma.warehouseTransfer.count({
        where: { status: "IN_TRANSIT", ...(scopeFilter ?? {}) },
      }),
      prisma.warehouseTransfer.count({
        where: { status: "RECEIVED", ...(scopeFilter ?? {}) },
      }),
    ]);

    return NextResponse.json({
      warehouses,
      activeBoxes,
      transfers,
      transfersTotal,
      inTransitCount,
      receivedCount,
    });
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
      requireWarehouseScope(actor, parsed.fromWarehouseId);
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

    const scopedWarehouseId = getScopedWarehouseId(actor);
    if (scopedWarehouseId) {
      const candidate = parsed.transferId
        ? await prisma.warehouseTransfer.findUnique({
            where: { id: parsed.transferId },
            select: { toWarehouseId: true },
          })
        : parsed.barcode
        ? await prisma.warehouseTransfer.findFirst({
            where: {
              OR: [
                { transferNo: parsed.barcode.trim().toUpperCase() },
                { transitBox: { barcode: parsed.barcode.trim().toUpperCase() } },
              ],
            },
            orderBy: { createdAt: "desc" },
            select: { toWarehouseId: true },
          })
        : null;
      if (!candidate) {
        throw new NotFoundError("Transfer not found");
      }
      if (candidate.toWarehouseId !== scopedWarehouseId) {
        throw new ForbiddenError(
          "Only the destination warehouse can receive this transfer"
        );
      }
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
