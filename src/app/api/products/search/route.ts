import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const scopedWhId = getScopedWarehouseId(user);
    const q = (request.nextUrl.searchParams.get("q") || "").trim();
    const skusParam = (request.nextUrl.searchParams.get("skus") || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const limit = Math.min(
      50,
      Math.max(1, Number(request.nextUrl.searchParams.get("limit") || 25))
    );

    const where = {
      ...(scopedWhId && skusParam.length === 0
        ? { boxes: { some: { warehouseId: scopedWhId } } }
        : {}),
      ...(skusParam.length > 0
        ? {
            OR: skusParam.map((sku) => ({
              sku: { equals: sku, mode: "insensitive" as const },
            })),
          }
        : q
        ? {
            OR: [
              { sku: { contains: q, mode: "insensitive" as const } },
              { title: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const products = await prisma.product.findMany({
      where,
      orderBy: { sku: "asc" },
      ...(skusParam.length > 0 ? {} : { take: limit }),
      select: {
        id: true,
        sku: true,
        title: true,
        productType: true,
        description: true,
        specifications: true,
        uom: true,
        unitPrice: true,
        gstRate: true,
        hsn: true,
        imageDataUrl: true,
      },
    });

    return NextResponse.json({
      products: products.map((p) => ({
        id: p.id,
        sku: p.sku,
        title: p.title,
        productType: p.productType,
        description: p.description,
        specifications: p.specifications,
        uom: p.uom,
        unitPrice: Number(p.unitPrice),
        gstRate: Number(p.gstRate),
        hsn: p.hsn,
        imageDataUrl: p.imageDataUrl
          ? `/api/products/${encodeURIComponent(p.sku)}/image`
          : null,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
