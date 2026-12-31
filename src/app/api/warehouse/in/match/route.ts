import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";

const matchSchema = z.object({
  items: z.array(
    z.object({
      sku: z.string().trim().min(1),
      title: z.string().trim().min(1),
    })
  ),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const scopedWhId = getScopedWarehouseId(user);
    const body = await request.json();
    const parsed = matchSchema.parse(body);

    const allProducts = await prisma.product.findMany({
      select: {
        id: true,
        sku: true,
        title: true,
        productType: true,
        description: true,
        uom: true,
        boxes: {
          where: scopedWhId ? { warehouseId: scopedWhId } : undefined,
          select: { availableQty: true },
        },
      },
    });

    const byExactTitle = new Map(
      allProducts.map((p) => [p.title.trim().toLowerCase(), p])
    );

    const results = parsed.items.map((line) => {
      const match = byExactTitle.get(line.title.trim().toLowerCase()) ?? null;
      if (!match) {
        return {
          invoiceSku: line.sku,
          invoiceTitle: line.title,
          matched: false,
          existingProduct: null,
        };
      }
      const currentStock = match.boxes.reduce(
        (sum, b) => sum + b.availableQty,
        0
      );
      return {
        invoiceSku: line.sku,
        invoiceTitle: line.title,
        matched: true,
        existingProduct: {
          id: match.id,
          sku: match.sku,
          title: match.title,
          productType: match.productType,
          description: match.description,
          uom: match.uom,
          currentStock,
        },
      };
    });

    return NextResponse.json({ results });
  } catch (err) {
    return handleApiError(err);
  }
}
