import path from "node:path";
import fs from "node:fs/promises";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { assertBoxAccountingInvariant } from "@/services/inventory.service";
import { packOrderWithTrackingTx } from "@/services/order.service";
import {
  enqueueMedusaFulfillmentSync,
  enqueueMedusaStockSync,
  processMedusaOutbox,
} from "@/services/medusa.service";
import { generateGstInvoicePdfBuffer } from "@/services/pdf.service";
import { invalidateInventoryCaches } from "@/lib/cache";

function getIndianFinancialYear(date = new Date()): string {
  const year = date.getFullYear();
  const month = date.getMonth() + 1; // 1..12
  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
}

async function nextInvoiceNumber(
  tx: Prisma.TransactionClient,
  fy: string
): Promise<string> {
  const prefix = `INV/${fy}/`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inv_seq_${fy}`}))`;
  const existing = await tx.salesInvoice.findMany({
    where: { invoiceNo: { startsWith: prefix } },
    select: { invoiceNo: true },
  });
  let maxSeq = 0;
  for (const row of existing) {
    const num = Number(row.invoiceNo.slice(prefix.length));
    if (Number.isInteger(num) && num > maxSeq) maxSeq = num;
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}

function calculateGstLinePaise(params: {
  qty: number;
  unitPriceRupees: number;
  gstRatePercent: number;
  supplierStateCode: string;
  placeOfSupplyStateCode: string;
}) {
  const unitPaise = Math.round(params.unitPriceRupees * 100);
  const taxablePaise = unitPaise * params.qty;
  const isIntraState =
    params.supplierStateCode === params.placeOfSupplyStateCode;

  if (isIntraState) {
    const halfRate = params.gstRatePercent / 2;
    const cgstPaise = Math.round((taxablePaise * halfRate) / 100);
    const sgstPaise = Math.round((taxablePaise * halfRate) / 100);
    const totalPaise = taxablePaise + cgstPaise + sgstPaise;
    return {
      taxableValue: taxablePaise / 100,
      cgstAmount: cgstPaise / 100,
      sgstAmount: sgstPaise / 100,
      igstAmount: 0,
      lineTotal: totalPaise / 100,
    };
  }

  const igstPaise = Math.round((taxablePaise * params.gstRatePercent) / 100);
  const totalPaise = taxablePaise + igstPaise;
  return {
    taxableValue: taxablePaise / 100,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: igstPaise / 100,
    lineTotal: totalPaise / 100,
  };
}

async function resolveTemplatePayment(
  tx: Prisma.TransactionClient,
  totalAmount: number,
  invoiceTemplateId?: string,
  paidAmountOverride?: number
) {
  let template = invoiceTemplateId
    ? await tx.invoiceTemplate.findUnique({ where: { id: invoiceTemplateId } })
    : null;
  if (!template) {
    template = await tx.invoiceTemplate.findFirst({
      where: { isDefault: true },
    });
  }

  const advPct = template ? Number(template.advancePercent) : 100;
  const computedPaid =
    paidAmountOverride !== undefined && Number.isFinite(paidAmountOverride)
      ? Math.max(0, Math.min(totalAmount, Number(paidAmountOverride.toFixed(2))))
      : Number(((totalAmount * advPct) / 100).toFixed(2));
  const balanceDue = Number(Math.max(0, totalAmount - computedPaid).toFixed(2));

  return {
    invoiceTemplateId: template?.id ?? null,
    paymentTerms: template?.paymentTerms ?? "100% Full Payment on Invoice",
    paidAmount: computedPaid,
    balanceDue,
    templateNotes: template?.notes ?? null,
  };
}

/**
 * Sole SalesInvoice Gatekeeper for Direct Customer Orders.
 * Transitions RESERVED_ORDER -> SOLD inside atomic transaction, requires Courier + Tracking No.
 */
export async function finalizeOrderSalesInvoice(params: {
  salesOrderId: string;
  courierName?: string;
  trackingNumber?: string;
  scannedBoxes?: Array<{ barcode: string; qty: number }>;
  invoiceTemplateId?: string;
  paidAmount?: number;
  actorId: string;
}) {
  const touchedBarcodes = new Set<string>();
  const invoiceRecord = await prisma.$transaction(async (tx) => {
    if (params.scannedBoxes && params.scannedBoxes.length > 0) {
      const packRes = await packOrderWithTrackingTx(tx, {
        salesOrderId: params.salesOrderId,
        courierName: params.courierName ?? "",
        trackingNumber: params.trackingNumber ?? "",
        scannedBoxes: params.scannedBoxes,
        actorId: params.actorId,
      });
      for (const b of packRes.touchedBarcodes) touchedBarcodes.add(b);
    } else {
      await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${params.salesOrderId} FOR UPDATE`;
    }

    const order = await tx.salesOrder.findUnique({
      where: { id: params.salesOrderId },
      include: {
        warehouse: true,
        items: {
          include: {
            product: true,
            allocations: { include: { boxBatch: true } },
          },
        },
      },
    });
    if (!order) throw new NotFoundError("Sales order not found");
    if (order.status === "DISPATCHED" || order.status === "DELIVERED") {
      throw new ConflictError(`Order ${order.orderNumber} is already invoiced & dispatched`);
    }
    if (order.status === "CANCELLED") {
      throw new ConflictError("Cannot invoice a cancelled order");
    }

    const courierName = (params.courierName ?? order.courierName ?? "").trim();
    const trackingNumber = (params.trackingNumber ?? order.trackingNumber ?? "").trim();
    if (!courierName || !trackingNumber) {
      throw new ValidationError(
        "Mandatory Courier Name and Tracking Number are required before committing SalesInvoice"
      );
    }

    const config = await tx.systemConfig.findUnique({ where: { id: "default" } });
    const supplierState = order.warehouse.stateCode || config?.companyStateCode || "24";
    const fy = getIndianFinancialYear();
    const invoiceNo = await nextInvoiceNumber(tx, fy);

    let subtotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let igstTotal = 0;
    const invoiceLinesInput: Prisma.SalesInvoiceLineCreateWithoutSalesInvoiceInput[] = [];
    const affectedProducts = new Set<string>();

    for (const item of order.items) {
      affectedProducts.add(item.productId);
      let itemSoldQty = 0;
      for (const alloc of item.allocations) {
        const qtyToSell = alloc.qtyReserved - alloc.qtyDispatched;
        if (qtyToSell <= 0) continue;
        itemSoldQty += qtyToSell;
        touchedBarcodes.add(alloc.boxBatch.barcode);

        const updated = await tx.boxBatch.updateMany({
          where: {
            id: alloc.boxBatchId,
            reservedOrderQty: { gte: qtyToSell },
          },
          data: {
            reservedOrderQty: { decrement: qtyToSell },
            soldQty: { increment: qtyToSell },
          },
        });
        if (updated.count !== 1) {
          throw new ConflictError(
            `Concurrent reservation mismatch on box ${alloc.boxBatch.barcode}`
          );
        }

        let box = await tx.boxBatch.findUniqueOrThrow({
          where: { id: alloc.boxBatchId },
        });
        if (
          box.availableQty === 0 &&
          box.reservedMechanicQty === 0 &&
          box.reservedOrderQty === 0 &&
          box.inTransitQty === 0
        ) {
          box = await tx.boxBatch.update({
            where: { id: box.id },
            data: { status: "EMPTY" },
          });
        }
        assertBoxAccountingInvariant(box);

        await tx.salesOrderBoxAllocation.update({
          where: { id: alloc.id },
          data: { qtyDispatched: { increment: qtyToSell } },
        });

        await tx.stockLedger.create({
          data: {
            boxBatchId: box.id,
            warehouseId: order.warehouseId,
            productId: item.productId,
            movementType: "SALE",
            qtyDelta: 0,
            availableAfter: box.availableQty,
            referenceType: "SALES_INVOICE",
            referenceId: invoiceNo,
            actorId: params.actorId,
            note: `Order ${order.orderNumber} invoiced (${invoiceNo}) • ${courierName} #${trackingNumber}`,
          },
        });

        const tax = calculateGstLinePaise({
          qty: qtyToSell,
          unitPriceRupees: Number(item.unitPrice),
          gstRatePercent: Number(item.product.gstRate),
          supplierStateCode: supplierState,
          placeOfSupplyStateCode: order.placeOfSupplyStateCode,
        });

        subtotal += tax.taxableValue;
        cgstTotal += tax.cgstAmount;
        sgstTotal += tax.sgstAmount;
        igstTotal += tax.igstAmount;

        invoiceLinesInput.push({
          product: { connect: { id: item.productId } },
          boxBatch: { connect: { id: box.id } },
          hsn: item.product.hsn,
          description: `${item.product.title} (${item.product.sku})`,
          qty: qtyToSell,
          unitPrice: Number(item.unitPrice),
          taxableValue: tax.taxableValue,
          gstRate: Number(item.product.gstRate),
          cgstAmount: tax.cgstAmount,
          sgstAmount: tax.sgstAmount,
          igstAmount: tax.igstAmount,
          lineTotal: tax.lineTotal,
        });
      }

      if (itemSoldQty !== item.qtyOrdered) {
        throw new ConflictError(
          `Allocation mismatch for ${item.product.sku}: expected ${item.qtyOrdered}, allocated ${itemSoldQty}`
        );
      }

      await tx.salesOrderItem.update({
        where: { id: item.id },
        data: { qtyPacked: item.qtyOrdered },
      });
    }

    const rawGrand = subtotal + cgstTotal + sgstTotal + igstTotal;
    const roundedGrand = Math.round(rawGrand);
    const roundOff = Number((roundedGrand - rawGrand).toFixed(2));
    const payment = await resolveTemplatePayment(
      tx,
      roundedGrand,
      params.invoiceTemplateId,
      params.paidAmount
    );

    const invoice = await tx.salesInvoice.create({
      data: {
        invoiceNo,
        fy,
        sourceType: "ORDER",
        salesOrderId: order.id,
        warehouseId: order.warehouseId,
        invoiceTemplateId: payment.invoiceTemplateId,
        paymentTerms: payment.paymentTerms,
        paidAmount: payment.paidAmount,
        balanceDue: payment.balanceDue,
        templateNotes: payment.templateNotes,
        customerName: order.customerName,
        customerGstin: order.customerGstin,
        placeOfSupplyStateCode: order.placeOfSupplyStateCode,
        subtotal,
        cgstAmount: cgstTotal,
        sgstAmount: sgstTotal,
        igstAmount: igstTotal,
        roundOff,
        totalAmount: roundedGrand,
        finalizedById: params.actorId,
        lines: { create: invoiceLinesInput },
      },
      include: {
        warehouse: true,
        lines: { include: { product: true, boxBatch: true } },
      },
    });

    await tx.salesOrder.update({
      where: { id: order.id },
      data: {
        status: "DISPATCHED",
        courierName,
        trackingNumber,
        dispatchedAt: new Date(),
        dispatchedById: params.actorId,
      },
    });

    await enqueueMedusaFulfillmentSync(tx, {
      salesOrderId: order.id,
      warehouseId: order.warehouseId,
      medusaOrderId: order.medusaOrderId,
      courierName,
      trackingNumber,
      invoiceNo,
    });

    for (const productId of affectedProducts) {
      await enqueueMedusaStockSync(tx, {
        productId,
        warehouseId: order.warehouseId,
        eventType: "INVOICE_FINALIZED",
        reason: `Invoice ${invoiceNo} finalized`,
      });
    }

    return invoice;
  });

  // Generate private GST PDF into storage/invoices/ (outside public/) safely
  const pdfResult = await safePersistInvoicePdf(invoiceRecord.id, params.actorId);
  await invalidateInventoryCaches();
  await Promise.all(Array.from(touchedBarcodes).map((b) => invalidateInventoryCaches(b)));
  void processMedusaOutbox();

  return {
    ...invoiceRecord,
    pdfStorageKey: pdfResult.storageKey,
    privateFileId: pdfResult.privateFile?.id ?? null,
    pdfError: pdfResult.pdfError,
  };
}

/**
 * Sole SalesInvoice Gatekeeper for Mechanic Installed Parts.
 * Approves BillingConfirmationRequest(s) and transitions RESERVED_MECHANIC -> SOLD atomically.
 */
export async function finalizeMechanicSalesInvoice(params: {
  billingRequestIds: string[];
  invoiceTemplateId?: string;
  paidAmount?: number;
  actorId: string;
}) {
  if (params.billingRequestIds.length === 0) {
    throw new ValidationError("Select at least one billing confirmation request");
  }

  const touchedBarcodes = new Set<string>();
  const invoiceRecord = await prisma.$transaction(async (tx) => {
    const sortedReqIds = [...params.billingRequestIds].sort();
    for (const reqId of sortedReqIds) {
      await tx.$queryRaw`SELECT id FROM "BillingConfirmationRequest" WHERE id = ${reqId} FOR UPDATE`;
    }

    const requests = await tx.billingConfirmationRequest.findMany({
      where: { id: { in: sortedReqIds } },
      include: {
        ticket: { include: { warehouse: true } },
        custodyItem: { include: { boxBatch: true } },
        product: true,
      },
    });

    if (requests.length !== params.billingRequestIds.length) {
      throw new NotFoundError("One or more billing confirmation requests not found");
    }
    if (requests.some((r) => r.status !== "PENDING")) {
      throw new ConflictError("Only PENDING billing confirmation requests can be invoiced");
    }

    const custodyIds = Array.from(new Set(requests.map((r) => r.custodyItemId))).sort();
    for (const cId of custodyIds) {
      await tx.$queryRaw`SELECT id FROM "MechanicCustodyItem" WHERE id = ${cId} FOR UPDATE`;
    }

    const ticketIds = new Set(requests.map((r) => r.ticketId));
    if (ticketIds.size !== 1) {
      throw new ValidationError("All requests in one invoice must belong to the same Service Ticket");
    }

    const ticket = requests[0].ticket;
    const supplierState = ticket.warehouse.stateCode || "24";
    const placeOfSupply = ticket.customerStateCode || supplierState;
    const fy = getIndianFinancialYear();
    const invoiceNo = await nextInvoiceNumber(tx, fy);

    let subtotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let igstTotal = 0;
    const invoiceLinesInput: Prisma.SalesInvoiceLineCreateWithoutSalesInvoiceInput[] = [];

    for (const req of requests) {
      // Re-read custody fresh inside the loop so multiple requests for the same custodyItem accumulate properly
      const custody = await tx.mechanicCustodyItem.findUniqueOrThrow({
        where: { id: req.custodyItemId },
        include: { boxBatch: true },
      });
      touchedBarcodes.add(custody.boxBatch.barcode);
      const pending =
        custody.qtyIssued - custody.qtyReturned - custody.qtySold - custody.qtyDamaged;
      if (req.qtyUsed > pending) {
        throw new ConflictError(
          `Billing qty (${req.qtyUsed}) exceeds pending custody balance (${pending})`
        );
      }

      const updatedBox = await tx.boxBatch.updateMany({
        where: {
          id: custody.boxBatchId,
          reservedMechanicQty: { gte: req.qtyUsed },
        },
        data: {
          reservedMechanicQty: { decrement: req.qtyUsed },
          soldQty: { increment: req.qtyUsed },
        },
      });
      if (updatedBox.count !== 1) {
        throw new ConflictError(
          `Concurrent stock update on box ${custody.boxBatch.barcode}`
        );
      }

      let box = await tx.boxBatch.findUniqueOrThrow({
        where: { id: custody.boxBatchId },
      });
      if (
        box.availableQty === 0 &&
        box.reservedMechanicQty === 0 &&
        box.reservedOrderQty === 0 &&
        box.inTransitQty === 0
      ) {
        box = await tx.boxBatch.update({
          where: { id: box.id },
          data: { status: "EMPTY" },
        });
      }
      assertBoxAccountingInvariant(box);

      const updatedCustody = await tx.mechanicCustodyItem.update({
        where: { id: custody.id },
        data: {
          qtySold: { increment: req.qtyUsed },
          invoiceNumber: invoiceNo,
        },
      });

      const newPending =
        updatedCustody.qtyIssued -
        updatedCustody.qtyReturned -
        updatedCustody.qtySold -
        updatedCustody.qtyDamaged;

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
          boxBatchId: box.id,
          warehouseId: ticket.warehouseId,
          productId: req.productId,
          movementType: "SALE",
          qtyDelta: 0,
          availableAfter: box.availableQty,
          referenceType: "SALES_INVOICE",
          referenceId: invoiceNo,
          actorId: params.actorId,
          note: `Mechanic ${ticket.ticketNo} billed (${invoiceNo})`,
        },
      });

      const tax = calculateGstLinePaise({
        qty: req.qtyUsed,
        unitPriceRupees: Number(req.product.unitPrice),
        gstRatePercent: Number(req.product.gstRate),
        supplierStateCode: supplierState,
        placeOfSupplyStateCode: placeOfSupply,
      });

      subtotal += tax.taxableValue;
      cgstTotal += tax.cgstAmount;
      sgstTotal += tax.sgstAmount;
      igstTotal += tax.igstAmount;

      invoiceLinesInput.push({
        product: { connect: { id: req.productId } },
        boxBatch: { connect: { id: box.id } },
        hsn: req.product.hsn,
        description: `${req.product.title} (${req.product.sku})`,
        qty: req.qtyUsed,
        unitPrice: Number(req.product.unitPrice),
        taxableValue: tax.taxableValue,
        gstRate: Number(req.product.gstRate),
        cgstAmount: tax.cgstAmount,
        sgstAmount: tax.sgstAmount,
        igstAmount: tax.igstAmount,
        lineTotal: tax.lineTotal,
      });
    }

    const rawGrand = subtotal + cgstTotal + sgstTotal + igstTotal;
    const roundedGrand = Math.round(rawGrand);
    const roundOff = Number((roundedGrand - rawGrand).toFixed(2));
    const payment = await resolveTemplatePayment(
      tx,
      roundedGrand,
      params.invoiceTemplateId,
      params.paidAmount
    );

    const invoice = await tx.salesInvoice.create({
      data: {
        invoiceNo,
        fy,
        sourceType: "MECHANIC",
        ticketId: ticket.id,
        warehouseId: ticket.warehouseId,
        invoiceTemplateId: payment.invoiceTemplateId,
        paymentTerms: payment.paymentTerms,
        paidAmount: payment.paidAmount,
        balanceDue: payment.balanceDue,
        templateNotes: payment.templateNotes,
        customerName: ticket.customerName,
        customerGstin: ticket.customerGstin,
        placeOfSupplyStateCode: placeOfSupply,
        subtotal,
        cgstAmount: cgstTotal,
        sgstAmount: sgstTotal,
        igstAmount: igstTotal,
        roundOff,
        totalAmount: roundedGrand,
        finalizedById: params.actorId,
        lines: { create: invoiceLinesInput },
      },
      include: {
        warehouse: true,
        lines: { include: { product: true, boxBatch: true } },
      },
    });

    await tx.mechanicCustodyItem.updateMany({
      where: {
        id: { in: requests.map((r) => r.custodyItemId) },
      },
      data: { invoiceId: invoice.id, invoiceNumber: invoice.invoiceNo },
    });

    await tx.billingConfirmationRequest.updateMany({
      where: { id: { in: params.billingRequestIds } },
      data: {
        status: "INVOICED",
        salesInvoiceId: invoice.id,
        reviewedById: params.actorId,
        reviewedAt: new Date(),
      },
    });

    const allTicketCustody = await tx.mechanicCustodyItem.findMany({
      where: { ticketId: ticket.id },
    });
    const pendingCount = allTicketCustody.reduce(
      (s, c) => s + (c.qtyIssued - c.qtyReturned - c.qtySold - c.qtyDamaged),
      0
    );
    await tx.serviceTicket.update({
      where: { id: ticket.id },
      data:
        pendingCount === 0
          ? { status: "CLOSED", closedAt: new Date() }
          : { status: "PENDING_RECONCILIATION" },
    });

    return invoice;
  });

  const pdfResult = await safePersistInvoicePdf(invoiceRecord.id, params.actorId);
  await invalidateInventoryCaches();
  await Promise.all(Array.from(touchedBarcodes).map((b) => invalidateInventoryCaches(b)));
  void processMedusaOutbox();

  return {
    ...invoiceRecord,
    pdfStorageKey: pdfResult.storageKey,
    privateFileId: pdfResult.privateFile?.id ?? null,
    pdfError: pdfResult.pdfError,
  };
}

/**
 * Direct Office Mechanic Custody Invoice (Phone-Call Flow without mobile BillingConfirmationRequest).
 * Atomically transitions selected MechanicCustodyItem quantities from RESERVED_MECHANIC -> SOLD.
 */
export async function finalizeDirectCustodySalesInvoice(params: {
  items: Array<{ custodyItemId: string; qtyUsed: number }>;
  invoiceTemplateId?: string;
  paidAmount?: number;
  actorId: string;
}) {
  if (params.items.length === 0) {
    throw new ValidationError("Select at least one custody item to invoice");
  }

  const mergedMap = new Map<string, number>();
  for (const item of params.items) {
    if (!Number.isInteger(item.qtyUsed) || item.qtyUsed < 1) {
      throw new ValidationError("Invoiced quantity must be at least 1");
    }
    mergedMap.set(
      item.custodyItemId,
      (mergedMap.get(item.custodyItemId) ?? 0) + item.qtyUsed
    );
  }
  const normalizedItems = Array.from(mergedMap.entries()).map(
    ([custodyItemId, qtyUsed]) => ({ custodyItemId, qtyUsed })
  );

  const touchedBarcodes = new Set<string>();
  const invoiceRecord = await prisma.$transaction(async (tx) => {
    const sortedIds = normalizedItems.map((i) => i.custodyItemId).sort();
    for (const cId of sortedIds) {
      await tx.$queryRaw`SELECT id FROM "MechanicCustodyItem" WHERE id = ${cId} FOR UPDATE`;
    }

    const custodyRows = await tx.mechanicCustodyItem.findMany({
      where: { id: { in: sortedIds } },
      include: {
        ticket: { include: { warehouse: true } },
        product: true,
        boxBatch: true,
        billingRequests: { where: { status: "PENDING" } },
      },
    });

    if (custodyRows.length !== sortedIds.length) {
      throw new NotFoundError("One or more mechanic custody items not found");
    }

    const ticketIds = new Set(custodyRows.map((c) => c.ticketId));
    if (ticketIds.size !== 1) {
      throw new ValidationError(
        "All items in one GST invoice must belong to the same Service Ticket"
      );
    }

    const custodyById = new Map(custodyRows.map((c) => [c.id, c]));
    const ticket = custodyRows[0].ticket;
    const supplierState = ticket.warehouse.stateCode || "24";
    const placeOfSupply = ticket.customerStateCode || supplierState;
    const fy = getIndianFinancialYear();
    const invoiceNo = await nextInvoiceNumber(tx, fy);

    let subtotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let igstTotal = 0;
    const invoiceLinesInput: Prisma.SalesInvoiceLineCreateWithoutSalesInvoiceInput[] =
      [];

    for (const reqItem of normalizedItems) {
      const custody = custodyById.get(reqItem.custodyItemId)!;
      touchedBarcodes.add(custody.boxBatch.barcode);

      const pending =
        custody.qtyIssued -
        custody.qtyReturned -
        custody.qtySold -
        custody.qtyDamaged;
      const pendingPortalBilling = custody.billingRequests.reduce(
        (s, b) => s + b.qtyUsed,
        0
      );

      if (reqItem.qtyUsed > pending - pendingPortalBilling) {
        throw new ConflictError(
          pendingPortalBilling > 0
            ? `Only ${
                pending - pendingPortalBilling
              } unqueued unit(s) available (${pendingPortalBilling} pending in Mechanic Billing Queue)`
            : `Invoiced qty (${reqItem.qtyUsed}) exceeds pending custody balance (${pending})`
        );
      }

      const updatedBox = await tx.boxBatch.updateMany({
        where: {
          id: custody.boxBatchId,
          reservedMechanicQty: { gte: reqItem.qtyUsed },
        },
        data: {
          reservedMechanicQty: { decrement: reqItem.qtyUsed },
          soldQty: { increment: reqItem.qtyUsed },
        },
      });
      if (updatedBox.count !== 1) {
        throw new ConflictError(
          `Concurrent stock update on box ${custody.boxBatch.barcode}`
        );
      }

      let box = await tx.boxBatch.findUniqueOrThrow({
        where: { id: custody.boxBatchId },
      });
      if (
        box.availableQty === 0 &&
        box.reservedMechanicQty === 0 &&
        box.reservedOrderQty === 0 &&
        box.inTransitQty === 0
      ) {
        box = await tx.boxBatch.update({
          where: { id: box.id },
          data: { status: "EMPTY" },
        });
      }
      assertBoxAccountingInvariant(box);

      const updatedCustody = await tx.mechanicCustodyItem.update({
        where: { id: custody.id },
        data: {
          qtySold: { increment: reqItem.qtyUsed },
          invoiceNumber: invoiceNo,
        },
      });

      const newPending =
        updatedCustody.qtyIssued -
        updatedCustody.qtyReturned -
        updatedCustody.qtySold -
        updatedCustody.qtyDamaged;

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
          boxBatchId: box.id,
          warehouseId: ticket.warehouseId,
          productId: custody.productId,
          movementType: "SALE",
          qtyDelta: 0,
          availableAfter: box.availableQty,
          referenceType: "SALES_INVOICE",
          referenceId: invoiceNo,
          actorId: params.actorId,
          note: `Direct office mechanic invoice ${ticket.ticketNo} (${invoiceNo})`,
        },
      });

      const tax = calculateGstLinePaise({
        qty: reqItem.qtyUsed,
        unitPriceRupees: Number(custody.product.unitPrice),
        gstRatePercent: Number(custody.product.gstRate),
        supplierStateCode: supplierState,
        placeOfSupplyStateCode: placeOfSupply,
      });

      subtotal += tax.taxableValue;
      cgstTotal += tax.cgstAmount;
      sgstTotal += tax.sgstAmount;
      igstTotal += tax.igstAmount;

      invoiceLinesInput.push({
        product: { connect: { id: custody.productId } },
        boxBatch: { connect: { id: box.id } },
        hsn: custody.product.hsn,
        description: `${custody.product.title} (${custody.product.sku})`,
        qty: reqItem.qtyUsed,
        unitPrice: Number(custody.product.unitPrice),
        taxableValue: tax.taxableValue,
        gstRate: Number(custody.product.gstRate),
        cgstAmount: tax.cgstAmount,
        sgstAmount: tax.sgstAmount,
        igstAmount: tax.igstAmount,
        lineTotal: tax.lineTotal,
      });
    }

    const rawGrand = subtotal + cgstTotal + sgstTotal + igstTotal;
    const roundedGrand = Math.round(rawGrand);
    const roundOff = Number((roundedGrand - rawGrand).toFixed(2));
    const payment = await resolveTemplatePayment(
      tx,
      roundedGrand,
      params.invoiceTemplateId,
      params.paidAmount
    );

    const invoice = await tx.salesInvoice.create({
      data: {
        invoiceNo,
        fy,
        sourceType: "MECHANIC",
        ticketId: ticket.id,
        warehouseId: ticket.warehouseId,
        invoiceTemplateId: payment.invoiceTemplateId,
        paymentTerms: payment.paymentTerms,
        paidAmount: payment.paidAmount,
        balanceDue: payment.balanceDue,
        templateNotes: payment.templateNotes,
        customerName: ticket.customerName,
        customerGstin: ticket.customerGstin,
        placeOfSupplyStateCode: placeOfSupply,
        subtotal,
        cgstAmount: cgstTotal,
        sgstAmount: sgstTotal,
        igstAmount: igstTotal,
        roundOff,
        totalAmount: roundedGrand,
        finalizedById: params.actorId,
        lines: { create: invoiceLinesInput },
      },
      include: {
        warehouse: true,
        lines: { include: { product: true, boxBatch: true } },
      },
    });

    await tx.mechanicCustodyItem.updateMany({
      where: { id: { in: sortedIds } },
      data: { invoiceId: invoice.id, invoiceNumber: invoice.invoiceNo },
    });

    const allTicketCustody = await tx.mechanicCustodyItem.findMany({
      where: { ticketId: ticket.id },
    });
    const pendingCount = allTicketCustody.reduce(
      (s, c) => s + (c.qtyIssued - c.qtyReturned - c.qtySold - c.qtyDamaged),
      0
    );
    await tx.serviceTicket.update({
      where: { id: ticket.id },
      data:
        pendingCount === 0
          ? { status: "CLOSED", closedAt: new Date() }
          : { status: "PENDING_RECONCILIATION" },
    });

    return invoice;
  });

  const pdfResult = await safePersistInvoicePdf(invoiceRecord.id, params.actorId);
  await invalidateInventoryCaches();
  await Promise.all(
    Array.from(touchedBarcodes).map((b) => invalidateInventoryCaches(b))
  );
  void processMedusaOutbox();

  return {
    ...invoiceRecord,
    pdfStorageKey: pdfResult.storageKey,
    privateFileId: pdfResult.privateFile?.id ?? null,
    pdfError: pdfResult.pdfError,
  };
}

async function safePersistInvoicePdf(invoiceId: string, actorId: string) {
  try {
    const res = await persistPrivateInvoicePdf(invoiceId, actorId);
    return {
      storageKey: res.storageKey,
      privateFile: res.privateFile,
      pdfError: false,
    };
  } catch (err) {
    console.error("[PDF_PERSIST_WARN]", invoiceId, err);
    return {
      storageKey: null,
      privateFile: null,
      pdfError: true,
    };
  }
}

export async function persistPrivateInvoicePdf(
  invoiceId: string,
  actorId: string
) {
  const invoice = await prisma.salesInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: {
      warehouse: true,
      salesOrder: true,
      ticket: true,
      lines: { include: { product: true } },
    },
  });
  const config = await prisma.systemConfig.findUnique({ where: { id: "default" } });

  const pdfBuffer = await generateGstInvoicePdfBuffer({
    invoiceNo: invoice.invoiceNo,
    date: invoice.finalizedAt.toISOString().slice(0, 10),
    supplierName: config?.companyName ?? "Lisco Systems Pvt. Ltd.",
    supplierGstin: invoice.warehouse.gstin || config?.companyGstin || "24AABCL1234F1Z5",
    supplierAddress:
      invoice.warehouse.address ||
      config?.companyAddress ||
      "GIDC Electronics Estate, Ahmedabad, Gujarat",
    supplierStateCode: invoice.warehouse.stateCode || "24",
    customerName: invoice.customerName,
    customerGstin: invoice.customerGstin || "URP (Unregistered)",
    placeOfSupplyStateCode: invoice.placeOfSupplyStateCode,
    sourceLabel:
      invoice.sourceType === "ORDER"
        ? `Order ${invoice.salesOrder?.orderNumber ?? ""} • ${
            invoice.salesOrder?.courierName ?? ""
          } (${invoice.salesOrder?.trackingNumber ?? ""})`
        : `Service Ticket ${invoice.ticket?.ticketNo ?? ""}`,
    lines: invoice.lines.map((l) => ({
      description: l.description,
      hsn: l.hsn,
      qty: l.qty,
      uom: l.product.uom,
      unitPrice: Number(l.unitPrice),
      taxableValue: Number(l.taxableValue),
      gstRate: Number(l.gstRate),
      cgstAmount: Number(l.cgstAmount),
      sgstAmount: Number(l.sgstAmount),
      igstAmount: Number(l.igstAmount),
      lineTotal: Number(l.lineTotal),
    })),
    subtotal: Number(invoice.subtotal),
    cgstAmount: Number(invoice.cgstAmount),
    sgstAmount: Number(invoice.sgstAmount),
    igstAmount: Number(invoice.igstAmount),
    roundOff: Number(invoice.roundOff),
    totalAmount: Number(invoice.totalAmount),
    paymentTerms: invoice.paymentTerms,
    paidAmount:
      invoice.paidAmount !== null ? Number(invoice.paidAmount) : undefined,
    balanceDue:
      invoice.balanceDue !== null ? Number(invoice.balanceDue) : undefined,
    templateNotes: invoice.templateNotes,
  });

  const storageDir = path.join(process.cwd(), "storage", "invoices");
  await fs.mkdir(storageDir, { recursive: true });
  const safeName = `${invoice.id}.pdf`;
  const storageKey = path.join("invoices", safeName);
  await fs.writeFile(path.join(process.cwd(), "storage", storageKey), pdfBuffer);

  await prisma.salesInvoice.update({
    where: { id: invoice.id },
    data: { pdfStorageKey: storageKey },
  });

  const fileName = `${invoice.invoiceNo.replace(/\//g, "-")}.pdf`;
  const privateFile = await prisma.privateFile.upsert({
    where: { storageKey },
    create: {
      fileType: "INVOICE_PDF",
      storageKey,
      fileName,
      mimeType: "application/pdf",
      invoiceId: invoice.id,
      createdById: actorId,
    },
    update: {
      fileName,
      mimeType: "application/pdf",
      invoiceId: invoice.id,
    },
  });

  return { storageKey, privateFile };
}
