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
    const tab = (request.nextUrl.searchParams.get("tab") || "active").toLowerCase();
    const search = (request.nextUrl.searchParams.get("search") || "").trim();
    const { page, pageSize, skip, take } = parsePagination(request.nextUrl, {
      pageSize: 10,
      maxPageSize: 50,
    });

    const activeStatuses = ["PENDING_ACK", "RESERVED", "DISPUTED"] as const;
    const historyStatuses = ["INVOICED", "CANCELLED"] as const;

    const where = {
      ...(scopedWhId ? { warehouseId: scopedWhId } : {}),
      ...(tab === "history"
        ? { status: { in: [...historyStatuses] } }
        : { status: { in: [...activeStatuses] } }),
      ...(search
        ? {
            OR: [
              { draftNo: { contains: search, mode: "insensitive" as const } },
              {
                mechanic: {
                  name: { contains: search, mode: "insensitive" as const },
                },
              },
              {
                mechanic: {
                  empCode: { contains: search, mode: "insensitive" as const },
                },
              },
            ],
          }
        : {}),
    };

    const [total, drafts] = await Promise.all([
      prisma.mechanicDraftOrder.count({ where }),
      prisma.mechanicDraftOrder.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take,
        include: {
          mechanic: {
            select: { id: true, name: true, empCode: true, phone: true, email: true },
          },
          warehouse: { select: { id: true, code: true, name: true } },
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  sku: true,
                  title: true,
                  unitPrice: true,
                  imageDataUrl: true,
                },
              },
              boxBatch: { select: { id: true, barcode: true, availableQty: true } },
            },
          },
        },
      }),
    ]);

    const slimDrafts = drafts.map((d) => ({
      ...d,
      items: d.items.map((item) => ({
        ...item,
        product: {
          ...item.product,
          imageDataUrl: item.product.imageDataUrl
            ? `/api/products/${encodeURIComponent(item.product.sku)}/image`
            : null,
        },
      })),
    }));

    return NextResponse.json({
      drafts: slimDrafts,
      pagination: buildPaginationMeta(total, page, pageSize),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
