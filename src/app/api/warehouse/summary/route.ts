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
    const whFilter = scopedWhId ? { warehouseId: scopedWhId } : {};

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [
      boxAgg,
      activeBoxCount,
      reservedDraftCount,
      pendingAckCount,
      movesToday,
    ] = await Promise.all([
      prisma.boxBatch.aggregate({
        where: whFilter,
        _sum: {
          availableQty: true,
          reservedMechanicQty: true,
          soldQty: true,
        },
      }),
      prisma.boxBatch.count({
        where: { ...whFilter, status: "ACTIVE", availableQty: { gt: 0 } },
      }),
      prisma.mechanicDraftOrder.count({
        where: { ...whFilter, status: "RESERVED" },
      }),
      prisma.mechanicDraftOrder.count({
        where: { ...whFilter, status: "PENDING_ACK" },
      }),
      prisma.stockLedger.count({
        where: { ...whFilter, createdAt: { gte: startOfToday } },
      }),
    ]);

    return NextResponse.json({
      availableUnits: boxAgg._sum.availableQty ?? 0,
      activeBoxes: activeBoxCount,
      withMechanicsUnits: boxAgg._sum.reservedMechanicQty ?? 0,
      pendingAckDrafts: pendingAckCount,
      activeMechDrafts: reservedDraftCount,
      soldUnits: boxAgg._sum.soldQty ?? 0,
      movesToday,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
