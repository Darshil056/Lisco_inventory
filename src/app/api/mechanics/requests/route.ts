import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  ADMIN_ROLES,
  MANAGER_OR_ADMIN_ROLES,
  getScopedWarehouseId,
  requireRole,
  requireWarehouseScope,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { decideAndIssuePartRequest } from "@/services/mechanic.service";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(ADMIN_ROLES);
    const scopedWarehouseId = getScopedWarehouseId(user);
    const view = (
      request.nextUrl.searchParams.get("view") || "ALL"
    ).toUpperCase();

    const requestWhere = {
      ...(scopedWarehouseId ? { warehouseId: scopedWarehouseId } : {}),
      ...(view === "OPEN"
        ? { status: "PENDING" as const }
        : view === "RECONCILED"
        ? {
            status: {
              in: ["ISSUED", "RECONCILED", "REJECTED"] as (
                | "ISSUED"
                | "RECONCILED"
                | "REJECTED"
              )[],
            },
          }
        : {}),
    };

    const [requests, tickets, mechanics, warehouses, products, activeBoxes] =
      await Promise.all([
        prisma.mechanicPartRequest.findMany({
          where: requestWhere,
          orderBy: { createdAt: "desc" },
          take: 50,
          include: {
            ticket: true,
            mechanic: { select: { id: true, name: true, empCode: true, phone: true } },
            warehouse: { select: { id: true, code: true, name: true } },
            product: { select: { id: true, sku: true, title: true } },
            custodyItems: { include: { boxBatch: { select: { barcode: true } } } },
          },
        }),
        prisma.serviceTicket.findMany({
          where: scopedWarehouseId ? { warehouseId: scopedWarehouseId } : undefined,
          orderBy: { createdAt: "desc" },
          take: 30,
          include: {
            mechanic: { select: { id: true, name: true, empCode: true } },
            warehouse: { select: { id: true, code: true } },
          },
        }),
        prisma.user.findMany({
          where: { role: "MECHANIC", isActive: true },
          select: { id: true, name: true, empCode: true, phone: true },
          orderBy: { name: "asc" },
        }),
        prisma.warehouse.findMany({
          where: {
            isActive: true,
            ...(scopedWarehouseId ? { id: scopedWarehouseId } : {}),
          },
          orderBy: { code: "asc" },
        }),
        prisma.product.findMany({ orderBy: { sku: "asc" } }),
        prisma.boxBatch.findMany({
          where: {
            status: "ACTIVE",
            availableQty: { gt: 0 },
            ...(scopedWarehouseId ? { warehouseId: scopedWarehouseId } : {}),
          },
          include: {
            warehouse: { select: { code: true } },
            product: { select: { sku: true, title: true } },
          },
          orderBy: { barcode: "asc" },
        }),
      ]);

    return NextResponse.json({
      requests,
      tickets,
      mechanics,
      warehouses,
      products,
      activeBoxes,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const requestDecisionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("REJECT"),
    requestId: z.string().min(1),
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal("APPROVE_AND_ISSUE"),
    requestId: z.string().min(1),
    approvedQty: z.coerce.number().int().min(1),
    boxId: z.string().min(1),
    overrideProductId: z.string().optional(),
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal("CREATE_TICKET"),
    customerName: z.string().min(2),
    customerPhone: z.string().min(6),
    customerAddress: z.string().min(4),
    customerStateCode: z.string().length(2).default("24"),
    customerGstin: z.string().optional(),
    printerModel: z.string().min(2),
    issueSummary: z.string().min(3),
    mechanicId: z.string().min(1),
    warehouseId: z.string().min(1),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const body = await request.json();
    const parsed = requestDecisionSchema.parse(body);

    if (parsed.action === "CREATE_TICKET") {
      await requireRole(MANAGER_OR_ADMIN_ROLES);
      requireWarehouseScope(actor, parsed.warehouseId);
      const ticket = await prisma.$transaction(async (tx) => {
        const year = new Date().getFullYear();
        const prefix = `TKT-${year}-`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`tkt_seq_${year}`}))`;
        const existing = await tx.serviceTicket.findMany({
          where: { ticketNo: { startsWith: prefix } },
          select: { ticketNo: true },
        });
        let maxSeq = 0;
        for (const t of existing) {
          const n = Number(t.ticketNo.slice(prefix.length));
          if (Number.isInteger(n) && n > maxSeq) maxSeq = n;
        }
        const ticketNo = `${prefix}${String(maxSeq + 1).padStart(5, "0")}`;

        return tx.serviceTicket.create({
          data: {
            ticketNo,
            customerName: parsed.customerName.trim(),
            customerPhone: parsed.customerPhone.trim(),
            customerAddress: parsed.customerAddress.trim(),
            customerStateCode: parsed.customerStateCode,
            customerGstin: parsed.customerGstin?.trim() || null,
            printerModel: parsed.printerModel.trim(),
            issueSummary: parsed.issueSummary.trim(),
            mechanicId: parsed.mechanicId,
            warehouseId: parsed.warehouseId,
            status: "OPEN",
          },
        });
      });
      return NextResponse.json({ ticket }, { status: 201 });
    }

    const existingReq = await prisma.mechanicPartRequest.findUnique({
      where: { id: parsed.requestId },
      select: { warehouseId: true },
    });
    if (existingReq) requireWarehouseScope(actor, existingReq.warehouseId);

    const result = await decideAndIssuePartRequest({
      requestId: parsed.requestId,
      action: parsed.action,
      approvedQty: parsed.action === "APPROVE_AND_ISSUE" ? parsed.approvedQty : undefined,
      boxId: parsed.action === "APPROVE_AND_ISSUE" ? parsed.boxId : undefined,
      overrideProductId:
        parsed.action === "APPROVE_AND_ISSUE" ? parsed.overrideProductId : undefined,
      notes: parsed.notes,
      actorId: actor.userId,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
