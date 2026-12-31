import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import type { AppNotification } from "@/app/api/warehouse/notifications/route";

export async function GET() {
  try {
    const mechanic = await requireRole(["MECHANIC"]);

    const pendingDrafts = await prisma.mechanicDraftOrder.findMany({
      where: {
        mechanicId: mechanic.userId,
        status: "PENDING_ACK",
      },
      orderBy: { createdAt: "desc" },
      include: {
        warehouse: { select: { code: true } },
        items: { select: { qty: true } },
      },
    });

    const notifications: AppNotification[] = pendingDrafts.map((d) => {
      const totalQty = d.items.reduce((sum, i) => sum + i.qty, 0);
      return {
        id: `mech-ack-${d.id}`,
        severity: "urgent",
        title: `Confirm Receipt • ${d.draftNo}`,
        message: `${totalQty} unit(s) handed over from ${d.warehouse.code}. Tap to accept or report issue.`,
        href: "/mechanic/acknowledge",
      };
    });

    return NextResponse.json({
      count: notifications.length,
      notifications,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
