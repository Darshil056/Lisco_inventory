import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  requireRole,
  requireWarehouseScope,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const isOperator = user.role === "INVENTORY_OPERATOR";

    const searchParams = request.nextUrl.searchParams;
    const requestedWhId = searchParams.get("warehouseId")?.trim() || undefined;
    const scopedWarehouseId = requireWarehouseScope(user, requestedWhId);
    const warehouseId = scopedWarehouseId ?? requestedWhId;
    const search = searchParams.get("search")?.trim().toUpperCase() || undefined;
    const ledgerTake = Math.min(
      100,
      Math.max(10, Number(searchParams.get("ledgerTake") || 30))
    );
    const ledgerSkip = Math.max(0, Number(searchParams.get("ledgerSkip") || 0));

    const [
      warehouses,
      products,
      mechanics,
      boxGroups,
      custodyGroups,
      recentLedger,
      ledgerTotal,
      syncLogs,
      openRequestsCount,
      openBillingCount,
    ] = await Promise.all([
      prisma.warehouse.findMany({
        where: {
          isActive: true,
          ...(scopedWarehouseId ? { id: scopedWarehouseId } : {}),
        },
        orderBy: { code: "asc" },
      }),
      prisma.product.findMany({
        select: { id: true, sku: true, title: true },
      }),
      prisma.user.findMany({
        where: { role: "MECHANIC" },
        select: { id: true, name: true, empCode: true, phone: true },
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
      prisma.mechanicCustodyItem.groupBy({
        by: ["mechanicId"],
        where: warehouseId ? { warehouseId } : undefined,
        _sum: {
          qtyIssued: true,
          qtyReturned: true,
          qtySold: true,
          qtyDamaged: true,
          penaltyAmount: true,
        },
      }),
      prisma.stockLedger.findMany({
        where: {
          ...(warehouseId ? { warehouseId } : {}),
          ...(search
            ? {
                OR: [
                  { boxBatch: { barcode: { contains: search } } },
                  { product: { sku: { contains: search } } },
                  { referenceId: { contains: search } },
                ],
              }
            : {}),
        },
        orderBy: { createdAt: "desc" },
        take: ledgerTake,
        skip: ledgerSkip,
        include: {
          boxBatch: { select: { barcode: true } },
          warehouse: { select: { code: true } },
          product: { select: { sku: true, title: true } },
          actor: { select: { name: true, role: true } },
        },
      }),
      prisma.stockLedger.count({
        where: {
          ...(warehouseId ? { warehouseId } : {}),
          ...(search
            ? {
                OR: [
                  { boxBatch: { barcode: { contains: search } } },
                  { product: { sku: { contains: search } } },
                  { referenceId: { contains: search } },
                ],
              }
            : {}),
        },
      }),
      prisma.medusaSyncLog.findMany({
        where: warehouseId ? { warehouseId } : undefined,
        orderBy: { createdAt: "desc" },
        take: 25,
        include: { warehouse: { select: { code: true } } },
      }),
      prisma.mechanicPartRequest.count({
        where: {
          status: "PENDING",
          ...(warehouseId ? { warehouseId } : {}),
        },
      }),
      isOperator
        ? Promise.resolve(0)
        : prisma.billingConfirmationRequest.count({
            where: {
              status: "PENDING",
              ...(warehouseId ? { ticket: { warehouseId } } : {}),
            },
          }),
    ]);

    const whMap = new Map(warehouses.map((w) => [w.id, w]));
    const prodMap = new Map(products.map((p) => [p.id, p]));
    const mechMap = new Map(mechanics.map((m) => [m.id, m]));

    const totals = {
      available: 0,
      reservedMechanic: 0,
      reservedOrder: 0,
      inTransit: 0,
      sold: 0,
      damaged: 0,
    };

    const stockMatrix = boxGroups
      .map((g) => {
        const wh = whMap.get(g.warehouseId);
        const prod = prodMap.get(g.productId);
        if (!wh || !prod) return null;
        if (
          search &&
          !prod.sku.toUpperCase().includes(search) &&
          !prod.title.toUpperCase().includes(search) &&
          !wh.code.toUpperCase().includes(search)
        ) {
          return null;
        }
        const available = g._sum.availableQty ?? 0;
        const reservedMechanic = g._sum.reservedMechanicQty ?? 0;
        const reservedOrder = g._sum.reservedOrderQty ?? 0;
        const inTransit = g._sum.inTransitQty ?? 0;
        const sold = g._sum.soldQty ?? 0;
        const damaged = g._sum.damagedQty ?? 0;

        totals.available += available;
        totals.reservedMechanic += reservedMechanic;
        totals.reservedOrder += reservedOrder;
        totals.inTransit += inTransit;
        totals.sold += sold;
        totals.damaged += damaged;

        return {
          warehouseCode: wh.code,
          warehouseName: wh.name,
          sku: prod.sku,
          title: prod.title,
          boxes: g._count._all,
          available,
          reservedMechanic,
          reservedOrder,
          inTransit,
          sold,
          damaged,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null)
      .sort((a, b) =>
        `${a.warehouseCode}:${a.sku}`.localeCompare(`${b.warehouseCode}:${b.sku}`)
      );

    const mechanicDues = custodyGroups
      .map((g) => {
        const mech = mechMap.get(g.mechanicId);
        if (!mech) return null;
        const issued = g._sum.qtyIssued ?? 0;
        const returned = g._sum.qtyReturned ?? 0;
        const sold = g._sum.qtySold ?? 0;
        const damaged = g._sum.qtyDamaged ?? 0;
        return {
          mechanicId: g.mechanicId,
          name: mech.name,
          empCode: mech.empCode,
          phone: mech.phone,
          openUnits: issued - returned - sold - damaged,
          soldUnits: sold,
          damagedUnits: damaged,
          penaltyTotal: Number(g._sum.penaltyAmount ?? 0),
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);

    return NextResponse.json({
      warehouses,
      totals,
      openRequestsCount,
      openBillingCount: isOperator ? 0 : openBillingCount,
      stockMatrix,
      mechanicDues: isOperator ? [] : mechanicDues,
      recentLedger,
      ledgerTotal,
      syncLogs: isOperator ? [] : syncLogs,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
