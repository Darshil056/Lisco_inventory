import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { BoxStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ADMIN_ROLES, requireRole } from "@/lib/auth";
import { computeSyncHash } from "@/lib/crypto";
import { handleApiError, NotFoundError } from "@/lib/errors";
import { bulkIntakeBoxes } from "@/services/inventory.service";
import { createProductInMedusaAndCache } from "@/services/medusa.service";
import { generateBoxStickerGraphics } from "@/services/pdf.service";

export async function GET(request: NextRequest) {
  try {
    await requireRole(ADMIN_ROLES);

    const sp = request.nextUrl.searchParams;
    const boxSearch = sp.get("boxSearch")?.trim().toUpperCase() || "";
    const boxStatus = sp.get("boxStatus")?.trim().toUpperCase() || "ALL";

    const boxWhere = {
      ...(boxStatus !== "ALL" &&
      ["ACTIVE", "IN_TRANSIT", "EMPTY"].includes(boxStatus)
        ? { status: boxStatus as BoxStatus }
        : {}),
      ...(boxSearch
        ? {
            OR: [
              { barcode: { contains: boxSearch } },
              { product: { sku: { contains: boxSearch } } },
              { product: { title: { contains: boxSearch, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };

    const [warehouses, products, recentBoxes] = await Promise.all([
      prisma.warehouse.findMany({
        where: { isActive: true },
        orderBy: { code: "asc" },
      }),
      prisma.product.findMany({ orderBy: { sku: "asc" } }),
      prisma.boxBatch.findMany({
        where: boxWhere,
        orderBy: { createdAt: "desc" },
        take: 40,
        include: {
          warehouse: { select: { code: true, name: true } },
          product: { select: { sku: true, title: true } },
        },
      }),
    ]);

    return NextResponse.json({ warehouses, products, recentBoxes });
  } catch (err) {
    return handleApiError(err);
  }
}

const intakeSchema = z.object({
  action: z.literal("INTAKE").optional(),
  warehouseId: z.string().min(1),
  productId: z.string().min(1),
  boxCount: z.coerce.number().int().min(1).max(200),
  qtyPerBox: z.coerce.number().int().min(1).max(10000),
  lotNo: z.string().optional(),
});

const createProductSchema = z.object({
  action: z.literal("CREATE_PRODUCT"),
  sku: z.string().min(2).max(40),
  title: z.string().min(2).max(160),
  hsn: z.string().min(4).max(12).default("84439959"),
  gstRate: z.coerce.number().min(0).max(28).default(18),
  unitPrice: z.coerce.number().min(0),
  uom: z.string().min(1).max(10).default("NOS"),
});

const updateProductSchema = z.object({
  action: z.literal("UPDATE_PRODUCT"),
  productId: z.string().min(1),
  title: z.string().min(2).max(160),
  hsn: z.string().min(4).max(12),
  gstRate: z.coerce.number().min(0).max(28),
  unitPrice: z.coerce.number().min(0),
  uom: z.string().min(1).max(10),
});

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const body = await request.json();

    if (body.action === "CREATE_PRODUCT") {
      const data = createProductSchema.parse(body);
      const product = await createProductInMedusaAndCache(data);
      return NextResponse.json({ product }, { status: 201 });
    }

    if (body.action === "UPDATE_PRODUCT") {
      const data = updateProductSchema.parse(body);
      const existing = await prisma.product.findUnique({
        where: { id: data.productId },
      });
      if (!existing) throw new NotFoundError("Product SKU not found");

      const syncHash = computeSyncHash({
        sku: existing.sku,
        title: data.title.trim(),
        hsn: data.hsn.trim(),
        gstRate: data.gstRate,
        unitPrice: data.unitPrice,
      });

      const product = await prisma.product.update({
        where: { id: data.productId },
        data: {
          title: data.title.trim(),
          hsn: data.hsn.trim(),
          gstRate: data.gstRate,
          unitPrice: data.unitPrice,
          uom: data.uom.trim().toUpperCase(),
          syncHash,
        },
      });
      return NextResponse.json({ product });
    }

    const data = intakeSchema.parse(body);
    const boxes = await bulkIntakeBoxes({
      warehouseId: data.warehouseId,
      productId: data.productId,
      boxCount: data.boxCount,
      qtyPerBox: data.qtyPerBox,
      lotNo: data.lotNo,
      actorId: actor.userId,
    });

    const [warehouse, product] = await Promise.all([
      prisma.warehouse.findUniqueOrThrow({ where: { id: data.warehouseId } }),
      prisma.product.findUniqueOrThrow({ where: { id: data.productId } }),
    ]);

    const stickers = await Promise.all(
      boxes.map(async (box) => {
        const graphic = await generateBoxStickerGraphics(box.barcode);
        return {
          boxId: box.id,
          barcode: box.barcode,
          sku: product.sku,
          title: product.title,
          warehouseCode: warehouse.code,
          initialQty: box.initialQty,
          lotNo: box.lotNo,
          code128DataUrl: graphic.code128DataUrl,
          qrSvg: graphic.qrSvg,
        };
      })
    );

    return NextResponse.json(
      {
        boxes,
        stickers,
        totalUnits: boxes.length * data.qtyPerBox,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
