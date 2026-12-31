import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";

export async function GET() {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const scopedWhId = getScopedWarehouseId(user);

    const [products, boxSums, activeBoxes, pendingDraftItems] = await Promise.all([
      prisma.product.findMany({
        where: scopedWhId
          ? { boxes: { some: { warehouseId: scopedWhId } } }
          : undefined,
        orderBy: { sku: "asc" },
      }),
      prisma.boxBatch.groupBy({
        by: ["productId"],
        where: scopedWhId ? { warehouseId: scopedWhId } : undefined,
        _sum: {
          availableQty: true,
          reservedMechanicQty: true,
          reservedOrderQty: true,
          soldQty: true,
          damagedQty: true,
        },
      }),
      prisma.boxBatch.findMany({
        where: {
          status: "ACTIVE",
          ...(scopedWhId ? { warehouseId: scopedWhId } : {}),
        },
        orderBy: { barcode: "desc" },
        select: {
          id: true,
          productId: true,
          barcode: true,
          availableQty: true,
          reservedMechanicQty: true,
          soldQty: true,
          warehouse: { select: { code: true } },
        },
      }),
      prisma.mechanicDraftItem.groupBy({
        by: ["productId"],
        where: {
          draftOrder: {
            status: "PENDING_ACK",
            ...(scopedWhId ? { warehouseId: scopedWhId } : {}),
          },
        },
        _sum: { qty: true },
      }),
    ]);

    const pendingAckByProduct = new Map<string, number>(
      pendingDraftItems.map((g) => [g.productId, g._sum.qty ?? 0])
    );

    const stockByProduct = new Map(
      boxSums.map((g) => [
        g.productId,
        {
          available: g._sum.availableQty ?? 0,
          pendingAck: pendingAckByProduct.get(g.productId) ?? 0,
          reservedMechanic: g._sum.reservedMechanicQty ?? 0,
          reservedOrder: g._sum.reservedOrderQty ?? 0,
          sold: g._sum.soldQty ?? 0,
          damaged: g._sum.damagedQty ?? 0,
        },
      ])
    );

    const boxesByProduct = new Map<
      string,
      Array<{
        id: string;
        barcode: string;
        warehouseCode: string;
        availableQty: number;
        reservedMechanicQty: number;
        soldQty: number;
      }>
    >();
    for (const b of activeBoxes) {
      const list = boxesByProduct.get(b.productId) ?? [];
      list.push({
        id: b.id,
        barcode: b.barcode,
        warehouseCode: b.warehouse.code,
        availableQty: b.availableQty,
        reservedMechanicQty: b.reservedMechanicQty,
        soldQty: b.soldQty,
      });
      boxesByProduct.set(b.productId, list);
    }

    const catalog = products.map((p) => ({
      id: p.id,
      sku: p.sku,
      title: p.title,
      productType: p.productType,
      hsn: p.hsn,
      gstRate: Number(p.gstRate),
      unitPrice: Number(p.unitPrice),
      uom: p.uom,
      description: p.description,
      specifications: p.specifications,
      imageDataUrl: p.imageDataUrl
        ? `/api/products/${encodeURIComponent(p.sku)}/image`
        : null,
      stock: stockByProduct.get(p.id) ?? {
        available: 0,
        pendingAck: pendingAckByProduct.get(p.id) ?? 0,
        reservedMechanic: 0,
        reservedOrder: 0,
        sold: 0,
        damaged: 0,
      },
      boxes: boxesByProduct.get(p.id) ?? [],
    }));

    return NextResponse.json({ catalog });
  } catch (err) {
    return handleApiError(err);
  }
}
