import { NextRequest, NextResponse } from "next/server";
import { ADMIN_ROLES, requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { handleApiError } from "@/lib/errors";
import {
  ExternalInvoiceType,
  listExternalInvoices,
} from "@/services/dashboard-api.service";
import { paginateArray, parsePagination } from "@/lib/pagination";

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
    const { page, pageSize } = parsePagination(request.nextUrl, {
      pageSize: 10,
      maxPageSize: 50,
    });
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
      const pending = whFiltered.filter(
        (inv) => !receivedRefs.has(inv.refNo.trim().toUpperCase())
      );
      const paged = paginateArray(pending, page, pageSize);
      return NextResponse.json({
        ...result,
        invoices: paged.items,
        pagination: paged.pagination,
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
      const mergedAll = [
        ...mechInvoices.filter((m) => !seen.has(m.refNo.trim().toUpperCase())),
        ...apiInvoices,
      ];
      const q = search.trim().toLowerCase();
      const merged = q
        ? mergedAll.filter(
            (inv) =>
              inv.refNo.toLowerCase().includes(q) ||
              inv.partyName.toLowerCase().includes(q) ||
              (inv.items ?? []).some(
                (it) =>
                  it.sku.toLowerCase().includes(q) ||
                  it.title.toLowerCase().includes(q)
              )
          )
        : mergedAll;
      const paged = paginateArray(merged, page, pageSize);

      return NextResponse.json({
        ...result,
        invoices: paged.items,
        pagination: paged.pagination,
      });
    }

    const paged = paginateArray(whFiltered, page, pageSize);
    return NextResponse.json({
      ...result,
      invoices: paged.items,
      pagination: paged.pagination,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
