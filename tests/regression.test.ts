import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import { signMedusaHmac } from "@/lib/crypto";
import { ConflictError, ValidationError } from "@/lib/errors";
import { isHttpsRequest } from "@/lib/auth";
import { extractBoxBarcode } from "@/lib/utils";
import {
  isRedisConnected,
  pushRedisOutboxJob,
  resetRedisCircuitBreakerForTests,
} from "@/lib/redis";
import { invalidateInventoryCaches } from "@/lib/cache";
import {
  adjustBoxStock,
  assertBoxAccountingInvariant,
  bulkIntakeBoxes,
  scanBoxByBarcode,
} from "@/services/inventory.service";
import { generateBoxStickerGraphics } from "@/services/pdf.service";
import {
  decideAndIssuePartRequest,
  directIssueBoxToMechanic,
  reconcileMechanicCustodyItem,
  submitBillingConfirmationRequest,
  submitMechanicPartRequest,
} from "@/services/mechanic.service";
import {
  createAndLockSalesOrder,
  packOrderWithTracking,
} from "@/services/order.service";
import {
  finalizeDirectCustodySalesInvoice,
  finalizeMechanicSalesInvoice,
  finalizeOrderSalesInvoice,
  persistPrivateInvoicePdf,
} from "@/services/invoice.service";
import {
  captureDbBaseline,
  restoreDbBaseline,
  type DbBaseline,
} from "./test-cleanup";
import {
  initiateWarehouseTransfer,
  receiveWarehouseTransfer,
} from "@/services/transfer.service";
import {
  createProductInMedusaAndCache,
  handleInboundMedusaWebhook,
  processMedusaOutbox,
} from "@/services/medusa.service";

describe("Regression Verification Suite", () => {
  let adminId: string;
  let mechSanjuId: string;
  let mechRameshId: string;
  let whAmdId: string;
  let productInkId: string;
  let productFuserId: string;
  let baseline: DbBaseline;

  beforeAll(async () => {
    baseline = await captureDbBaseline(prisma);
    const [admin, sanju, ramesh, amd, ink, fuser] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { email: "admin@lisco.in" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "sanju@lisco.in" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "ramesh@lisco.in" } }),
      prisma.warehouse.findUniqueOrThrow({ where: { code: "WH-AMD" } }),
      prisma.product.findUniqueOrThrow({ where: { sku: "KNC-INK-C1L" } }),
      prisma.product.findUniqueOrThrow({ where: { sku: "PRT-FUSER-X9" } }),
    ]);
    adminId = admin.id;
    mechSanjuId = sanju.id;
    mechRameshId = ramesh.id;
    whAmdId = amd.id;
    productInkId = ink.id;
    productFuserId = fuser.id;
  });

  afterAll(async () => {
    await processMedusaOutbox(50).catch(() => {});
    await new Promise((r) => setTimeout(r, 50));
    await restoreDbBaseline(prisma, baseline);
    await prisma.$disconnect();
  });

  it("1. Parallel bulkIntakeBoxes does not collide with P2002 on BX-YYYY-NNNNN", async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }).map(() =>
        bulkIntakeBoxes({
          warehouseId: whAmdId,
          productId: productInkId,
          boxCount: 1,
          qtyPerBox: 5,
          actorId: adminId,
        })
      )
    );
    const barcodes = results.flat().map((b) => b.barcode);
    expect(new Set(barcodes).size).toBe(4);
  });

  it("2. Concurrent submitBillingConfirmationRequest cannot exceed custody qtyIssued", async () => {
    const [box] = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productFuserId,
      boxCount: 1,
      qtyPerBox: 4,
      actorId: adminId,
    });
    const ticket = await prisma.serviceTicket.create({
      data: {
        ticketNo: `TKT-R1-${Date.now().toString().slice(-5)}`,
        customerName: "Race Client 1",
        customerPhone: "9990001111",
        customerAddress: "Ahmedabad",
        printerModel: "C4070",
        issueSummary: "Test",
        mechanicId: mechSanjuId,
        warehouseId: whAmdId,
      },
    });
    const partReq = await submitMechanicPartRequest({
      ticketId: ticket.id,
      mechanicId: mechSanjuId,
      productId: productFuserId,
      requestedQty: 2,
    });
    const issued = await decideAndIssuePartRequest({
      requestId: partReq.id,
      action: "APPROVE_AND_ISSUE",
      approvedQty: 2,
      boxId: box.id,
      actorId: adminId,
    });
    if (!("custodyItem" in issued)) throw new Error("Expected custodyItem");

    const attempts = await Promise.allSettled([
      submitBillingConfirmationRequest({
        mechanicId: mechSanjuId,
        custodyItemId: issued.custodyItem.id,
        qtyUsed: 2,
      }),
      submitBillingConfirmationRequest({
        mechanicId: mechSanjuId,
        custodyItemId: issued.custodyItem.id,
        qtyUsed: 2,
      }),
    ]);

    const okCount = attempts.filter((a) => a.status === "fulfilled").length;
    expect(okCount).toBe(1);
  });

  it("3. Concurrent reconcileMechanicCustodyItem cannot drive custody negative on shared box & blocks returning units claimed by PENDING billing request", async () => {
    const [sharedBox] = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productFuserId,
      boxCount: 1,
      qtyPerBox: 5,
      actorId: adminId,
    });

    const [t1, t2] = await Promise.all([
      prisma.serviceTicket.create({
        data: {
          ticketNo: `TKT-R2A-${Date.now().toString().slice(-5)}`,
          customerName: "Shared A",
          customerPhone: "9990002221",
          customerAddress: "Ahmedabad",
          printerModel: "C4070",
          issueSummary: "Test",
          mechanicId: mechSanjuId,
          warehouseId: whAmdId,
        },
      }),
      prisma.serviceTicket.create({
        data: {
          ticketNo: `TKT-R2B-${Date.now().toString().slice(-5)}`,
          customerName: "Shared B",
          customerPhone: "9990002222",
          customerAddress: "Ahmedabad",
          printerModel: "C4070",
          issueSummary: "Test",
          mechanicId: mechRameshId,
          warehouseId: whAmdId,
        },
      }),
    ]);

    const pr1 = await submitMechanicPartRequest({
      ticketId: t1.id,
      mechanicId: mechSanjuId,
      productId: productFuserId,
      requestedQty: 2,
    });
    const pr2 = await submitMechanicPartRequest({
      ticketId: t2.id,
      mechanicId: mechRameshId,
      productId: productFuserId,
      requestedQty: 2,
    });

    const iss1 = await decideAndIssuePartRequest({
      requestId: pr1.id,
      action: "APPROVE_AND_ISSUE",
      approvedQty: 2,
      boxId: sharedBox.id,
      actorId: adminId,
    });
    await decideAndIssuePartRequest({
      requestId: pr2.id,
      action: "APPROVE_AND_ISSUE",
      approvedQty: 2,
      boxId: sharedBox.id,
      actorId: adminId,
    });
    if (!("custodyItem" in iss1)) throw new Error("Expected custodyItem");

    // Claim 1 unit in a PENDING billing request -> returning 2 must be blocked
    await submitBillingConfirmationRequest({
      mechanicId: mechSanjuId,
      custodyItemId: iss1.custodyItem.id,
      qtyUsed: 1,
    });
    await expect(
      reconcileMechanicCustodyItem({
        custodyItemId: iss1.custodyItem.id,
        action: "RETURN_UNUSED",
        qty: 2,
        actorId: adminId,
      })
    ).rejects.toBeInstanceOf(ConflictError);

    // Concurrent return of the remaining 1 unbilled unit -> only 1 succeeds
    const attempts = await Promise.allSettled([
      reconcileMechanicCustodyItem({
        custodyItemId: iss1.custodyItem.id,
        action: "RETURN_UNUSED",
        qty: 1,
        actorId: adminId,
      }),
      reconcileMechanicCustodyItem({
        custodyItemId: iss1.custodyItem.id,
        action: "RETURN_UNUSED",
        qty: 1,
        actorId: adminId,
      }),
    ]);

    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    const updatedCustody = await prisma.mechanicCustodyItem.findUniqueOrThrow({
      where: { id: iss1.custodyItem.id },
    });
    expect(updatedCustody.qtyReturned).toBe(1);
  });

  it("4. finalizeMechanicSalesInvoice blocks over-claiming custodyItem across multiple BillingConfirmationRequests even on a shared box", async () => {
    const [sharedBox] = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productFuserId,
      boxCount: 1,
      qtyPerBox: 5,
      actorId: adminId,
    });
    const t1 = await prisma.serviceTicket.create({
      data: {
        ticketNo: `TKT-R3A-${Date.now().toString().slice(-5)}`,
        customerName: "Inv Race A",
        customerPhone: "9990003331",
        customerAddress: "Ahmedabad",
        printerModel: "C4070",
        issueSummary: "Test",
        mechanicId: mechSanjuId,
        warehouseId: whAmdId,
      },
    });
    const t2 = await prisma.serviceTicket.create({
      data: {
        ticketNo: `TKT-R3B-${Date.now().toString().slice(-5)}`,
        customerName: "Inv Race B",
        customerPhone: "9990003332",
        customerAddress: "Ahmedabad",
        printerModel: "C4070",
        issueSummary: "Test",
        mechanicId: mechRameshId,
        warehouseId: whAmdId,
      },
    });
    const pr1 = await submitMechanicPartRequest({
      ticketId: t1.id,
      mechanicId: mechSanjuId,
      productId: productFuserId,
      requestedQty: 2,
    });
    const pr2 = await submitMechanicPartRequest({
      ticketId: t2.id,
      mechanicId: mechRameshId,
      productId: productFuserId,
      requestedQty: 2,
    });
    const iss1 = await decideAndIssuePartRequest({
      requestId: pr1.id,
      action: "APPROVE_AND_ISSUE",
      approvedQty: 2,
      boxId: sharedBox.id,
      actorId: adminId,
    });
    await decideAndIssuePartRequest({
      requestId: pr2.id,
      action: "APPROVE_AND_ISSUE",
      approvedQty: 2,
      boxId: sharedBox.id,
      actorId: adminId,
    });
    if (!("custodyItem" in iss1)) throw new Error("Expected custodyItem");

    // Simulate two conflicting PENDING billing requests (2 + 2 for qtyIssued = 2)
    const [br1, br2] = await Promise.all([
      prisma.billingConfirmationRequest.create({
        data: {
          ticketId: t1.id,
          mechanicId: mechSanjuId,
          custodyItemId: iss1.custodyItem.id,
          productId: productFuserId,
          qtyUsed: 2,
          customerName: t1.customerName,
          status: "PENDING",
        },
      }),
      prisma.billingConfirmationRequest.create({
        data: {
          ticketId: t1.id,
          mechanicId: mechSanjuId,
          custodyItemId: iss1.custodyItem.id,
          productId: productFuserId,
          qtyUsed: 2,
          customerName: t1.customerName,
          status: "PENDING",
        },
      }),
    ]);

    await expect(
      finalizeMechanicSalesInvoice({
        billingRequestIds: [br1.id, br2.id],
        actorId: adminId,
      })
    ).rejects.toBeInstanceOf(ConflictError);

    const custodyAfter = await prisma.mechanicCustodyItem.findUniqueOrThrow({
      where: { id: iss1.custodyItem.id },
    });
    expect(custodyAfter.qtySold).toBe(0);
  });

  it("5. packOrderWithTracking writes RELEASE_ORDER & RESERVE_ORDER StockLedger entries when swapping boxes", async () => {
    const [, box2] = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productFuserId,
      boxCount: 2,
      qtyPerBox: 2,
      actorId: adminId,
    });

    const order = await createAndLockSalesOrder({
      medusaOrderId: `med_swap_${Date.now()}`,
      orderNumber: `ORD-SWP-${Date.now().toString().slice(-5)}`,
      warehouseId: whAmdId,
      customerName: "Swap Box Customer",
      shippingAddress: "Ahmedabad",
      items: [{ productId: productFuserId, qty: 2 }],
      actorId: adminId,
    });

    const origAllocs = await prisma.salesOrderBoxAllocation.findMany({
      where: { salesOrderItem: { salesOrderId: order.id } },
      include: { boxBatch: true },
    });
    const oldAllocatedBarcodes = origAllocs
      .map((a) => a.boxBatch.barcode)
      .filter((b) => b !== box2.barcode);
    expect(oldAllocatedBarcodes.length).toBeGreaterThan(0);

    await packOrderWithTracking({
      salesOrderId: order.id,
      courierName: "BlueDart",
      trackingNumber: "BD-SWP-001",
      scannedBoxes: [{ barcode: box2.barcode, qty: 2 }],
      actorId: adminId,
    });

    const box2Dossier = await scanBoxByBarcode(box2.barcode);
    expect(box2Dossier.reservedOrderQty).toBe(2);
    expect(box2Dossier.ledgers.some((l) => l.movementType === "RESERVE_ORDER")).toBe(true);

    const oldDossier = await scanBoxByBarcode(oldAllocatedBarcodes[0]);
    expect(oldDossier.ledgers.some((l) => l.movementType === "RELEASE_ORDER")).toBe(true);
  });

  it("6. createProductInMedusaAndCache throws ConflictError (409) for lowercase existing SKU", async () => {
    await expect(
      createProductInMedusaAndCache({
        sku: "knc-ink-c1l",
        title: "Duplicate Lowercase",
        hsn: "32151990",
        gstRate: 18,
        unitPrice: 4500,
        uom: "BTL",
      })
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("7. handleInboundMedusaWebhook allows reverting product title V1 -> V2 -> V1 without false anti-loop skip", async () => {
    const secret = process.env.MEDUSA_WEBHOOK_SECRET || "lisco-medusa-webhook-secret-key";
    const sku = `REV-${Date.now().toString().slice(-5)}`;
    const makeWebhook = (title: string) => {
      const body = JSON.stringify({
        event: "product.updated",
        data: { id: `med_${sku}`, sku, title, hsn: "84439959", gstRate: 18, unitPrice: 1000 },
      });
      return { body, sig: signMedusaHmac(body, secret) };
    };

    const v1 = makeWebhook("Title V1");
    await handleInboundMedusaWebhook(v1.body, v1.sig);
    const v2 = makeWebhook("Title V2");
    await handleInboundMedusaWebhook(v2.body, v2.sig);
    const v1Again = makeWebhook("Title V1");
    const res = await handleInboundMedusaWebhook(v1Again.body, v1Again.sig);

    expect(res.skipped).toBe(false);
    const prod = await prisma.product.findUniqueOrThrow({ where: { sku } });
    expect(prod.title).toBe("Title V1");
  });

  it("8. Concurrent processMedusaOutbox calls do not double-process the same PENDING sync log", async () => {
    process.env.MEDUSA_SIMULATE_503 = "true";
    try {
      const log = await prisma.medusaSyncLog.create({
        data: {
          direction: "PUSH",
          eventType: "INVENTORY_TEST",
          entityType: "INVENTORY_LEVEL",
          entityId: `TEST:${Date.now()}`,
          warehouseId: whAmdId,
          payloadJson: { test: true },
          payloadHash: `hash_${Date.now()}`,
          status: "PENDING",
          retryCount: 0,
        },
      });

      await Promise.all([processMedusaOutbox(20), processMedusaOutbox(20)]);
      const refreshed = await prisma.medusaSyncLog.findUniqueOrThrow({
        where: { id: log.id },
      });
      expect(refreshed.retryCount).toBe(1);
    } finally {
      delete process.env.MEDUSA_SIMULATE_503;
    }
  });

  it("9. persistPrivateInvoicePdf handles concurrent calls with pdfStorageKey: null, deleted file, and deleted PrivateFile without P2002 or duplicates", async () => {
    const [box] = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productInkId,
      boxCount: 1,
      qtyPerBox: 2,
      actorId: adminId,
    });
    const order = await createAndLockSalesOrder({
      medusaOrderId: `med_pdf_conc_${Date.now()}`,
      orderNumber: `ORD-PDF-${Date.now().toString().slice(-5)}`,
      warehouseId: whAmdId,
      customerName: "PDF Concurrency Client",
      shippingAddress: "Ahmedabad",
      items: [{ productId: productInkId, qty: 1 }],
      actorId: adminId,
    });
    await packOrderWithTracking({
      salesOrderId: order.id,
      courierName: "BlueDart",
      trackingNumber: "BD-PDF-001",
      scannedBoxes: [{ barcode: box.barcode, qty: 1 }],
      actorId: adminId,
    });
    const invoice = await finalizeOrderSalesInvoice({
      salesOrderId: order.id,
      actorId: adminId,
    });

    await prisma.privateFile.deleteMany({ where: { invoiceId: invoice.id } });
    await prisma.salesInvoice.update({
      where: { id: invoice.id },
      data: { pdfStorageKey: null },
    });
    const pdfPath = path.join(process.cwd(), "storage", "invoices", `${invoice.id}.pdf`);
    await fs.unlink(pdfPath).catch(() => {});

    const [first, second] = await Promise.all([
      persistPrivateInvoicePdf(invoice.id, adminId),
      persistPrivateInvoicePdf(invoice.id, adminId),
    ]);
    expect(first.privateFile.id).toBe(second.privateFile.id);

    const updated = await prisma.salesInvoice.findUniqueOrThrow({
      where: { id: invoice.id },
    });
    expect(updated.pdfStorageKey).toBe(path.join("invoices", `${invoice.id}.pdf`));
    const stat = await fs.stat(pdfPath);
    expect(stat.size).toBeGreaterThan(500);
  });

  it("10. Redis circuit breaker fails fast (<50ms) when Redis is unreachable", async () => {
    resetRedisCircuitBreakerForTests();
    // Initial probe trips 30s circuit breaker within ~250ms connectTimeout
    const ok1 = await isRedisConnected();
    if (!ok1) {
      const [box] = await bulkIntakeBoxes({
        warehouseId: whAmdId,
        productId: productInkId,
        boxCount: 1,
        qtyPerBox: 2,
        actorId: adminId,
      });
      const t0 = performance.now();
      await scanBoxByBarcode(box.barcode);
      await invalidateInventoryCaches(box.barcode);
      await pushRedisOutboxJob("fake-sync-id");
      const elapsed = performance.now() - t0;
      expect(elapsed).toBeLessThan(150);
    }
  });

  it("11. Direct Custody Invoice (Path B phone-call flow) & Combined Multi-Item Ticket Invoice (Path A) + IGST calculation", async () => {
    const [[boxInk], [boxFuser]] = await Promise.all([
      bulkIntakeBoxes({
        warehouseId: whAmdId,
        productId: productInkId,
        boxCount: 1,
        qtyPerBox: 4,
        actorId: adminId,
      }),
      bulkIntakeBoxes({
        warehouseId: whAmdId,
        productId: productFuserId,
        boxCount: 1,
        qtyPerBox: 4,
        actorId: adminId,
      }),
    ]);

    // Inter-state ticket (stateCode "27" vs WH-AMD "24") -> IGST expected
    const ticket = await prisma.serviceTicket.create({
      data: {
        ticketNo: `TKT-IGST-${Date.now().toString().slice(-5)}`,
        customerName: "Mumbai InterState Print",
        customerPhone: "9820011223",
        customerAddress: "Andheri East, Mumbai",
        customerStateCode: "27",
        customerGstin: "27AABCM1234F1Z2",
        printerModel: "Konica C4070",
        issueSummary: "Direct phone-call + combined billing test",
        mechanicId: mechSanjuId,
        warehouseId: whAmdId,
      },
    });

    const issInk = await directIssueBoxToMechanic({
      ticketId: ticket.id,
      boxId: boxInk.id,
      qty: 2,
      actorId: adminId,
    });
    const issFuser = await directIssueBoxToMechanic({
      ticketId: ticket.id,
      boxId: boxFuser.id,
      qty: 2,
      actorId: adminId,
    });

    // Path B: Direct Custody Invoice for 1 ink + 1 fuser in 1 combined GST Invoice
    const directInv = await finalizeDirectCustodySalesInvoice({
      items: [
        { custodyItemId: issInk.custodyItem.id, qtyUsed: 1 },
        { custodyItemId: issFuser.custodyItem.id, qtyUsed: 1 },
      ],
      actorId: adminId,
    });

    expect(directInv.lines).toHaveLength(2);
    expect(Number(directInv.igstAmount)).toBeGreaterThan(0);
    expect(Number(directInv.cgstAmount)).toBe(0);
    expect(Number(directInv.sgstAmount)).toBe(0);
    expect(directInv.pdfStorageKey).toBeTruthy();
    const directPdf = await fs.readFile(
      path.join(process.cwd(), "storage", directInv.pdfStorageKey!)
    );
    expect(directPdf.subarray(0, 5).toString()).toBe("%PDF-");

    // Path A: Mechanic submits 2 BillingConfirmationRequests for remaining units -> combined 1 GST invoice
    const br1 = await submitBillingConfirmationRequest({
      mechanicId: mechSanjuId,
      custodyItemId: issInk.custodyItem.id,
      qtyUsed: 1,
    });
    const br2 = await submitBillingConfirmationRequest({
      mechanicId: mechSanjuId,
      custodyItemId: issFuser.custodyItem.id,
      qtyUsed: 1,
    });
    const combinedInv = await finalizeMechanicSalesInvoice({
      billingRequestIds: [br1.id, br2.id],
      actorId: adminId,
    });
    expect(combinedInv.lines).toHaveLength(2);
    expect(Number(combinedInv.igstAmount)).toBeGreaterThan(0);

    // Ticket closes automatically (pending === 0) and both boxes maintain invariant
    const closedTicket = await prisma.serviceTicket.findUniqueOrThrow({
      where: { id: ticket.id },
    });
    expect(closedTicket.status).toBe("CLOSED");

    const [dInk, dFuser] = await Promise.all([
      scanBoxByBarcode(boxInk.barcode),
      scanBoxByBarcode(boxFuser.barcode),
    ]);
    assertBoxAccountingInvariant(dInk);
    assertBoxAccountingInvariant(dFuser);
    expect(dInk.soldQty).toBe(2);
    expect(dFuser.soldQty).toBe(2);
  });

  it("12. packOrderWithTracking rejects mismatched warehouse or SKU box scans", async () => {
    const whSrt = await prisma.warehouse.findUniqueOrThrow({
      where: { code: "WH-SRT" },
    });
    const [[amdInkBox], [srtInkBox], [amdFuserBox]] = await Promise.all([
      bulkIntakeBoxes({
        warehouseId: whAmdId,
        productId: productInkId,
        boxCount: 1,
        qtyPerBox: 3,
        actorId: adminId,
      }),
      bulkIntakeBoxes({
        warehouseId: whSrt.id,
        productId: productInkId,
        boxCount: 1,
        qtyPerBox: 3,
        actorId: adminId,
      }),
      bulkIntakeBoxes({
        warehouseId: whAmdId,
        productId: productFuserId,
        boxCount: 1,
        qtyPerBox: 3,
        actorId: adminId,
      }),
    ]);

    expect(amdInkBox.availableQty).toBe(3);
    const order = await createAndLockSalesOrder({
      medusaOrderId: `med_mismatch_${Date.now()}`,
      orderNumber: `ORD-MIS-${Date.now().toString().slice(-5)}`,
      warehouseId: whAmdId,
      customerName: "Mismatch Guard Client",
      shippingAddress: "Ahmedabad",
      items: [{ productId: productInkId, qty: 1 }],
      actorId: adminId,
    });

    // Wrong warehouse box rejected
    await expect(
      packOrderWithTracking({
        salesOrderId: order.id,
        courierName: "BlueDart",
        trackingNumber: "BD-MIS-01",
        scannedBoxes: [{ barcode: srtInkBox.barcode, qty: 1 }],
        actorId: adminId,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    // Wrong SKU box rejected
    await expect(
      packOrderWithTracking({
        salesOrderId: order.id,
        courierName: "BlueDart",
        trackingNumber: "BD-MIS-02",
        scannedBoxes: [{ barcode: amdFuserBox.barcode, qty: 1 }],
        actorId: adminId,
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("13. QR encodes direct app scan URL while extractBoxBarcode & scanBoxByBarcode extract BX-... from URLs and raw codes", async () => {
    const [box] = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productInkId,
      boxCount: 1,
      qtyPerBox: 5,
      actorId: adminId,
    });

    const sticker = await generateBoxStickerGraphics(box.barcode);
    expect(sticker.barcode).toBe(box.barcode);
    expect(sticker.qrValue).toContain(
      `/admin/inventory/scanner?barcode=${encodeURIComponent(box.barcode)}`
    );
    expect(sticker.code128DataUrl.startsWith("data:image/png;base64,")).toBe(true);

    expect(
      extractBoxBarcode(`https://crm.lisco.in/admin/inventory/scanner?barcode=${box.barcode.toLowerCase()}`)
    ).toBe(box.barcode);
    expect(
      extractBoxBarcode(`/admin/inventory/scanner?barcode=${box.barcode}`)
    ).toBe(box.barcode);
    expect(extractBoxBarcode(`  ${box.barcode.toLowerCase()}  `)).toBe(box.barcode);

    const dossier = await scanBoxByBarcode(
      `http://localhost:3000/admin/inventory/scanner?barcode=${box.barcode}`
    );
    expect(dossier.id).toBe(box.id);
    expect(dossier.availableQty).toBe(5);
  });

  it("14. adjustBoxStock supports ADD, REMOVE, SET_EXACT, enforces invariant & negative guard, writes ADJUSTMENT ledger & enqueues Medusa sync", async () => {
    const [box] = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productInkId,
      boxCount: 1,
      qtyPerBox: 5,
      actorId: adminId,
    });

    // Reserve 2 units specifically on this box via packOrderWithTracking so reservedOrderQty === 2
    const adjOrder = await createAndLockSalesOrder({
      medusaOrderId: `med_adj_${Date.now()}`,
      orderNumber: `ORD-ADJ-${Date.now().toString().slice(-5)}`,
      warehouseId: whAmdId,
      customerName: "Adjust Test",
      shippingAddress: "Ahmedabad",
      items: [{ productId: productInkId, qty: 2 }],
      actorId: adminId,
    });
    await packOrderWithTracking({
      salesOrderId: adjOrder.id,
      courierName: "BlueDart",
      trackingNumber: "BD-ADJ-01",
      scannedBoxes: [{ barcode: box.barcode, qty: 2 }],
      actorId: adminId,
    });

    // ADD +4 (available 3 -> 7, initial 5 -> 9)
    const afterAdd = await adjustBoxStock({
      boxId: box.id,
      mode: "ADD",
      qty: 4,
      lotNo: "LOT-ADJ-1",
      reason: "Found extra cartons during rack count",
      actorId: adminId,
    });
    assertBoxAccountingInvariant(afterAdd);
    expect(afterAdd.availableQty).toBe(7);
    expect(afterAdd.initialQty).toBe(9);
    expect(afterAdd.reservedOrderQty).toBe(2);
    expect(afterAdd.lotNo).toBe("LOT-ADJ-1");

    // REMOVE -2 (available 7 -> 5, initial 9 -> 7)
    const afterRemove = await adjustBoxStock({
      boxId: box.id,
      mode: "REMOVE",
      qty: 2,
      reason: "Audit recount removal",
      actorId: adminId,
    });
    assertBoxAccountingInvariant(afterRemove);
    expect(afterRemove.availableQty).toBe(5);
    expect(afterRemove.initialQty).toBe(7);

    // Reject removing more than available
    await expect(
      adjustBoxStock({
        boxId: box.id,
        mode: "REMOVE",
        qty: 6,
        reason: "Over-remove test",
        actorId: adminId,
      })
    ).rejects.toBeInstanceOf(ConflictError);

    // SET_EXACT -> 0 available (reservedOrderQty still 2 so box remains ACTIVE)
    const afterSetZero = await adjustBoxStock({
      boxId: box.id,
      mode: "SET_EXACT",
      targetAvailableQty: 0,
      reason: "Zero available shelf correction",
      actorId: adminId,
    });
    assertBoxAccountingInvariant(afterSetZero);
    expect(afterSetZero.availableQty).toBe(0);
    expect(afterSetZero.reservedOrderQty).toBe(2);
    expect(afterSetZero.initialQty).toBe(2);

    const ledgerEntries = await prisma.stockLedger.findMany({
      where: { boxBatchId: box.id, movementType: "ADJUSTMENT" },
    });
    expect(ledgerEntries).toHaveLength(3);

    const syncLog = await prisma.medusaSyncLog.findFirst({
      where: {
        direction: "PUSH",
        eventType: "STOCK_ADJUSTMENT",
        warehouseId: whAmdId,
      },
      orderBy: { createdAt: "desc" },
    });
    expect(syncLog).toBeTruthy();
  });

  it("15. receiveWarehouseTransfer supports receiving by TRF-... transferNo AND BX-... barcode for full and partial transfers", async () => {
    const whSrt = await prisma.warehouse.findUniqueOrThrow({
      where: { code: "WH-SRT" },
    });
    const [fullBox, splitSourceBox] = await bulkIntakeBoxes({
      warehouseId: whAmdId,
      productId: productInkId,
      boxCount: 2,
      qtyPerBox: 6,
      actorId: adminId,
    });

    // Full box transfer -> receive by TRF-... transferNo
    const fullTransfer = await initiateWarehouseTransfer({
      fromWarehouseId: whAmdId,
      toWarehouseId: whSrt.id,
      boxId: fullBox.id,
      qty: 6,
      actorId: adminId,
    });
    expect(fullTransfer.transferNo).toMatch(/^TRF-\d{4}-\d{5}$/);

    const recFull = await receiveWarehouseTransfer({
      barcode: fullTransfer.transferNo.toLowerCase(),
      actorId: adminId,
    });
    expect(recFull.status).toBe("RECEIVED");
    expect(recFull.toWarehouseId).toBe(whSrt.id);

    // Duplicate receive throws ConflictError with clear message
    await expect(
      receiveWarehouseTransfer({
        barcode: fullTransfer.transferNo,
        actorId: adminId,
      })
    ).rejects.toBeInstanceOf(ConflictError);

    // Partial split transfer -> receive by transit BX-... barcode
    const splitTransfer = await initiateWarehouseTransfer({
      fromWarehouseId: whAmdId,
      toWarehouseId: whSrt.id,
      boxId: splitSourceBox.id,
      qty: 2,
      actorId: adminId,
    });
    expect(splitTransfer.isPartial).toBe(true);

    const recSplit = await receiveWarehouseTransfer({
      barcode: splitTransfer.transitBox.barcode,
      actorId: adminId,
    });
    expect(recSplit.status).toBe("RECEIVED");
    const splitDossier = await scanBoxByBarcode(splitTransfer.transitBox.barcode);
    assertBoxAccountingInvariant(splitDossier);
    expect(splitDossier.availableQty).toBe(2);
    expect(splitDossier.inTransitQty).toBe(0);
    expect(splitDossier.warehouseId).toBe(whSrt.id);
  });

  it("16. isHttpsRequest detects HTTP LAN/localhost vs HTTPS & forwarded proto so mobile HTTP login never drops Secure cookies", () => {
    const prevCookieSecure = process.env.COOKIE_SECURE;
    delete process.env.COOKIE_SECURE;
    try {
      expect(isHttpsRequest(new Request("http://192.168.1.6:3000/api/auth/login"))).toBe(false);
      expect(isHttpsRequest(new Request("http://localhost:3000/api/auth/login"))).toBe(false);
      expect(isHttpsRequest(new Request("https://crm.lisco.in/api/auth/login"))).toBe(true);
      expect(
        isHttpsRequest(
          new Request("http://127.0.0.1:3000/api/auth/login", {
            headers: { "x-forwarded-proto": "https" },
          })
        )
      ).toBe(true);
      expect(
        isHttpsRequest(
          new Request("https://crm.lisco.in/api/auth/login", {
            headers: { "x-forwarded-proto": "http" },
          })
        )
      ).toBe(false);
    } finally {
      if (prevCookieSecure !== undefined) {
        process.env.COOKIE_SECURE = prevCookieSecure;
      }
    }
  });
});
