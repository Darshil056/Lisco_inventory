import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const scopedWhId = getScopedWarehouseId(user);
    const search = (request.nextUrl.searchParams.get("search") || "").trim();
    const { page, pageSize, skip, take } = parsePagination(request.nextUrl, {
      pageSize: 12,
      maxPageSize: 50,
    });

    const where = {
      ...(scopedWhId
        ? { boxes: { some: { warehouseId: scopedWhId } } }
        : {}),
      ...(search
        ? {
            OR: [
              { sku: { contains: search, mode: "insensitive" as const } },
              { title: { contains: search, mode: "insensitive" as const } },
              { description: { contains: search, mode: "insensitive" as const } },
              ...(scopedWhId
                ? [
                    {
                      boxes: {
                        some: {
                          warehouseId: scopedWhId,
                          barcode: {
                            contains: search,
                            mode: "insensitive" as const,
                          },
                        },
                      },
                    },
                  ]
                : [
                    {
                      boxes: {
                        some: {
                          barcode: {
                            contains: search,
                            mode: "insensitive" as const,
                          },
                        },
                      },
                    },
                  ]),
            ],
          }
        : {}),
    };

    const [total, products] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        orderBy: { sku: "asc" },
        skip,
        take,
      }),
    ]);

    const productIds = products.map((p) => p.id);
    const [boxSums, activeBoxes, pendingDraftItems] = await Promise.all([
      productIds.length
        ? prisma.boxBatch.groupBy({
            by: ["productId"],
            where: {
              productId: { in: productIds },
              ...(scopedWhId ? { warehouseId: scopedWhId } : {}),
            },
            _sum: {
              availableQty: true,
              reservedMechanicQty: true,
              reservedOrderQty: true,
              soldQty: true,
              damagedQty: true,
            },
          })
        : Promise.resolve([]),
      productIds.length
        ? prisma.boxBatch.findMany({
            where: {
              productId: { in: productIds },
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
          })
        : Promise.resolve([]),
      productIds.length
        ? prisma.mechanicDraftItem.groupBy({
            by: ["productId"],
            where: {
              productId: { in: productIds },
              draftOrder: {
                status: "PENDING_ACK",
                ...(scopedWhId ? { warehouseId: scopedWhId } : {}),
              },
            },
            _sum: { qty: true },
          })
        : Promise.resolve([]),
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

    return NextResponse.json({
      catalog,
      pagination: buildPaginationMeta(total, page, pageSize),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
