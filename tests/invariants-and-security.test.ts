import { describe, expect, it, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/db";
import {
  captureDbBaseline,
  restoreDbBaseline,
  type DbBaseline,
} from "./test-cleanup";
import { signMedusaHmac } from "@/lib/crypto";
import { signSessionToken } from "@/lib/session";
import {
  assertBoxAccountingInvariant,
  bulkIntakeBoxes,
  markBoxDamaged,
  scanBoxByBarcode,
} from "@/services/inventory.service";
import {
  initiateWarehouseTransfer,
  receiveWarehouseTransfer,
} from "@/services/transfer.service";
import {
  decideAndIssuePartRequest,
  reconcileMechanicCustodyItem,
  submitBillingConfirmationRequest,
  submitMechanicPartRequest,
} from "@/services/mechanic.service";
import {
  cancelSalesOrderLock,
  createAndLockSalesOrder,
  packOrderWithTracking,
} from "@/services/order.service";
import {
  finalizeMechanicSalesInvoice,
  finalizeOrderSalesInvoice,
} from "@/services/invoice.service";
import {
  computeSellableQty,
  handleInboundMedusaWebhook,
  processMedusaOutbox,
} from "@/services/medusa.service";
import { generateBoxStickerGraphics } from "@/services/pdf.service";

describe("Lisco CRM — Business Invariants, Concurrency, Barcodes & Medusa Sync", () => {
  let adminId: string;
  let mechSanjuId: string;
  let mechRameshId: string;
  let whAmdId: string;
  let whSrtId: string;
  let productInkId: string;
  let productFuserId: string;
  let baseline: DbBaseline;

  beforeAll(async () => {
    baseline = await captureDbBaseline(prisma);
    const [admin, sanju, ramesh, amd, srt, ink, fuser] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { email: "admin@lisco.in" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "sanju@lisco.in" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "ramesh@lisco.in" } }),
      prisma.warehouse.findUniqueOrThrow({ where: { code: "WH-AMD" } }),
      prisma.warehouse.findUniqueOrThrow({ where: { code: "WH-SRT" } }),
      prisma.product.findUniqueOrThrow({ where: { sku: "KNC-INK-C1L" } }),
      prisma.product.findUniqueOrThrow({ where: { sku: "PRT-FUSER-X9" } }),
    ]);
    adminId = admin.id;
    mechSanjuId = sanju.id;
    mechRameshId = ramesh.id;
    whAmdId = amd.id;
    whSrtId = srt.id;
    productInkId = ink.id;
    productFuserId = fuser.id;
  });

  afterAll(async () => {
    await processMedusaOutbox(50).catch(() => {});
    await restoreDbBaseline(prisma, baseline);
    await prisma.$disconnect();
  });

  it("1. Enforces BoxBatch accounting invariant across Intake, Scan, Transfer, Damage & Order Cancel", async () => {
    const boxes = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productInkId,
      boxCount: 2,
      qtyPerBox: 10,
      lotNo: "TEST-LOT-01",
      actorId: adminId,
    });
    expect(boxes).toHaveLength(2);
    const [box1, box2] = boxes;

    // Sticker generation: 1 Code 128 + QR per box, encoding ONLY BX-... (never qty)
    const graphic = await generateBoxStickerGraphics(box1.barcode);
    expect(graphic.barcode).toBe(box1.barcode);
    expect(graphic.code128DataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(graphic.qrSvg).toContain("<svg");
    expect(graphic.qrSvg).not.toContain("qty");

    // Partial split transfer (4 units from box1 -> WH-SRT)
    const transfer = await initiateWarehouseTransfer({
      fromWarehouseId: whAmdId,
      toWarehouseId: whSrtId,
      boxId: box1.id,
      qty: 4,
      actorId: adminId,
    });
    expect(transfer.status).toBe("IN_TRANSIT");
    expect(transfer.isPartial).toBe(true);

    // While IN_TRANSIT, those 4 units must NOT be in sellable qty at either WH
    const dossier1 = await scanBoxByBarcode(box1.barcode);
    assertBoxAccountingInvariant(dossier1);
    expect(dossier1.availableQty).toBe(6);

    // Receive at WH-SRT
    const received = await receiveWarehouseTransfer({
      transferId: transfer.id,
      actorId: adminId,
    });
    expect(received.status).toBe("RECEIVED");
    const transitDossier = await scanBoxByBarcode(transfer.transitBox.barcode);
    assertBoxAccountingInvariant(transitDossier);
    expect(transitDossier.availableQty).toBe(4);
    expect(transitDossier.warehouseId).toBe(whSrtId);

    // Damage 1 unit on box2
    const damagedBox2 = await markBoxDamaged({
      boxId: box2.id,
      qty: 1,
      reason: "Test leak",
      actorId: adminId,
      idempotencyKey: `test-dmg-${Date.now()}`,
    });
    assertBoxAccountingInvariant(damagedBox2);
    expect(damagedBox2.damagedQty).toBe(1);
    expect(damagedBox2.availableQty).toBe(9);

    // Order lock + cancel release
    const order = await createAndLockSalesOrder({
      medusaOrderId: `med_test_cancel_${Date.now()}`,
      orderNumber: `ORD-TEST-${Date.now().toString().slice(-5)}`,
      warehouseId: whSrtId,
      customerName: "Cancel Test Co",
      shippingAddress: "Surat",
      items: [{ productId: productInkId, qty: 2 }],
      actorId: adminId,
    });
    expect(order.status).toBe("RESERVED");

    await cancelSalesOrderLock({ salesOrderId: order.id, actorId: adminId });
    const afterCancel = await scanBoxByBarcode(transfer.transitBox.barcode);
    assertBoxAccountingInvariant(afterCancel);
  });

  it("2. Rejects negative stock under concurrent simultaneous deductions (Concurrency Race Test)", async () => {
    const [raceBox] = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productFuserId,
      boxCount: 1,
      qtyPerBox: 2,
      actorId: adminId,
    });

    // Fire 5 parallel deductions of 1 unit each for a box with only 2 units
    const attempts = await Promise.allSettled(
      Array.from({ length: 5 }).map((_, idx) =>
        markBoxDamaged({
          boxId: raceBox.id,
          qty: 1,
          reason: `Concurrent race ${idx}`,
          actorId: adminId,
        })
      )
    );

    const fulfilled = attempts.filter((a) => a.status === "fulfilled");
    const rejected = attempts.filter((a) => a.status === "rejected");

    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(3);

    const finalBox = await prisma.boxBatch.findUniqueOrThrow({
      where: { id: raceBox.id },
    });
    assertBoxAccountingInvariant(finalBox);
    expect(finalBox.availableQty).toBe(0);
    expect(finalBox.damagedQty).toBe(2);
    expect(finalBox.status).toBe("EMPTY");
  });

  it("3. Enforces Single SalesInvoice Gatekeeper & Zero-Trust Mechanic lifecycle", async () => {
    const [box] = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productFuserId,
      boxCount: 1,
      qtyPerBox: 5,
      actorId: adminId,
    });

    const ticket = await prisma.serviceTicket.create({
      data: {
        ticketNo: `TKT-TST-${Date.now().toString().slice(-5)}`,
        customerName: "Test Printer Client",
        customerPhone: "9998887776",
        customerAddress: "Ahmedabad",
        customerStateCode: "24",
        printerModel: "Konica C4070",
        issueSummary: "Fuser issue",
        mechanicId: mechSanjuId,
        warehouseId: whAmdId,
        status: "OPEN",
      },
    });

    // Another mechanic (Ramesh) CANNOT submit part request on Sanju's ticket
    await expect(
      submitMechanicPartRequest({
        ticketId: ticket.id,
        mechanicId: mechRameshId,
        productId: productFuserId,
        requestedQty: 1,
      })
    ).rejects.toThrow();

    // Sanju submits request -> 0% stock impact
    const partReq = await submitMechanicPartRequest({
      ticketId: ticket.id,
      mechanicId: mechSanjuId,
      productId: productFuserId,
      requestedQty: 4,
    });
    const checkBeforeIssue = await scanBoxByBarcode(box.barcode);
    expect(checkBeforeIssue.availableQty).toBe(5);
    expect(checkBeforeIssue.reservedMechanicQty).toBe(0);

    // Admin cuts qty 4 -> 3 and scans physical box to issue
    const issued = await decideAndIssuePartRequest({
      requestId: partReq.id,
      action: "APPROVE_AND_ISSUE",
      approvedQty: 3,
      boxId: box.id,
      actorId: adminId,
    });
    if (!("custodyItem" in issued)) {
      throw new Error("Expected custodyItem from APPROVE_AND_ISSUE");
    }
    const checkAfterIssue = await scanBoxByBarcode(box.barcode);
    expect(checkAfterIssue.availableQty).toBe(2);
    expect(checkAfterIssue.reservedMechanicQty).toBe(3);
    assertBoxAccountingInvariant(checkAfterIssue);

    // Mechanic submits BillingConfirmationRequest for 1 used unit -> still RESERVED (0% SOLD)
    const billingReq = await submitBillingConfirmationRequest({
      mechanicId: mechSanjuId,
      custodyItemId: issued.custodyItem.id,
      qtyUsed: 1,
      notes: "Installed 1 fuser",
    });
    const checkBeforeInvoice = await scanBoxByBarcode(box.barcode);
    expect(checkBeforeInvoice.soldQty).toBe(0);

    // Admin finalizes GST SalesInvoice -> transitions 1 unit RESERVED_MECHANIC -> SOLD + writes private PDF
    const invoice = await finalizeMechanicSalesInvoice({
      billingRequestIds: [billingReq.id],
      actorId: adminId,
    });
    expect(invoice.invoiceNo).toMatch(/^INV\/\d{2}-\d{2}\/\d{4}$/);
    expect(invoice.pdfStorageKey).toBeTruthy();

    const pdfPath = path.join(process.cwd(), "storage", invoice.pdfStorageKey!);
    expect(fs.existsSync(pdfPath)).toBe(true);

    // Verify public/ contains zero private PDFs
    const publicFiles = fs.readdirSync(path.join(process.cwd(), "public"));
    expect(publicFiles.some((f) => f.endsWith(".pdf"))).toBe(false);

    // Reconcile 1 unused (scan return -> AVAILABLE) and 1 damaged (Penalty ₹18000)
    await reconcileMechanicCustodyItem({
      custodyItemId: issued.custodyItem.id,
      action: "RETURN_UNUSED",
      qty: 1,
      scanBarcode: box.barcode,
      actorId: adminId,
    });
    const finalReconcile = await reconcileMechanicCustodyItem({
      custodyItemId: issued.custodyItem.id,
      action: "MARK_DAMAGED",
      qty: 1,
      penaltyAmount: 18000,
      damageNote: "Dropped on site",
      actorId: adminId,
    });

    expect(finalReconcile.ticketPendingCount).toBe(0);
    const closedTicket = await prisma.serviceTicket.findUniqueOrThrow({
      where: { id: ticket.id },
    });
    expect(closedTicket.status).toBe("CLOSED");

    const finalBox = await scanBoxByBarcode(box.barcode);
    assertBoxAccountingInvariant(finalBox);
    expect(finalBox.availableQty).toBe(3); // 2 untouched + 1 returned
    expect(finalBox.reservedMechanicQty).toBe(0);
    expect(finalBox.soldQty).toBe(1);
    expect(finalBox.damagedQty).toBe(1);
  });

  it("4. Blocks Order SalesInvoice without mandatory Courier + Tracking, then transitions to SOLD when provided", async () => {
    const [box] = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productFuserId,
      boxCount: 1,
      qtyPerBox: 2,
      actorId: adminId,
    });

    const order = await createAndLockSalesOrder({
      medusaOrderId: `med_ord_gate_${Date.now()}`,
      orderNumber: `ORD-GATE-${Date.now().toString().slice(-5)}`,
      warehouseId: whAmdId,
      customerName: "Gatekeeper Customer",
      shippingAddress: "Ahmedabad",
      items: [{ productId: productFuserId, qty: 2 }],
      actorId: adminId,
    });

    // Must fail without courierName & trackingNumber
    await expect(
      finalizeOrderSalesInvoice({
        salesOrderId: order.id,
        courierName: "",
        trackingNumber: "",
        actorId: adminId,
      })
    ).rejects.toThrow();

    await packOrderWithTracking({
      salesOrderId: order.id,
      courierName: "BlueDart",
      trackingNumber: "BD-998877",
      scannedBoxes: [{ barcode: box.barcode, qty: 2 }],
      actorId: adminId,
    });

    const invoice = await finalizeOrderSalesInvoice({
      salesOrderId: order.id,
      actorId: adminId,
    });
    expect(invoice.sourceType).toBe("ORDER");

    const soldBox = await scanBoxByBarcode(box.barcode);
    assertBoxAccountingInvariant(soldBox);
    expect(soldBox.soldQty).toBe(2);
    expect(soldBox.reservedOrderQty).toBe(0);
  });

  it("5. Handles Medusa Webhook syncHash anti-loop & 503 Outage Retry Resilience", async () => {
    const secret = process.env.MEDUSA_WEBHOOK_SECRET || "lisco-medusa-webhook-secret-key";
    const webhookBody = JSON.stringify({
      event: "product.updated",
      data: {
        id: "med_prod_knc_c1l",
        sku: "KNC-INK-C1L",
        title: "Konica Cyan Ink (1L)",
        hsn: "32151990",
        gstRate: 18,
        unitPrice: 4500,
      },
    });
    const sig = signMedusaHmac(webhookBody, secret);

    const first = await handleInboundMedusaWebhook(webhookBody, sig);
    const second = await handleInboundMedusaWebhook(webhookBody, sig);
    expect(second.skipped).toBe(true);
    expect(first).toBeDefined();

    // Simulate Medusa 503 outage during intake
    process.env.MEDUSA_SIMULATE_503 = "true";
    const [outageBox] = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productInkId,
      boxCount: 1,
      qtyPerBox: 5,
      actorId: adminId,
    });
    expect(outageBox.availableQty).toBe(5);

    const retryingResults = await processMedusaOutbox(10);
    expect(retryingResults.some((r) => r.status === "RETRYING")).toBe(true);

    // Clear simulated outage and force retry -> SYNCED with exact Sellable Qty
    delete process.env.MEDUSA_SIMULATE_503;
    await prisma.medusaSyncLog.updateMany({
      where: { status: "RETRYING" },
      data: { nextRetryAt: new Date(Date.now() - 1000) },
    });
    const recovered = await processMedusaOutbox(20);
    expect(recovered.some((r) => r.status === "SYNCED")).toBe(true);

    // Sellable qty must strictly equal sum(availableQty)
    const sellable = await computeSellableQty(prisma, productInkId, whAmdId);
    const sumAvail = await prisma.boxBatch.aggregate({
      where: { productId: productInkId, warehouseId: whAmdId, status: "ACTIVE" },
      _sum: { availableQty: true },
    });
    expect(sellable).toBe(sumAvail._sum.availableQty ?? 0);

    // Token helper sanity check
    const mechToken = await signSessionToken({
      userId: mechSanjuId,
      email: "sanju@lisco.in",
      name: "Sanju",
      role: "MECHANIC",
    });
    expect(mechToken.split(".")).toHaveLength(3);
  });
});
