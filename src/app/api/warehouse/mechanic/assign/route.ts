import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
  requireWarehouseScope,
} from "@/lib/auth";
import { ConflictError, handleApiError, NotFoundError } from "@/lib/errors";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const scopedWhId = getScopedWarehouseId(user);
    const mechanicsOnly =
      request.nextUrl.searchParams.get("mechanicsOnly") === "1";

    const mechanics = await prisma.user.findMany({
      where: {
        role: "MECHANIC",
        isActive: true,
        ...(scopedWhId ? { defaultWarehouseId: scopedWhId } : {}),
      },
      select: { id: true, name: true, empCode: true, phone: true, email: true },
      orderBy: { name: "asc" },
    });

    if (mechanicsOnly) {
      return NextResponse.json({ mechanics, boxes: [] });
    }

    const boxes = await prisma.boxBatch.findMany({
      where: {
        status: "ACTIVE",
        availableQty: { gt: 0 },
        ...(scopedWhId ? { warehouseId: scopedWhId } : {}),
      },
      include: {
        warehouse: { select: { id: true, code: true } },
        product: {
          select: {
            id: true,
            sku: true,
            title: true,
            imageDataUrl: true,
          },
        },
      },
      orderBy: { barcode: "asc" },
      take: 200,
    });

    const slimBoxes = boxes.map((b) => ({
      ...b,
      product: {
        id: b.product.id,
        sku: b.product.sku,
        title: b.product.title,
        imageDataUrl: b.product.imageDataUrl
          ? `/api/products/${encodeURIComponent(b.product.sku)}/image`
          : null,
      },
    }));

    return NextResponse.json({ mechanics, boxes: slimBoxes });
  } catch (err) {
    return handleApiError(err);
  }
}

const assignSchema = z.object({
  mechanicId: z.string().min(1),
  notes: z.string().max(500).optional(),
  items: z
    .array(
      z.object({
        boxId: z.string().min(1),
        qty: z.coerce.number().int().min(1),
      })
    )
    .min(1),
});

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const body = await request.json();
    const parsed = assignSchema.parse(body);

    const mechanic = await prisma.user.findUnique({
      where: { id: parsed.mechanicId },
    });
    if (!mechanic || mechanic.role !== "MECHANIC") {
      throw new NotFoundError("Selected mechanic not found");
    }
    requireWarehouseScope(actor, mechanic.defaultWarehouseId);

    const firstBox = await prisma.boxBatch.findUnique({
      where: { id: parsed.items[0].boxId },
      include: { product: true },
    });
    if (!firstBox) throw new NotFoundError("Box not found");
    requireWarehouseScope(actor, firstBox.warehouseId);

    const draft = await prisma.$transaction(async (tx) => {
      const year = new Date().getFullYear();
      const prefix = `DRF-${year}-`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`draft_seq_${year}`}))`;
      const existing = await tx.mechanicDraftOrder.findMany({
        where: { draftNo: { startsWith: prefix } },
        select: { draftNo: true },
      });
      let maxSeq = 0;
      for (const d of existing) {
        const n = Number(d.draftNo.slice(prefix.length));
        if (Number.isInteger(n) && n > maxSeq) maxSeq = n;
      }
      const draftNo = `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;

      const lineCreates = [];
      for (const item of parsed.items) {
        const box = await tx.boxBatch.findUnique({
          where: { id: item.boxId },
          include: { product: true },
        });
        if (!box) throw new NotFoundError("Scanned box not found");
        requireWarehouseScope(actor, box.warehouseId);
        if (box.availableQty < item.qty) {
          throw new ConflictError(
            `Not enough available stock in box ${box.barcode} (available: ${box.availableQty})`
          );
        }
        lineCreates.push({
          productId: box.productId,
          boxBatchId: box.id,
          qty: item.qty,
          unitPrice: box.product.unitPrice,
        });
      }

      return tx.mechanicDraftOrder.create({
        data: {
          draftNo,
          mechanicId: mechanic.id,
          warehouseId: firstBox.warehouseId,
          status: "PENDING_ACK",
          notes: parsed.notes?.trim() || null,
          createdById: actor.userId,
          items: { create: lineCreates },
        },
        include: {
          mechanic: { select: { id: true, name: true, empCode: true } },
          warehouse: { select: { id: true, code: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, title: true } },
              boxBatch: { select: { id: true, barcode: true } },
            },
          },
        },
      });
    });

    return NextResponse.json({ draft }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
