import { NextRequest, NextResponse } from "next/server";
import { ADMIN_ROLES, requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { handleApiError } from "@/lib/errors";
import {
  ExternalInvoiceType,
  listExternalInvoices,
} from "@/services/dashboard-api.service";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const scopedWhCode =
      user.role === "INVENTORY_OPERATOR" && user.defaultWarehouseCode
        ? user.defaultWarehouseCode.trim().toUpperCase()
        : null;

    const rawType = (request.nextUrl.searchParams.get("type") || "PURCHASE").toUpperCase();
    const type: ExternalInvoiceType = rawType === "SALES" ? "SALES" : "PURCHASE";
    const search = request.nextUrl.searchParams.get("search") || "";
    const result = await listExternalInvoices(type, search);

    const whFiltered = scopedWhCode
      ? result.invoices.filter(
          (inv) =>
            !inv.warehouseCode ||
            inv.warehouseCode.trim().toUpperCase() === scopedWhCode
        )
      : result.invoices;

    if (type === "PURCHASE") {
      const receivedBoxes = await prisma.boxBatch.findMany({
        where: { lotNo: { not: null } },
        select: { lotNo: true },
        distinct: ["lotNo"],
      });
      const receivedRefs = new Set(
        receivedBoxes
          .map((b) => b.lotNo?.trim().toUpperCase())
          .filter((v): v is string => Boolean(v))
      );
      return NextResponse.json({
        ...result,
        invoices: whFiltered.filter(
          (inv) => !receivedRefs.has(inv.refNo.trim().toUpperCase())
        ),
      });
    }

    if (type === "SALES") {
      const [dispatched, invoicedMechDrafts] = await Promise.all([
        prisma.stockLedger.findMany({
          where: {
            referenceType: "DASHBOARD_OUT",
          },
          select: { referenceId: true },
          distinct: ["referenceId"],
        }),
        prisma.mechanicDraftOrder.findMany({
          where: {
            status: "INVOICED",
            externalInvoiceNo: { not: null },
            ...(scopedWhCode
              ? { warehouse: { code: scopedWhCode } }
              : {}),
          },
          include: {
            mechanic: { select: { name: true, empCode: true } },
            warehouse: { select: { code: true } },
            items: {
              include: {
                product: { select: { sku: true, title: true } },
              },
            },
          },
          orderBy: { invoicedAt: "desc" },
        }),
      ]);

      const solvedRefs = new Set(
        dispatched
          .map((d) => d.referenceId?.trim().toUpperCase())
          .filter((v): v is string => Boolean(v))
      );

      const mechInvoices = invoicedMechDrafts
        .filter(
          (d) =>
            d.externalInvoiceNo &&
            !solvedRefs.has(d.externalInvoiceNo.trim().toUpperCase())
        )
        .map((d) => ({
          refNo: d.externalInvoiceNo!,
          type: "SALES" as const,
          partyName: `${d.mechanic.name} (${d.mechanic.empCode || "MECH"} • ${d.draftNo})`,
          date: (d.invoicedAt ?? d.createdAt).toISOString().slice(0, 10),
          warehouseCode: d.warehouse.code,
          items: d.items.map((i) => ({
            sku: i.product.sku,
            title: i.product.title,
            qty: i.qty,
            unitPrice: Number(i.unitPrice),
          })),
        }));

      const apiInvoices = whFiltered.filter(
        (inv) => !solvedRefs.has(inv.refNo.trim().toUpperCase())
      );

      const seen = new Set(apiInvoices.map((i) => i.refNo.trim().toUpperCase()));
      const merged = [
        ...mechInvoices.filter((m) => !seen.has(m.refNo.trim().toUpperCase())),
        ...apiInvoices,
      ];

      return NextResponse.json({
        ...result,
        invoices: merged,
      });
    }

    return NextResponse.json({ ...result, invoices: whFiltered });
  } catch (err) {
    return handleApiError(err);
  }
}
