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

    const drafts = await prisma.mechanicDraftOrder.findMany({
      where: scopedWhId ? { warehouseId: scopedWhId } : undefined,
      orderBy: { createdAt: "desc" },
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
    });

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

    return NextResponse.json({ drafts: slimDrafts });
  } catch (err) {
    return handleApiError(err);
  }
}
