import { prisma } from "@/lib/db";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { assertBoxAccountingInvariant } from "@/services/inventory.service";
import {
  enqueueMedusaStockSync,
  processMedusaOutbox,
} from "@/services/medusa.service";
import { invalidateInventoryCaches } from "@/lib/cache";

export async function submitMechanicPartRequest(params: {
  ticketId: string;
  mechanicId: string;
  productId: string;
  requestedQty: number;
  notes?: string;
}) {
  if (params.requestedQty < 1) {
    throw new ValidationError("Requested quantity must be at least 1");
  }

  const [ticket, product] = await Promise.all([
    prisma.serviceTicket.findUnique({ where: { id: params.ticketId } }),
    prisma.product.findUnique({ where: { id: params.productId } }),
  ]);

  if (!ticket) throw new NotFoundError("Service ticket not found");
  if (ticket.mechanicId !== params.mechanicId) {
    throw new ForbiddenError("You can only request parts for your own assigned tickets");
  }
  if (!product) throw new NotFoundError("Product SKU not found");

  // If the mechanic needs another part on a previously settled/closed ticket,
  // reopen the ticket automatically so work can continue smoothly.
  if (ticket.status === "CLOSED") {
    await prisma.serviceTicket.update({
      where: { id: ticket.id },
      data: { status: "IN_PROGRESS", closedAt: null },
    });
  }

  // 0% stock impact until Admin approves & scans physical box
  return prisma.mechanicPartRequest.create({
    data: {
      ticketId: ticket.id,
      mechanicId: params.mechanicId,
      warehouseId: ticket.warehouseId,
      productId: product.id,
      requestedQty: params.requestedQty,
      approvedQty: 0,
      status: "PENDING",
      notes: params.notes?.trim() || null,
    },
    include: {
      ticket: true,
      product: true,
      warehouse: true,
    },
  });
}

export async function decideAndIssuePartRequest(params: {
  requestId: string;
  action: "REJECT" | "APPROVE_AND_ISSUE";
  approvedQty?: number;
  boxId?: string;
  overrideProductId?: string;
  notes?: string;
  actorId: string;
}) {
  if (params.action === "REJECT") {
    const req = await prisma.mechanicPartRequest.findUnique({
      where: { id: params.requestId },
    });
    if (!req) throw new NotFoundError("Part request not found");
    if (req.status !== "PENDING") {
      throw new ConflictError(`Request is already ${req.status}`);
    }
    return prisma.mechanicPartRequest.update({
      where: { id: req.id },
      data: {
        status: "REJECTED",
        approvedQty: 0,
        notes: params.notes?.trim() || req.notes,
        decidedById: params.actorId,
        decidedAt: new Date(),
      },
    });
  }

  const qty = params.approvedQty ?? 0;
  if (qty < 1) {
    throw new ValidationError("Approved quantity must be at least 1");
  }
  if (!params.boxId) {
    throw new ValidationError("Scanning a physical box is required to issue parts");
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "MechanicPartRequest" WHERE id = ${params.requestId} FOR UPDATE`;
    const req = await tx.mechanicPartRequest.findUnique({
      where: { id: params.requestId },
      include: { ticket: true },
    });
    if (!req) throw new NotFoundError("Part request not found");
    if (req.status !== "PENDING") {
      throw new ConflictError(`Request is already ${req.status}`);
    }
    if (qty > req.requestedQty) {
      throw new ValidationError(
        `Approved qty (${qty}) cannot exceed requested qty (${req.requestedQty})`
      );
    }

    const targetProductId = params.overrideProductId || req.productId;
    const box = await tx.boxBatch.findUnique({ where: { id: params.boxId } });
    if (!box) throw new NotFoundError("Scanned box not found");
    if (box.warehouseId !== req.warehouseId) {
      throw new ValidationError("Scanned box belongs to a different warehouse");
    }
    if (box.productId !== targetProductId) {
      throw new ValidationError("Scanned box SKU does not match selected product");
    }

    const updated = await tx.boxBatch.updateMany({
      where: {
        id: box.id,
        status: "ACTIVE",
        availableQty: { gte: qty },
      },
      data: {
        availableQty: { decrement: qty },
        reservedMechanicQty: { increment: qty },
      },
    });
    if (updated.count !== 1) {
      throw new ConflictError(`Insufficient available stock in box ${box.barcode}`);
    }

    const refreshedBox = await tx.boxBatch.findUniqueOrThrow({ where: { id: box.id } });
    assertBoxAccountingInvariant(refreshedBox);

    const custodyItem = await tx.mechanicCustodyItem.create({
      data: {
        requestId: req.id,
        ticketId: req.ticketId,
        mechanicId: req.mechanicId,
        warehouseId: req.warehouseId,
        productId: targetProductId,
        boxBatchId: box.id,
        qtyIssued: qty,
        status: "ISSUED",
      },
    });

    const updatedRequest = await tx.mechanicPartRequest.update({
      where: { id: req.id },
      data: {
        productId: targetProductId,
        approvedQty: qty,
        status: "ISSUED",
        notes: params.notes?.trim() || req.notes,
        decidedById: params.actorId,
        decidedAt: new Date(),
      },
      include: {
        ticket: true,
        mechanic: { select: { id: true, name: true, empCode: true } },
        product: true,
      },
    });

    if (req.ticket.status === "OPEN") {
      await tx.serviceTicket.update({
        where: { id: req.ticketId },
        data: { status: "IN_PROGRESS" },
      });
    }

    await tx.stockLedger.create({
      data: {
        boxBatchId: box.id,
        warehouseId: box.warehouseId,
        productId: targetProductId,
        movementType: "RESERVE_MECHANIC",
        qtyDelta: -qty,
        availableAfter: refreshedBox.availableQty,
        referenceType: "MECHANIC_CUSTODY",
        referenceId: custodyItem.id,
        actorId: params.actorId,
        note: `Issued ${qty} to mechanic (${req.ticket.ticketNo})`,
      },
    });

    await enqueueMedusaStockSync(tx, {
      productId: targetProductId,
      warehouseId: box.warehouseId,
      eventType: "MECHANIC_ISSUED",
      reason: `Issued to mechanic for ${req.ticket.ticketNo}`,
    });

    return { updatedRequest, custodyItem, barcode: box.barcode };
  });

  await invalidateInventoryCaches(result.barcode);
  void processMedusaOutbox();
  return result;
}

export async function directIssueBoxToMechanic(params: {
  ticketId: string;
  boxId: string;
  qty: number;
  actorId: string;
}) {
  if (params.qty < 1) {
    throw new ValidationError("Issue quantity must be at least 1");
  }

  const result = await prisma.$transaction(async (tx) => {
    const [ticket, box] = await Promise.all([
      tx.serviceTicket.findUnique({ where: { id: params.ticketId } }),
      tx.boxBatch.findUnique({ where: { id: params.boxId } }),
    ]);
    if (!ticket) throw new NotFoundError("Service ticket not found");
    if (ticket.status === "CLOSED") {
      throw new ConflictError("Cannot issue parts to a closed ticket");
    }
    if (!box) throw new NotFoundError("Scanned box not found");
    if (box.warehouseId !== ticket.warehouseId) {
      throw new ValidationError("Box warehouse does not match ticket warehouse");
    }

    const updated = await tx.boxBatch.updateMany({
      where: {
        id: box.id,
        status: "ACTIVE",
        availableQty: { gte: params.qty },
      },
      data: {
        availableQty: { decrement: params.qty },
        reservedMechanicQty: { increment: params.qty },
      },
    });
    if (updated.count !== 1) {
      throw new ConflictError(`Insufficient available stock in box ${box.barcode}`);
    }

    const refreshedBox = await tx.boxBatch.findUniqueOrThrow({ where: { id: box.id } });
    assertBoxAccountingInvariant(refreshedBox);

    const request = await tx.mechanicPartRequest.create({
      data: {
        ticketId: ticket.id,
        mechanicId: ticket.mechanicId,
        warehouseId: ticket.warehouseId,
        productId: box.productId,
        requestedQty: params.qty,
        approvedQty: params.qty,
        status: "ISSUED",
        decidedById: params.actorId,
        decidedAt: new Date(),
        notes: "Direct warehouse counter issue via Scan Hub",
      },
    });

    const custodyItem = await tx.mechanicCustodyItem.create({
      data: {
        requestId: request.id,
        ticketId: ticket.id,
        mechanicId: ticket.mechanicId,
        warehouseId: ticket.warehouseId,
        productId: box.productId,
        boxBatchId: box.id,
        qtyIssued: params.qty,
        status: "ISSUED",
      },
    });

    if (ticket.status === "OPEN") {
      await tx.serviceTicket.update({
        where: { id: ticket.id },
        data: { status: "IN_PROGRESS" },
      });
    }

    await tx.stockLedger.create({
      data: {
        boxBatchId: box.id,
        warehouseId: box.warehouseId,
        productId: box.productId,
        movementType: "RESERVE_MECHANIC",
        qtyDelta: -params.qty,
        availableAfter: refreshedBox.availableQty,
        referenceType: "MECHANIC_CUSTODY",
        referenceId: custodyItem.id,
        actorId: params.actorId,
        note: `Direct scan issue to mechanic (${ticket.ticketNo})`,
      },
    });

    await enqueueMedusaStockSync(tx, {
      productId: box.productId,
      warehouseId: box.warehouseId,
      eventType: "MECHANIC_ISSUED",
      reason: `Direct issue ${ticket.ticketNo}`,
    });

    return { request, custodyItem, barcode: box.barcode };
  });

  await invalidateInventoryCaches(result.barcode);
  void processMedusaOutbox();
  return result;
}

export async function submitBillingConfirmationRequest(params: {
  mechanicId: string;
  custodyItemId: string;
  qtyUsed: number;
  notes?: string;
}) {
  if (params.qtyUsed < 1) {
    throw new ValidationError("Used quantity must be at least 1");
  }

  // Zero stock impact: waits for Admin GST invoice finalization.
  // Lock custody row so concurrent submits cannot over-claim pending units.
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "MechanicCustodyItem" WHERE id = ${params.custodyItemId} FOR UPDATE`;
    const custodyItem = await tx.mechanicCustodyItem.findUnique({
      where: { id: params.custodyItemId },
      include: { ticket: true, billingRequests: { where: { status: "PENDING" } } },
    });
    if (!custodyItem) throw new NotFoundError("Custody item not found");
    if (custodyItem.mechanicId !== params.mechanicId) {
      throw new ForbiddenError("Cannot submit billing request for another mechanic's custody bag");
    }

    const pendingReconciliation =
      custodyItem.qtyIssued -
      custodyItem.qtyReturned -
      custodyItem.qtySold -
      custodyItem.qtyDamaged;

    const alreadyPendingBilling = custodyItem.billingRequests.reduce(
      (s, r) => s + r.qtyUsed,
      0
    );

    if (params.qtyUsed > pendingReconciliation - alreadyPendingBilling) {
      throw new ConflictError(
        `Requested billing qty (${params.qtyUsed}) exceeds unreconciled custody balance (${
          pendingReconciliation - alreadyPendingBilling
        })`
      );
    }

    return tx.billingConfirmationRequest.create({
      data: {
        ticketId: custodyItem.ticketId,
        mechanicId: params.mechanicId,
        custodyItemId: custodyItem.id,
        productId: custodyItem.productId,
        qtyUsed: params.qtyUsed,
        customerName: custodyItem.ticket.customerName,
        notes: params.notes?.trim() || null,
        status: "PENDING",
      },
    });
  });
}

export async function reconcileMechanicCustodyItem(params: {
  custodyItemId: string;
  action: "RETURN_UNUSED" | "MARK_DAMAGED" | "RECONCILE_SOLD";
  qty: number;
  scanBarcode?: string;
  invoiceNumber?: string;
  penaltyAmount?: number;
  damageNote?: string;
  actorId: string;
}) {
  if (params.qty < 1) {
    throw new ValidationError("Reconciliation quantity must be at least 1");
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "MechanicCustodyItem" WHERE id = ${params.custodyItemId} FOR UPDATE`;
    const custody = await tx.mechanicCustodyItem.findUnique({
      where: { id: params.custodyItemId },
      include: {
        boxBatch: true,
        ticket: true,
        billingRequests: { where: { status: "PENDING" } },
      },
    });
    if (!custody) throw new NotFoundError("Mechanic custody item not found");

    const pending =
      custody.qtyIssued - custody.qtyReturned - custody.qtySold - custody.qtyDamaged;
    if (params.qty > pending) {
      throw new ConflictError(
        `Reconcile qty (${params.qty}) exceeds pending custody balance (${pending})`
      );
    }

    if (params.action === "RETURN_UNUSED" || params.action === "MARK_DAMAGED") {
      const pendingBilling = custody.billingRequests.reduce(
        (s, r) => s + r.qtyUsed,
        0
      );
      if (params.qty > pending - pendingBilling) {
        throw new ConflictError(
          `Cannot return/damage ${params.qty} unit(s): ${pendingBilling} unit(s) have PENDING billing confirmation(s). Review billing queue first.`
        );
      }
    }

    let ledgerMovement: "RETURN_MECHANIC" | "DAMAGE" | "SALE";
    let qtyDelta = 0;
    let note = "";

    if (params.action === "RETURN_UNUSED") {
      if (params.scanBarcode) {
        const scanned = params.scanBarcode.trim().toUpperCase();
        if (scanned !== custody.boxBatch.barcode) {
          throw new ValidationError(
            `Scanned box ${scanned} does not match custody source box ${custody.boxBatch.barcode}`
          );
        }
      }

      const updatedBox = await tx.boxBatch.updateMany({
        where: {
          id: custody.boxBatchId,
          reservedMechanicQty: { gte: params.qty },
        },
        data: {
          reservedMechanicQty: { decrement: params.qty },
          availableQty: { increment: params.qty },
          status: "ACTIVE",
        },
      });
      if (updatedBox.count !== 1) {
        throw new ConflictError("Concurrent change on custody source box");
      }

      await tx.mechanicCustodyItem.update({
        where: { id: custody.id },
        data: { qtyReturned: { increment: params.qty } },
      });

      ledgerMovement = "RETURN_MECHANIC";
      qtyDelta = params.qty;
      note = `Returned ${params.qty} unused from ${custody.ticket.ticketNo}`;
    } else if (params.action === "MARK_DAMAGED") {
      const penalty = params.penaltyAmount ?? 0;
      if (penalty < 0) {
        throw new ValidationError("Penalty amount cannot be negative");
      }

      const updatedBox = await tx.boxBatch.updateMany({
        where: {
          id: custody.boxBatchId,
          reservedMechanicQty: { gte: params.qty },
        },
        data: {
          reservedMechanicQty: { decrement: params.qty },
          damagedQty: { increment: params.qty },
        },
      });
      if (updatedBox.count !== 1) {
        throw new ConflictError("Concurrent change on custody source box");
      }

      await tx.mechanicCustodyItem.update({
        where: { id: custody.id },
        data: {
          qtyDamaged: { increment: params.qty },
          penaltyAmount: { increment: penalty },
          damageNote: params.damageNote?.trim() || "Lost/damaged in field custody",
        },
      });

      ledgerMovement = "DAMAGE";
      qtyDelta = 0;
      note = `Marked ${params.qty} lost/damaged (Penalty ₹${penalty.toFixed(2)})`;
    } else {
      // RECONCILE_SOLD strictly requires a finalized SalesInvoice
      const invNo = params.invoiceNumber?.trim();
      if (!invNo) {
        throw new ValidationError(
          "Verified Sales Invoice Number is mandatory before marking mechanic stock SOLD"
        );
      }
      const invoice = await tx.salesInvoice.findUnique({
        where: { invoiceNo: invNo },
      });
      if (!invoice) {
        throw new NotFoundError(
          `Finalized Sales Invoice ${invNo} not found. Generate GST invoice first.`
        );
      }

      const updatedBox = await tx.boxBatch.updateMany({
        where: {
          id: custody.boxBatchId,
          reservedMechanicQty: { gte: params.qty },
        },
        data: {
          reservedMechanicQty: { decrement: params.qty },
          soldQty: { increment: params.qty },
        },
      });
      if (updatedBox.count !== 1) {
        throw new ConflictError("Concurrent change on custody source box");
      }

      await tx.mechanicCustodyItem.update({
        where: { id: custody.id },
        data: {
          qtySold: { increment: params.qty },
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNo,
        },
      });

      ledgerMovement = "SALE";
      qtyDelta = 0;
      note = `Reconciled ${params.qty} sold via verified invoice ${invoice.invoiceNo}`;
    }

    let refreshedBox = await tx.boxBatch.findUniqueOrThrow({
      where: { id: custody.boxBatchId },
    });
    if (
      refreshedBox.availableQty === 0 &&
      refreshedBox.reservedMechanicQty === 0 &&
      refreshedBox.reservedOrderQty === 0 &&
      refreshedBox.inTransitQty === 0
    ) {
      refreshedBox = await tx.boxBatch.update({
        where: { id: refreshedBox.id },
        data: { status: "EMPTY" },
      });
    }
    assertBoxAccountingInvariant(refreshedBox);

    const refreshedCustody = await tx.mechanicCustodyItem.findUniqueOrThrow({
      where: { id: custody.id },
    });
    const newPending =
      refreshedCustody.qtyIssued -
      refreshedCustody.qtyReturned -
      refreshedCustody.qtySold -
      refreshedCustody.qtyDamaged;

    if (newPending === 0) {
      await tx.mechanicCustodyItem.update({
        where: { id: custody.id },
        data: { status: "RECONCILED" },
      });
      if (custody.requestId) {
        await tx.mechanicPartRequest.update({
          where: { id: custody.requestId },
          data: { status: "RECONCILED" },
        });
      }
    }

    await tx.stockLedger.create({
      data: {
        boxBatchId: refreshedBox.id,
        warehouseId: custody.warehouseId,
        productId: custody.productId,
        movementType: ledgerMovement,
        qtyDelta,
        availableAfter: refreshedBox.availableQty,
        referenceType: "MECHANIC_RECONCILE",
        referenceId: custody.id,
        actorId: params.actorId,
        note,
      },
    });

    if (params.action === "RETURN_UNUSED") {
      await enqueueMedusaStockSync(tx, {
        productId: custody.productId,
        warehouseId: custody.warehouseId,
        eventType: "MECHANIC_RETURNED",
        reason: note,
      });
    }

    // Check if ticket can close (pendingReturnCount === 0 across all custody items)
    const ticketCustodyItems = await tx.mechanicCustodyItem.findMany({
      where: { ticketId: custody.ticketId },
    });
    const ticketPendingCount = ticketCustodyItems.reduce(
      (sum, item) =>
        sum + (item.qtyIssued - item.qtyReturned - item.qtySold - item.qtyDamaged),
      0
    );

    if (ticketPendingCount === 0) {
      await tx.serviceTicket.update({
        where: { id: custody.ticketId },
        data: { status: "CLOSED", closedAt: new Date() },
      });
    } else {
      await tx.serviceTicket.update({
        where: { id: custody.ticketId },
        data: { status: "PENDING_RECONCILIATION" },
      });
    }

    return {
      custodyItem: await tx.mechanicCustodyItem.findUniqueOrThrow({
        where: { id: custody.id },
      }),
      ticketPendingCount,
      barcode: refreshedBox.barcode,
    };
  });

  await invalidateInventoryCaches(result.barcode);
  void processMedusaOutbox();
  return result;
}
