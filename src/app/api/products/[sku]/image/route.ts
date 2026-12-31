import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ sku: string }> }
) {
  try {
    await requireAuth();
    const { sku } = await context.params;
    const normalizedSku = decodeURIComponent(sku).trim().toUpperCase();

    const product = await prisma.product.findUnique({
      where: { sku: normalizedSku },
      select: { imageDataUrl: true, updatedAt: true },
    });

    if (!product?.imageDataUrl) {
      return new NextResponse(null, { status: 404 });
    }

    const raw = product.imageDataUrl;
    if (raw.startsWith("data:")) {
      const match = /^data:([^;]+);base64,(.+)$/.exec(raw);
      if (!match) {
        return new NextResponse(null, { status: 404 });
      }
      const contentType = match[1];
      const buffer = Buffer.from(match[2], "base64");
      return new NextResponse(buffer, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "private, max-age=86400, stale-while-revalidate=604800",
          ETag: `"${product.updatedAt.getTime()}"`,
        },
      });
    }

    return NextResponse.redirect(raw);
  } catch (err) {
    return handleApiError(err);
  }
}
