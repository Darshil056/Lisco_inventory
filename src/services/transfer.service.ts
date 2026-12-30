import { prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import {
  assertBoxAccountingInvariant,
  nextBoxBarcodeSequence,
} from "@/services/inventory.service";
import {
  enqueueMedusaStockSync,
  processMedusaOutbox,
} from "@/services/medusa.service";
import { invalidateInventoryCaches } from "@/lib/cache";
import { extractBoxBarcode } from "@/lib/utils";

export async function initiateWarehouseTransfer(params: {
  fromWarehouseId: string;
  toWarehouseId: string;
  boxId: string;
  qty: number;
  actorId: string;
}) {
  if (params.fromWarehouseId === params.toWarehouseId) {
    throw new ValidationError("Source and destination warehouses must differ");
  }
  if (params.qty < 1) {
    throw new ValidationError("Transfer quantity must be at least 1");
  }

  const result = await prisma.$transaction(async (tx) => {
    const [sourceBox, toWarehouse] = await Promise.all([
      tx.boxBatch.findUnique({ where: { id: params.boxId } }),
      tx.warehouse.findUnique({ where: { id: params.toWarehouseId } }),
    ]);

    if (!sourceBox) throw new NotFoundError("Source box not found");
    if (!toWarehouse || !toWarehouse.isActive) {
      throw new NotFoundError("Destination warehouse not found");
    }
    if (sourceBox.warehouseId !== params.fromWarehouseId) {
      throw new ValidationError("Scanned box does not belong to source warehouse");
    }
    if (sourceBox.status !== "ACTIVE") {
      throw new ConflictError(`Box ${sourceBox.barcode} is ${sourceBox.status}`);
    }

    const isFullCleanBox =
      params.qty === sourceBox.availableQty &&
      sourceBox.reservedMechanicQty === 0 &&
      sourceBox.reservedOrderQty === 0 &&
      sourceBox.inTransitQty === 0 &&
      sourceBox.soldQty === 0 &&
      sourceBox.damagedQty === 0;

    // Generate transfer number safely under transaction advisory lock
    const year = new Date().getFullYear();
    const trfPrefix = `TRF-${year}-`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`trf_seq_${year}`}))`;
    const existingTrfs = await tx.warehouseTransfer.findMany({
      where: { transferNo: { startsWith: trfPrefix } },
      select: { transferNo: true },
    });
    let maxSeq = 0;
    for (const t of existingTrfs) {
      const n = Number(t.transferNo.slice(trfPrefix.length));
      if (Number.isInteger(n) && n > maxSeq) maxSeq = n;
    }
    const transferNo = `${trfPrefix}${String(maxSeq + 1).padStart(5, "0")}`;

    if (isFullCleanBox) {
      const updated = await tx.boxBatch.updateMany({
        where: {
          id: sourceBox.id,
          status: "ACTIVE",
          availableQty: { gte: params.qty },
        },
        data: {
          availableQty: { decrement: params.qty },
          inTransitQty: { increment: params.qty },
          status: "IN_TRANSIT",
        },
      });
      if (updated.count !== 1) {
        throw new ConflictError("Concurrent modification on source box");
      }

      const refreshedSource = await tx.boxBatch.findUniqueOrThrow({
        where: { id: sourceBox.id },
      });
      assertBoxAccountingInvariant(refreshedSource);

      const transfer = await tx.warehouseTransfer.create({
        data: {
          transferNo,
          fromWarehouseId: params.fromWarehouseId,
          toWarehouseId: params.toWarehouseId,
          sourceBoxId: sourceBox.id,
          transitBoxId: sourceBox.id,
          qty: params.qty,
          isPartial: false,
          status: "IN_TRANSIT",
          initiatedById: params.actorId,
        },
        include: {
          fromWarehouse: true,
          toWarehouse: true,
          sourceBox: { include: { product: true } },
          transitBox: { include: { product: true } },
        },
      });

      await tx.stockLedger.create({
        data: {
          boxBatchId: sourceBox.id,
          warehouseId: params.fromWarehouseId,
          productId: sourceBox.productId,
          movementType: "TRANSFER_OUT",
          qtyDelta: -params.qty,
          availableAfter: refreshedSource.availableQty,
          referenceType: "WAREHOUSE_TRANSFER",
          referenceId: transfer.id,
          actorId: params.actorId,
          note: `Full box transfer ${transferNo} -> ${toWarehouse.code}`,
        },
      });

      await enqueueMedusaStockSync(tx, {
        productId: sourceBox.productId,
        warehouseId: params.fromWarehouseId,
        eventType: "TRANSFER_DISPATCHED",
        reason: `Transfer ${transferNo} in transit`,
      });

      return transfer;
    }

    // Partial Split Transfer: deduct qty from source initialQty & availableQty, create new transit BoxBatch
    const updated = await tx.boxBatch.updateMany({
      where: {
        id: sourceBox.id,
        status: "ACTIVE",
        availableQty: { gte: params.qty },
      },
      data: {
        initialQty: { decrement: params.qty },
        availableQty: { decrement: params.qty },
      },
    });
    if (updated.count !== 1) {
      throw new ConflictError("Insufficient available quantity in source box");
    }

    let refreshedSource = await tx.boxBatch.findUniqueOrThrow({
      where: { id: sourceBox.id },
    });
    if (
      refreshedSource.availableQty === 0 &&
      refreshedSource.reservedMechanicQty === 0 &&
      refreshedSource.reservedOrderQty === 0 &&
      refreshedSource.inTransitQty === 0
    ) {
      refreshedSource = await tx.boxBatch.update({
        where: { id: refreshedSource.id },
        data: { status: "EMPTY" },
      });
    }
    assertBoxAccountingInvariant(refreshedSource);

    const [transitBarcode] = await nextBoxBarcodeSequence(tx, 1);
    const transitBox = await tx.boxBatch.create({
      data: {
        barcode: transitBarcode,
        warehouseId: params.toWarehouseId,
        productId: sourceBox.productId,
        parentBoxId: sourceBox.id,
        initialQty: params.qty,
        availableQty: 0,
        inTransitQty: params.qty,
        status: "IN_TRANSIT",
        lotNo: sourceBox.lotNo,
        createdById: params.actorId,
      },
    });
    assertBoxAccountingInvariant(transitBox);

    const transfer = await tx.warehouseTransfer.create({
      data: {
        transferNo,
        fromWarehouseId: params.fromWarehouseId,
        toWarehouseId: params.toWarehouseId,
        sourceBoxId: sourceBox.id,
        transitBoxId: transitBox.id,
        qty: params.qty,
        isPartial: true,
        status: "IN_TRANSIT",
        initiatedById: params.actorId,
      },
      include: {
        fromWarehouse: true,
        toWarehouse: true,
        sourceBox: { include: { product: true } },
        transitBox: { include: { product: true } },
      },
    });

    await tx.stockLedger.create({
      data: {
        boxBatchId: sourceBox.id,
        warehouseId: params.fromWarehouseId,
        productId: sourceBox.productId,
        movementType: "TRANSFER_OUT",
        qtyDelta: -params.qty,
        availableAfter: refreshedSource.availableQty,
        referenceType: "WAREHOUSE_TRANSFER",
        referenceId: transfer.id,
        actorId: params.actorId,
        note: `Partial split ${transferNo} -> ${transitBarcode} (${toWarehouse.code})`,
      },
    });

    await enqueueMedusaStockSync(tx, {
      productId: sourceBox.productId,
      warehouseId: params.fromWarehouseId,
      eventType: "TRANSFER_DISPATCHED",
      reason: `Partial transfer ${transferNo}`,
    });

    return transfer;
  });

  await invalidateInventoryCaches(result.sourceBox.barcode);
  await invalidateInventoryCaches(result.transitBox.barcode);
  void processMedusaOutbox();
  return result;
}

export async function receiveWarehouseTransfer(params: {
  transferId?: string;
  barcode?: string;
  actorId: string;
}) {
  const rawScan = params.barcode ? extractBoxBarcode(params.barcode) : "";
  if (!params.transferId && !rawScan) {
    throw new ValidationError(
      "Transfer ID, Transfer Number (TRF-...), or Box Barcode (BX-...) is required"
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    let transfer = params.transferId
      ? await tx.warehouseTransfer.findUnique({
          where: { id: params.transferId },
          include: { transitBox: true, toWarehouse: true, fromWarehouse: true },
        })
      : await tx.warehouseTransfer.findFirst({
          where: {
            status: "IN_TRANSIT",
            OR: [
              { transferNo: rawScan },
              { transitBox: { barcode: rawScan } },
            ],
          },
          orderBy: { createdAt: "desc" },
          include: { transitBox: true, toWarehouse: true, fromWarehouse: true },
        });

    if (!transfer && !params.transferId && rawScan) {
      const existingCompleted = await tx.warehouseTransfer.findFirst({
        where: {
          OR: [{ transferNo: rawScan }, { transitBox: { barcode: rawScan } }],
        },
        orderBy: { createdAt: "desc" },
        include: { transitBox: true, toWarehouse: true, fromWarehouse: true },
      });
      if (existingCompleted) {
        transfer = existingCompleted;
      }
    }

    if (!transfer) {
      throw new NotFoundError(
        rawScan
          ? `No warehouse transfer found for ${rawScan}`
          : "In-transit warehouse transfer not found"
      );
    }
    if (transfer.status !== "IN_TRANSIT") {
      throw new ConflictError(`Transfer ${transfer.transferNo} is already ${transfer.status}`);
    }

    const updatedBox = await tx.boxBatch.updateMany({
      where: {
        id: transfer.transitBoxId,
        status: "IN_TRANSIT",
        inTransitQty: { gte: transfer.qty },
      },
      data: {
        warehouseId: transfer.toWarehouseId,
        inTransitQty: { decrement: transfer.qty },
        availableQty: { increment: transfer.qty },
        status: "ACTIVE",
      },
    });
    if (updatedBox.count !== 1) {
      throw new ConflictError("Transit box state changed concurrently");
    }

    const receivedBox = await tx.boxBatch.findUniqueOrThrow({
      where: { id: transfer.transitBoxId },
    });
    assertBoxAccountingInvariant(receivedBox);

    const updatedTransfer = await tx.warehouseTransfer.update({
      where: { id: transfer.id },
      data: {
        status: "RECEIVED",
        receivedById: params.actorId,
        receivedAt: new Date(),
      },
      include: {
        fromWarehouse: true,
        toWarehouse: true,
        transitBox: { include: { product: true } },
      },
    });

    await tx.stockLedger.create({
      data: {
        boxBatchId: receivedBox.id,
        warehouseId: transfer.toWarehouseId,
        productId: receivedBox.productId,
        movementType: "TRANSFER_IN",
        qtyDelta: transfer.qty,
        availableAfter: receivedBox.availableQty,
        referenceType: "WAREHOUSE_TRANSFER",
        referenceId: transfer.id,
        actorId: params.actorId,
        note: `Received ${transfer.transferNo} from ${transfer.fromWarehouse.code}`,
      },
    });

    await enqueueMedusaStockSync(tx, {
      productId: receivedBox.productId,
      warehouseId: transfer.toWarehouseId,
      eventType: "TRANSFER_RECEIVED",
      reason: `Transfer ${transfer.transferNo} received at ${transfer.toWarehouse.code}`,
    });

    return updatedTransfer;
  });

  await invalidateInventoryCaches(result.transitBox.barcode);
  void processMedusaOutbox();
  return result;
}
