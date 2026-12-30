import { NextRequest, NextResponse } from "next/server";
import { BoxStatus, InvoiceSourceType } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  MANAGER_OR_ADMIN_ROLES,
  requireRole,
  requireWarehouseScope,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(MANAGER_OR_ADMIN_ROLES);

    const sp = request.nextUrl.searchParams;
    const requestedWhId = sp.get("warehouseId")?.trim() || undefined;
    const scopedWarehouseId = requireWarehouseScope(user, requestedWhId);
    const warehouseId = scopedWarehouseId ?? requestedWhId;
    const search = sp.get("search")?.trim() || "";
    const searchUpper = search.toUpperCase();
    const sourceTypeParam = sp.get("sourceType")?.trim().toUpperCase() || "ALL";
    const dateFromRaw = sp.get("dateFrom")?.trim();
    const dateToRaw = sp.get("dateTo")?.trim();

    const dateFilter =
      dateFromRaw || dateToRaw
        ? {
            ...(dateFromRaw ? { gte: new Date(`${dateFromRaw}T00:00:00.000Z`) } : {}),
            ...(dateToRaw ? { lte: new Date(`${dateToRaw}T23:59:59.999Z`) } : {}),
          }
        : undefined;

    const [
      warehouses,
      products,
      mechanics,
      boxGroups,
      boxes,
      custodyGroups,
      invoices,
      movements,
    ] = await Promise.all([
      prisma.warehouse.findMany({
        where: scopedWarehouseId ? { id: scopedWarehouseId } : undefined,
        orderBy: { code: "asc" },
      }),
      prisma.product.findMany({ orderBy: { sku: "asc" } }),
      prisma.user.findMany({
        where: { role: "MECHANIC" },
        select: { id: true, name: true, empCode: true, phone: true },
        orderBy: { name: "asc" },
      }),
      prisma.boxBatch.groupBy({
        by: ["warehouseId", "productId"],
        where: warehouseId ? { warehouseId } : undefined,
        _count: { _all: true },
        _sum: {
          availableQty: true,
          reservedMechanicQty: true,
          reservedOrderQty: true,
          inTransitQty: true,
          soldQty: true,
          damagedQty: true,
        },
      }),
      prisma.boxBatch.findMany({
        where: {
          ...(warehouseId ? { warehouseId } : {}),
          ...(searchUpper
            ? {
                OR: [
                  { barcode: { contains: searchUpper } },
                  { lotNo: { contains: search, mode: "insensitive" } },
                  { product: { sku: { contains: searchUpper } } },
                  { product: { title: { contains: search, mode: "insensitive" } } },
                ],
              }
            : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 250,
        include: {
          warehouse: { select: { code: true, name: true } },
          product: { select: { sku: true, title: true, unitPrice: true } },
        },
      }),
      prisma.mechanicCustodyItem.groupBy({
        by: ["mechanicId"],
        where: {
          ...(warehouseId ? { warehouseId } : {}),
          ...(dateFilter ? { createdAt: dateFilter } : {}),
        },
        _sum: {
          qtyIssued: true,
          qtyReturned: true,
          qtySold: true,
          qtyDamaged: true,
          penaltyAmount: true,
        },
      }),
      prisma.salesInvoice.findMany({
        where: {
          ...(warehouseId ? { warehouseId } : {}),
          ...(sourceTypeParam === "ORDER" || sourceTypeParam === "MECHANIC"
            ? { sourceType: sourceTypeParam as InvoiceSourceType }
            : {}),
          ...(dateFilter ? { finalizedAt: dateFilter } : {}),
          ...(search
            ? {
                OR: [
                  { invoiceNo: { contains: searchUpper } },
                  { customerName: { contains: search, mode: "insensitive" } },
                  { customerGstin: { contains: searchUpper } },
                ],
              }
            : {}),
        },
        orderBy: { finalizedAt: "desc" },
        take: 200,
        include: {
          warehouse: { select: { code: true } },
          salesOrder: { select: { orderNumber: true, trackingNumber: true } },
          ticket: { select: { ticketNo: true } },
          privateFiles: { select: { id: true, fileName: true } },
        },
      }),
      prisma.stockLedger.findMany({
        where: {
          ...(warehouseId ? { warehouseId } : {}),
          ...(dateFilter ? { createdAt: dateFilter } : {}),
          ...(search
            ? {
                OR: [
                  { boxBatch: { barcode: { contains: searchUpper } } },
                  { product: { sku: { contains: searchUpper } } },
                  { referenceId: { contains: searchUpper } },
                  { note: { contains: search, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 250,
        include: {
          boxBatch: { select: { barcode: true } },
          warehouse: { select: { code: true } },
          product: { select: { sku: true, title: true } },
          actor: { select: { name: true, role: true } },
        },
      }),
    ]);

    const whMap = new Map(warehouses.map((w) => [w.id, w]));
    const prodMap = new Map(products.map((p) => [p.id, p]));
    const mechMap = new Map(mechanics.map((m) => [m.id, m]));

    const stockSummary = boxGroups
      .map((g) => {
        const wh = whMap.get(g.warehouseId);
        const prod = prodMap.get(g.productId);
        if (!wh || !prod) return null;
        if (
          searchUpper &&
          !prod.sku.toUpperCase().includes(searchUpper) &&
          !prod.title.toUpperCase().includes(searchUpper) &&
          !wh.code.toUpperCase().includes(searchUpper)
        ) {
          return null;
        }
        const available = g._sum.availableQty ?? 0;
        const unitPrice = Number(prod.unitPrice);
        return {
          warehouseCode: wh.code,
          warehouseName: wh.name,
          sku: prod.sku,
          title: prod.title,
          productType: prod.productType,
          hsn: prod.hsn,
          gstRate: Number(prod.gstRate),
          unitPrice,
          uom: prod.uom,
          description: prod.description,
          specifications: prod.specifications,
          imageDataUrl: prod.imageDataUrl,
          boxes: g._count._all,
          available,
          reservedMechanic: g._sum.reservedMechanicQty ?? 0,
          reservedOrder: g._sum.reservedOrderQty ?? 0,
          inTransit: g._sum.inTransitQty ?? 0,
          sold: g._sum.soldQty ?? 0,
          damaged: g._sum.damagedQty ?? 0,
          availableValueInr: Number((available * unitPrice).toFixed(2)),
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) =>
        `${a.warehouseCode}:${a.sku}`.localeCompare(`${b.warehouseCode}:${b.sku}`)
      );

    const boxInventory = boxes.map((b) => {
      const prod = prodMap.get(b.productId);
      return {
        id: b.id,
        barcode: b.barcode,
        lotNo: b.lotNo || "",
        warehouseCode: b.warehouse.code,
        sku: b.product.sku,
        title: b.product.title,
        productType: prod?.productType ?? "SPARE_PART",
        hsn: prod?.hsn ?? "",
        gstRate: Number(prod?.gstRate ?? 0),
        unitPrice: Number(prod?.unitPrice ?? 0),
        uom: prod?.uom ?? "NOS",
        description: prod?.description ?? null,
        specifications: prod?.specifications ?? null,
        imageDataUrl: prod?.imageDataUrl ?? null,
        initialQty: b.initialQty,
        availableQty: b.availableQty,
        reservedMechanicQty: b.reservedMechanicQty,
        reservedOrderQty: b.reservedOrderQty,
        inTransitQty: b.inTransitQty,
        lockedQty: b.reservedMechanicQty + b.reservedOrderQty + b.inTransitQty,
        soldQty: b.soldQty,
        damagedQty: b.damagedQty,
        status: b.status as BoxStatus,
      };
    });

    const mechanicCustody = custodyGroups
      .map((g) => {
        const mech = mechMap.get(g.mechanicId);
        if (!mech) return null;
        if (
          search &&
          !mech.name.toLowerCase().includes(search.toLowerCase()) &&
          !(mech.empCode || "").toUpperCase().includes(searchUpper)
        ) {
          return null;
        }
        const issued = g._sum.qtyIssued ?? 0;
        const returned = g._sum.qtyReturned ?? 0;
        const sold = g._sum.qtySold ?? 0;
        const damaged = g._sum.qtyDamaged ?? 0;
        return {
          mechanicId: g.mechanicId,
          name: mech.name,
          empCode: mech.empCode || "",
          issued,
          returned,
          sold,
          damaged,
          openPending: issued - returned - sold - damaged,
          penaltyTotal: Number(g._sum.penaltyAmount ?? 0),
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    const gstRegister = invoices.map((inv) => ({
      id: inv.id,
      invoiceNo: inv.invoiceNo,
      finalizedAt: inv.finalizedAt,
      sourceType: inv.sourceType,
      referenceNo: inv.salesOrder?.orderNumber || inv.ticket?.ticketNo || "",
      trackingNumber: inv.salesOrder?.trackingNumber || "",
      warehouseCode: inv.warehouse.code,
      customerName: inv.customerName,
      customerGstin: inv.customerGstin || "URP",
      subtotal: Number(inv.subtotal),
      cgstAmount: Number(inv.cgstAmount),
      sgstAmount: Number(inv.sgstAmount),
      igstAmount: Number(inv.igstAmount),
      totalAmount: Number(inv.totalAmount),
      fileId: inv.privateFiles[0]?.id ?? inv.id,
    }));

    const movementAudit = movements.map((m) => ({
      id: m.id,
      createdAt: m.createdAt,
      movementType: m.movementType,
      barcode: m.boxBatch.barcode,
      warehouseCode: m.warehouse.code,
      sku: m.product.sku,
      qtyDelta: m.qtyDelta,
      availableAfter: m.availableAfter,
      actorName: m.actor.name,
      referenceType: m.referenceType,
      referenceId: m.referenceId,
      note: m.note || "",
    }));

    return NextResponse.json({
      warehouses,
      stockSummary,
      boxInventory,
      mechanicCustody,
      gstRegister,
      movementAudit,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
