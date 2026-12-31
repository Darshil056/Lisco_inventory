import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { listExternalInvoices } from "@/services/dashboard-api.service";

export interface AppNotification {
  id: string;
  severity: "urgent" | "action" | "info";
  title: string;
  message: string;
  href: string;
}

export async function GET() {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const scopedWhId = getScopedWarehouseId(user);
    const whFilter = scopedWhId ? { warehouseId: scopedWhId } : {};

    const [drafts, salesList, dispatched] = await Promise.all([
      prisma.mechanicDraftOrder.findMany({
        where: {
          ...whFilter,
          status: { in: ["DISPUTED", "RESERVED", "PENDING_ACK"] },
        },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: {
          mechanic: { select: { name: true } },
          items: { select: { qty: true } },
        },
      }),
      listExternalInvoices("SALES").catch(() => ({
        invoices: [],
        source: "MOCK" as const,
      })),
      prisma.stockLedger.findMany({
        where: { referenceType: "DASHBOARD_OUT" },
        select: { referenceId: true },
        distinct: ["referenceId"],
      }),
    ]);

    const notifications: AppNotification[] = [];

    for (const d of drafts) {
      const totalQty = d.items.reduce((sum, i) => sum + i.qty, 0);
      if (d.status === "DISPUTED") {
        notifications.push({
          id: `disp-${d.id}`,
          severity: "urgent",
          title: `Rejected • ${d.draftNo}`,
          message: d.ackNote
            ? `${d.mechanic.name}: "${d.ackNote}"`
            : `${d.mechanic.name} rejected this handoff.`,
          href: "/warehouse/mechanics",
        });
      } else if (d.status === "RESERVED") {
        notifications.push({
          id: `res-${d.id}`,
          severity: "action",
          title: `Ready to Invoice • ${d.draftNo}`,
          message: `${d.mechanic.name} accepted ${totalQty} unit(s). Edit draft or request final invoice.`,
          href: "/warehouse/mechanics",
        });
      } else if (d.status === "PENDING_ACK") {
        notifications.push({
          id: `ack-${d.id}`,
          severity: "info",
          title: `Waiting Ack • ${d.draftNo}`,
          message: `Waiting for ${d.mechanic.name} to confirm ${totalQty} unit(s) on their phone.`,
          href: "/warehouse/mechanics",
        });
      }
    }

    const solvedRefs = new Set(
      dispatched
        .map((d) => d.referenceId.trim().toUpperCase())
        .filter(Boolean)
    );
    const pendingSales = salesList.invoices.filter(
      (inv) => !solvedRefs.has(inv.refNo.trim().toUpperCase())
    );
    for (const inv of pendingSales) {
      notifications.push({
        id: `out-${inv.refNo}`,
        severity: "action",
        title: `Dispatch Pending • ${inv.refNo}`,
        message: `Product OUT remaining for ${inv.partyName}.`,
        href: "/warehouse/out",
      });
    }

    return NextResponse.json({
      count: notifications.length,
      notifications,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
