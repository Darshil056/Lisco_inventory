import fs from "node:fs/promises";
import path from "node:path";
import type { BoxStatus, PrismaClient, TicketStatus } from "@prisma/client";

export interface DbBaseline {
  boxMap: Map<
    string,
    {
      initialQty: number;
      availableQty: number;
      reservedMechanicQty: number;
      reservedOrderQty: number;
      inTransitQty: number;
      soldQty: number;
      damagedQty: number;
      status: BoxStatus;
      warehouseId: string;
      lotNo: string | null;
    }
  >;
  ticketMap: Map<string, { status: TicketStatus; closedAt: Date | null }>;
  ledgerIds: Set<string>;
  transferIds: Set<string>;
  partRequestIds: Set<string>;
  custodyItemIds: Set<string>;
  billingRequestIds: Set<string>;
  salesOrderIds: Set<string>;
  salesInvoiceIds: Set<string>;
  syncLogIds: Set<string>;
  privateFileIds: Set<string>;
  productIds: Set<string>;
  warehouseIds: Set<string>;
  userIds: Set<string>;
}

export async function captureDbBaseline(
  prisma: PrismaClient
): Promise<DbBaseline> {
  return prisma.$transaction(async (tx) => {
    const boxes = await tx.boxBatch.findMany({
      select: {
        id: true,
        initialQty: true,
        availableQty: true,
        reservedMechanicQty: true,
        reservedOrderQty: true,
        inTransitQty: true,
        soldQty: true,
        damagedQty: true,
        status: true,
        warehouseId: true,
        lotNo: true,
      },
    });
    const tickets = await tx.serviceTicket.findMany({
      select: { id: true, status: true, closedAt: true },
    });
    const ledgers = await tx.stockLedger.findMany({ select: { id: true } });
    const transfers = await tx.warehouseTransfer.findMany({ select: { id: true } });
    const partRequests = await tx.mechanicPartRequest.findMany({ select: { id: true } });
    const custodyItems = await tx.mechanicCustodyItem.findMany({ select: { id: true } });
    const billingRequests = await tx.billingConfirmationRequest.findMany({ select: { id: true } });
    const salesOrders = await tx.salesOrder.findMany({ select: { id: true } });
    const salesInvoices = await tx.salesInvoice.findMany({ select: { id: true } });
    const syncLogs = await tx.medusaSyncLog.findMany({ select: { id: true } });
    const privateFiles = await tx.privateFile.findMany({ select: { id: true } });
    const products = await tx.product.findMany({ select: { id: true } });
    const warehouses = await tx.warehouse.findMany({ select: { id: true } });
    const users = await tx.user.findMany({ select: { id: true } });

    return {
      boxMap: new Map(boxes.map((b) => [b.id, b])),
      ticketMap: new Map(
        tickets.map((t) => [t.id, { status: t.status, closedAt: t.closedAt }])
      ),
      ledgerIds: new Set(ledgers.map((r) => r.id)),
      transferIds: new Set(transfers.map((r) => r.id)),
      partRequestIds: new Set(partRequests.map((r) => r.id)),
      custodyItemIds: new Set(custodyItems.map((r) => r.id)),
      billingRequestIds: new Set(billingRequests.map((r) => r.id)),
      salesOrderIds: new Set(salesOrders.map((r) => r.id)),
      salesInvoiceIds: new Set(salesInvoices.map((r) => r.id)),
      syncLogIds: new Set(syncLogs.map((r) => r.id)),
      privateFileIds: new Set(privateFiles.map((r) => r.id)),
      productIds: new Set(products.map((r) => r.id)),
      warehouseIds: new Set(warehouses.map((r) => r.id)),
      userIds: new Set(users.map((r) => r.id)),
    };
  });
}

export async function restoreDbBaseline(
  prisma: PrismaClient,
  baseline: DbBaseline | undefined
): Promise<void> {
  if (!baseline) return;
  const newFiles = await prisma.privateFile.findMany({
    where: { id: { notIn: Array.from(baseline.privateFileIds) } },
    select: { id: true, storageKey: true },
  });

  await prisma.$transaction(async (tx) => {
    await tx.privateFile.deleteMany({
      where: { id: { notIn: Array.from(baseline.privateFileIds) } },
    });
    await tx.billingConfirmationRequest.deleteMany({
      where: { id: { notIn: Array.from(baseline.billingRequestIds) } },
    });
    await tx.salesInvoiceLine.deleteMany({
      where: { salesInvoiceId: { notIn: Array.from(baseline.salesInvoiceIds) } },
    });
    await tx.salesInvoice.deleteMany({
      where: { id: { notIn: Array.from(baseline.salesInvoiceIds) } },
    });
    await tx.salesOrderBoxAllocation.deleteMany({
      where: {
        salesOrderItem: {
          salesOrderId: { notIn: Array.from(baseline.salesOrderIds) },
        },
      },
    });
    await tx.salesOrderItem.deleteMany({
      where: { salesOrderId: { notIn: Array.from(baseline.salesOrderIds) } },
    });
    await tx.salesOrder.deleteMany({
      where: { id: { notIn: Array.from(baseline.salesOrderIds) } },
    });
    await tx.mechanicCustodyItem.deleteMany({
      where: { id: { notIn: Array.from(baseline.custodyItemIds) } },
    });
    await tx.mechanicPartRequest.deleteMany({
      where: { id: { notIn: Array.from(baseline.partRequestIds) } },
    });
    await tx.serviceTicket.deleteMany({
      where: { id: { notIn: Array.from(baseline.ticketMap.keys()) } },
    });
    await tx.warehouseTransfer.deleteMany({
      where: { id: { notIn: Array.from(baseline.transferIds) } },
    });
    await tx.stockLedger.deleteMany({
      where: { id: { notIn: Array.from(baseline.ledgerIds) } },
    });

    const newBoxIds = await tx.boxBatch.findMany({
      where: { id: { notIn: Array.from(baseline.boxMap.keys()) } },
      select: { id: true },
    });
    if (newBoxIds.length > 0) {
      await tx.boxBatch.updateMany({
        where: { id: { in: newBoxIds.map((b) => b.id) } },
        data: { parentBoxId: null },
      });
      await tx.boxBatch.deleteMany({
        where: { id: { in: newBoxIds.map((b) => b.id) } },
      });
    }

    await tx.medusaSyncLog.deleteMany({
      where: { id: { notIn: Array.from(baseline.syncLogIds) } },
    });
    await tx.product.deleteMany({
      where: { id: { notIn: Array.from(baseline.productIds) } },
    });
    await tx.user.deleteMany({
      where: { id: { notIn: Array.from(baseline.userIds) } },
    });
    await tx.warehouse.deleteMany({
      where: { id: { notIn: Array.from(baseline.warehouseIds) } },
    });

    // Restore any baseline box counts or ticket statuses modified by a test
    for (const [boxId, snap] of baseline.boxMap.entries()) {
      await tx.boxBatch.update({
        where: { id: boxId },
        data: {
          initialQty: snap.initialQty,
          availableQty: snap.availableQty,
          reservedMechanicQty: snap.reservedMechanicQty,
          reservedOrderQty: snap.reservedOrderQty,
          inTransitQty: snap.inTransitQty,
          soldQty: snap.soldQty,
          damagedQty: snap.damagedQty,
          status: snap.status,
          warehouseId: snap.warehouseId,
          lotNo: snap.lotNo,
        },
      });
    }
    for (const [ticketId, snap] of baseline.ticketMap.entries()) {
      await tx.serviceTicket.update({
        where: { id: ticketId },
        data: { status: snap.status, closedAt: snap.closedAt },
      });
    }
  });

  // Unlink generated test PDF files from storage/
  const storageRoot = path.join(process.cwd(), "storage");
  await Promise.all(
    newFiles.map((f) =>
      fs.unlink(path.join(storageRoot, f.storageKey)).catch(() => {})
    )
  );
}
