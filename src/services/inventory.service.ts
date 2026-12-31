import { BoxBatch, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import {
  enqueueMedusaStockSync,
  processMedusaOutbox,
} from "@/services/medusa.service";
import { invalidateInventoryCaches } from "@/lib/cache";
import { redisCacheGet, redisCacheSet } from "@/lib/redis";
import { extractBoxBarcode } from "@/lib/utils";

export function assertBoxAccountingInvariant(box: Pick<
  BoxBatch,
  | "barcode"
  | "initialQty"
  | "availableQty"
  | "reservedMechanicQty"
  | "reservedOrderQty"
  | "inTransitQty"
  | "soldQty"
  | "damagedQty"
>) {
  const buckets = [
    box.availableQty,
    box.reservedMechanicQty,
    box.reservedOrderQty,
    box.inTransitQty,
    box.soldQty,
    box.damagedQty,
  ];
  if (buckets.some((b) => b < 0)) {
    throw new ConflictError(`Negative bucket detected on box ${box.barcode}`);
  }
  const sum = buckets.reduce((acc, val) => acc + val, 0);
  if (box.initialQty !== sum) {
    throw new ConflictError(
      `Box accounting invariant violated for ${box.barcode}: initialQty(${box.initialQty}) !== sum(${sum})`
    );
  }
}

export async function nextBoxBarcodeSequence(
  tx: Prisma.TransactionClient,
  count: number
): Promise<string[]> {
  const year = new Date().getFullYear();
  const prefix = `BX-${year}-`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`box_seq_${year}`}))`;

  const existingBoxes = await tx.boxBatch.findMany({
    where: { barcode: { startsWith: prefix } },
    select: { barcode: true },
  });

  let maxSeq = 0;
  for (const b of existingBoxes) {
    const numPart = Number(b.barcode.slice(prefix.length));
    if (Number.isInteger(numPart) && numPart > maxSeq) {
      maxSeq = numPart;
    }
  }

  const barcodes: string[] = [];
  for (let i = 1; i <= count; i++) {
    barcodes.push(`${prefix}${String(maxSeq + i).padStart(5, "0")}`);
  }
  return barcodes;
}

export async function bulkIntakeBoxes(params: {
  warehouseId: string;
  productId: string;
  boxCount: number;
  qtyPerBox: number;
  lotNo?: string;
  actorId: string;
}) {
  if (params.boxCount < 1 || params.boxCount > 200) {
    throw new ValidationError("boxCount must be between 1 and 200");
  }
  if (params.qtyPerBox < 1 || params.qtyPerBox > 10000) {
    throw new ValidationError("qtyPerBox must be between 1 and 10000");
  }

  const createdBoxes = await prisma.$transaction(async (tx) => {
    const [warehouse, product] = await Promise.all([
      tx.warehouse.findUnique({ where: { id: params.warehouseId } }),
      tx.product.findUnique({ where: { id: params.productId } }),
    ]);
    if (!warehouse || !warehouse.isActive) {
      throw new NotFoundError("Active warehouse not found");
    }
    if (!product) {
      throw new NotFoundError("Product SKU not found");
    }

    const barcodes = await nextBoxBarcodeSequence(tx, params.boxCount);
    const boxes: BoxBatch[] = [];

    for (const barcode of barcodes) {
      const box = await tx.boxBatch.create({
        data: {
          barcode,
          warehouseId: warehouse.id,
          productId: product.id,
          initialQty: params.qtyPerBox,
          availableQty: params.qtyPerBox,
          reservedMechanicQty: 0,
          reservedOrderQty: 0,
          inTransitQty: 0,
          soldQty: 0,
          damagedQty: 0,
          status: "ACTIVE",
          lotNo: params.lotNo?.trim() || null,
          createdById: params.actorId,
        },
      });
      assertBoxAccountingInvariant(box);

      await tx.stockLedger.create({
        data: {
          boxBatchId: box.id,
          warehouseId: warehouse.id,
          productId: product.id,
          movementType: "RECEIPT",
          qtyDelta: params.qtyPerBox,
          availableAfter: box.availableQty,
          referenceType: "INTAKE",
          referenceId: box.id,
          actorId: params.actorId,
          note: `Bulk intake ${params.boxCount}×${params.qtyPerBox}${
            params.lotNo ? ` (Lot ${params.lotNo})` : ""
          }`,
        },
      });

      boxes.push(box);
    }

    await enqueueMedusaStockSync(tx, {
      productId: product.id,
      warehouseId: warehouse.id,
      eventType: "INVENTORY_INTAKE",
      reason: `Intake ${params.boxCount} boxes × ${params.qtyPerBox}`,
    });

    return boxes;
  });

  await invalidateInventoryCaches();
  void processMedusaOutbox();
  return createdBoxes;
}

/**
 * Creates one box per entry in `quantities` (flexible per-box quantities).
 * Used by Stock In where each sheet row is one physical box.
 */
export async function bulkIntakeBoxesWithQuantities(params: {
  warehouseId: string;
  productId: string;
  quantities: number[];
  lotNo?: string;
  actorId: string;
}) {
  if (params.quantities.length < 1 || params.quantities.length > 200) {
    throw new ValidationError("Number of boxes must be between 1 and 200");
  }
  if (
    params.quantities.some(
      (qty) => !Number.isInteger(qty) || qty < 1 || qty > 10000
    )
  ) {
    throw new ValidationError("Each box quantity must be between 1 and 10000");
  }

  const createdBoxes = await prisma.$transaction(async (tx) => {
    const [warehouse, product] = await Promise.all([
      tx.warehouse.findUnique({ where: { id: params.warehouseId } }),
      tx.product.findUnique({ where: { id: params.productId } }),
    ]);
    if (!warehouse || !warehouse.isActive) {
      throw new NotFoundError("Active warehouse not found");
    }
    if (!product) {
      throw new NotFoundError("Product SKU not found");
    }

    const barcodes = await nextBoxBarcodeSequence(tx, params.quantities.length);
    const boxes: BoxBatch[] = [];

    for (let i = 0; i < params.quantities.length; i++) {
      const qty = params.quantities[i];
      const barcode = barcodes[i];
      const box = await tx.boxBatch.create({
        data: {
          barcode,
          warehouseId: warehouse.id,
          productId: product.id,
          initialQty: qty,
          availableQty: qty,
          reservedMechanicQty: 0,
          reservedOrderQty: 0,
          inTransitQty: 0,
          soldQty: 0,
          damagedQty: 0,
          status: "ACTIVE",
          lotNo: params.lotNo?.trim() || null,
          createdById: params.actorId,
        },
      });
      assertBoxAccountingInvariant(box);

      await tx.stockLedger.create({
        data: {
          boxBatchId: box.id,
          warehouseId: warehouse.id,
          productId: product.id,
          movementType: "RECEIPT",
          qtyDelta: qty,
          availableAfter: box.availableQty,
          referenceType: "INTAKE",
          referenceId: box.id,
          actorId: params.actorId,
          note: `Box intake ${qty} units (box ${i + 1} of ${params.quantities.length})${
            params.lotNo ? ` (Lot ${params.lotNo})` : ""
          }`,
        },
      });

      boxes.push(box);
    }

    await enqueueMedusaStockSync(tx, {
      productId: product.id,
      warehouseId: warehouse.id,
      eventType: "INVENTORY_INTAKE",
      reason: `Intake ${params.quantities.length} box(es)`,
    });

    return boxes;
  });

  await invalidateInventoryCaches();
  void processMedusaOutbox();
  return createdBoxes;
}

export async function scanBoxByBarcode(rawCode: string) {
  const barcode = extractBoxBarcode(rawCode);
  if (!barcode) {
    throw new ValidationError("Box barcode is required");
  }

  const cached = await redisCacheGet<Awaited<ReturnType<typeof loadBoxDossier>>>(
    `box:${barcode}`
  );
  if (cached) return cached;

  const dossier = await loadBoxDossier(barcode);
  await redisCacheSet(`box:${barcode}`, dossier, 15);
  return dossier;
}

async function loadBoxDossier(barcode: string) {
  const box = await prisma.boxBatch.findUnique({
    where: { barcode },
    include: {
      warehouse: true,
      product: true,
      ledgers: {
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          actor: { select: { id: true, name: true, role: true } },
        },
      },
      custodyItems: {
        where: { status: "ISSUED" },
        include: {
          mechanic: { select: { id: true, name: true, empCode: true } },
          ticket: { select: { id: true, ticketNo: true, customerName: true } },
        },
      },
      orderAllocations: {
        where: {
          salesOrderItem: {
            salesOrder: { status: { in: ["RESERVED", "PACKED"] } },
          },
        },
        include: {
          salesOrderItem: {
            include: {
              salesOrder: {
                select: {
                  id: true,
                  orderNumber: true,
                  customerName: true,
                  status: true,
                },
              },
            },
          },
        },
      },
      transfersTransit: {
        where: { status: "IN_TRANSIT" },
        include: {
          fromWarehouse: { select: { id: true, code: true, name: true } },
          toWarehouse: { select: { id: true, code: true, name: true } },
        },
      },
    },
  });

  if (!box) {
    throw new NotFoundError(`Unknown box barcode: ${barcode}`);
  }

  assertBoxAccountingInvariant(box);
  return box;
}

export async function markBoxDamaged(params: {
  boxId: string;
  qty: number;
  reason: string;
  actorId: string;
  idempotencyKey?: string;
}) {
  if (params.qty < 1) {
    throw new ValidationError("Damaged quantity must be at least 1");
  }

  if (params.idempotencyKey) {
    const existing = await prisma.stockLedger.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      return prisma.boxBatch.findUniqueOrThrow({ where: { id: params.boxId } });
    }
  }

  const updatedBox = await prisma.$transaction(async (tx) => {
    const updated = await tx.boxBatch.updateMany({
      where: {
        id: params.boxId,
        status: "ACTIVE",
        availableQty: { gte: params.qty },
      },
      data: {
        availableQty: { decrement: params.qty },
        damagedQty: { increment: params.qty },
      },
    });

    if (updated.count !== 1) {
      throw new ConflictError(
        "Insufficient available quantity in box (or box is not active)"
      );
    }

    let box = await tx.boxBatch.findUniqueOrThrow({ where: { id: params.boxId } });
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

    await tx.stockLedger.create({
      data: {
        boxBatchId: box.id,
        warehouseId: box.warehouseId,
        productId: box.productId,
        movementType: "DAMAGE",
        qtyDelta: -params.qty,
        availableAfter: box.availableQty,
        referenceType: "DAMAGE_AUDIT",
        referenceId: box.id,
        actorId: params.actorId,
        note: params.reason.trim() || "Marked damaged during warehouse audit",
        idempotencyKey: params.idempotencyKey ?? null,
      },
    });

    await enqueueMedusaStockSync(tx, {
      productId: box.productId,
      warehouseId: box.warehouseId,
      eventType: "STOCK_DAMAGED",
      reason: params.reason,
    });

    return box;
  });

  await invalidateInventoryCaches(updatedBox.barcode);
  void processMedusaOutbox();
  return updatedBox;
}

export async function adjustBoxStock(params: {
  boxId: string;
  mode: "ADD" | "REMOVE" | "SET_EXACT";
  qty?: number;
  targetAvailableQty?: number;
  lotNo?: string;
  reason: string;
  actorId: string;
  idempotencyKey?: string;
}) {
  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    throw new ValidationError("Adjustment reason must be at least 3 characters");
  }

  if (params.mode === "ADD" || params.mode === "REMOVE") {
    if (!Number.isInteger(params.qty) || (params.qty ?? 0) < 1) {
      throw new ValidationError("Adjustment quantity must be a positive integer");
    }
  } else if (
    !Number.isInteger(params.targetAvailableQty) ||
    (params.targetAvailableQty ?? -1) < 0
  ) {
    throw new ValidationError(
      "Target available quantity must be a non-negative integer"
    );
  }

  if (params.idempotencyKey) {
    const existing = await prisma.stockLedger.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      return prisma.boxBatch.findUniqueOrThrow({ where: { id: params.boxId } });
    }
  }

  const updatedBox = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "BoxBatch" WHERE id = ${params.boxId} FOR UPDATE`;
    const current = await tx.boxBatch.findUnique({
      where: { id: params.boxId },
    });
    if (!current) {
      throw new NotFoundError("BoxBatch not found");
    }
    if (current.status === "IN_TRANSIT") {
      throw new ConflictError(
        `Cannot adjust stock while box ${current.barcode} is IN_TRANSIT`
      );
    }

    let delta = 0;
    if (params.mode === "ADD") {
      delta = params.qty!;
    } else if (params.mode === "REMOVE") {
      delta = -params.qty!;
    } else {
      delta = params.targetAvailableQty! - current.availableQty;
    }

    if (delta < 0) {
      const deduct = Math.abs(delta);
      const updated = await tx.boxBatch.updateMany({
        where: {
          id: current.id,
          status: { in: ["ACTIVE", "EMPTY"] },
          availableQty: { gte: deduct },
          initialQty: { gte: deduct },
        },
        data: {
          availableQty: { decrement: deduct },
          initialQty: { decrement: deduct },
          ...(params.lotNo !== undefined
            ? { lotNo: params.lotNo.trim() || null }
            : {}),
        },
      });
      if (updated.count !== 1) {
        throw new ConflictError(
          `Cannot deduct ${deduct} unit(s): box ${current.barcode} only has ${current.availableQty} available`
        );
      }
    } else {
      await tx.boxBatch.update({
        where: { id: current.id },
        data: {
          ...(delta > 0
            ? {
                availableQty: { increment: delta },
                initialQty: { increment: delta },
              }
            : {}),
          ...(params.lotNo !== undefined
            ? { lotNo: params.lotNo.trim() || null }
            : {}),
        },
      });
    }

    let box = await tx.boxBatch.findUniqueOrThrow({ where: { id: current.id } });
    const nextStatus =
      box.availableQty === 0 &&
      box.reservedMechanicQty === 0 &&
      box.reservedOrderQty === 0 &&
      box.inTransitQty === 0
        ? "EMPTY"
        : "ACTIVE";

    if (box.status !== nextStatus) {
      box = await tx.boxBatch.update({
        where: { id: box.id },
        data: { status: nextStatus },
      });
    }

    assertBoxAccountingInvariant(box);

    await tx.stockLedger.create({
      data: {
        boxBatchId: box.id,
        warehouseId: box.warehouseId,
        productId: box.productId,
        movementType: "ADJUSTMENT",
        qtyDelta: delta,
        availableAfter: box.availableQty,
        referenceType: "STOCK_ADJUSTMENT",
        referenceId: box.id,
        actorId: params.actorId,
        note: `${params.mode} (${delta >= 0 ? `+${delta}` : delta}): ${cleanReason}`,
        idempotencyKey: params.idempotencyKey ?? null,
      },
    });

    await enqueueMedusaStockSync(tx, {
      productId: box.productId,
      warehouseId: box.warehouseId,
      eventType: "STOCK_ADJUSTMENT",
      reason: cleanReason,
    });

    return box;
  });

  await invalidateInventoryCaches(updatedBox.barcode);
  void processMedusaOutbox();
  return updatedBox;
}
