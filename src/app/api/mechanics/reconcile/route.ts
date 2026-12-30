import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ADMIN_ROLES, requireRole } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { reconcileMechanicCustodyItem } from "@/services/mechanic.service";

export async function GET(request: NextRequest) {
  try {
    await requireRole(ADMIN_ROLES);
    const view = (
      request.nextUrl.searchParams.get("view") || "ALL"
    ).toUpperCase();

    const where =
      view === "OPEN"
        ? { status: "ISSUED" as const }
        : view === "RECONCILED"
        ? { status: "RECONCILED" as const }
        : undefined;

    const [custodyItems, invoices] = await Promise.all([
      prisma.mechanicCustodyItem.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: view === "ALL" ? 100 : 60,
        include: {
          ticket: true,
          mechanic: { select: { id: true, name: true, empCode: true, phone: true } },
          warehouse: { select: { id: true, code: true } },
          product: { select: { id: true, sku: true, title: true, unitPrice: true } },
          boxBatch: { select: { id: true, barcode: true } },
        },
      }),
      prisma.salesInvoice.findMany({
        where: { sourceType: "MECHANIC" },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { id: true, invoiceNo: true, customerName: true, totalAmount: true },
      }),
    ]);

    return NextResponse.json({ custodyItems, invoices });
  } catch (err) {
    return handleApiError(err);
  }
}

const reconcileSchema = z.object({
  custodyItemId: z.string().min(1),
  action: z.enum(["RETURN_UNUSED", "MARK_DAMAGED", "RECONCILE_SOLD"]),
  qty: z.coerce.number().int().min(1),
  scanBarcode: z.string().optional(),
  invoiceNumber: z.string().optional(),
  penaltyAmount: z.coerce.number().min(0).optional(),
  damageNote: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const body = await request.json();
    const parsed = reconcileSchema.parse(body);

    const result = await reconcileMechanicCustodyItem({
      ...parsed,
      actorId: actor.userId,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
