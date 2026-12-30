import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { assertBoxAccountingInvariant } from "@/services/inventory.service";
import {
  enqueueMedusaStockSync,
  processMedusaOutbox,
} from "@/services/medusa.service";
import { invalidateInventoryCaches } from "@/lib/cache";

export async function createAndLockSalesOrder(params: {
  medusaOrderId: string;
  orderNumber: string;
  warehouseId: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  customerGstin?: string;
  shippingAddress: string;
  placeOfSupplyStateCode?: string;
  items: Array<{ productId: string; qty: number }>;
  actorId: string;
}) {
  if (params.items.length === 0) {
    throw new ValidationError("Order must contain at least one line item");
  }

  const order = await prisma.$transaction(async (tx) => {
    const warehouse = await tx.warehouse.findUnique({
      where: { id: params.warehouseId },
    });
    if (!warehouse || !warehouse.isActive) {
      throw new NotFoundError("Active warehouse not found");
    }

    const createdOrder = await tx.salesOrder.create({
      data: {
        medusaOrderId: params.medusaOrderId.trim(),
        orderNumber: params.orderNumber.trim().toUpperCase(),
        warehouseId: warehouse.id,
        customerName: params.customerName.trim(),
        customerPhone: params.customerPhone?.trim() || null,
        customerEmail: params.customerEmail?.trim() || null,
        customerGstin: params.customerGstin?.trim() || null,
        shippingAddress: params.shippingAddress.trim(),
        placeOfSupplyStateCode:
          params.placeOfSupplyStateCode?.trim() || warehouse.stateCode,
        status: "RESERVED",
      },
    });

    const affectedProducts = new Set<string>();

    for (const item of params.items) {
      if (item.qty < 1) throw new ValidationError("Order item qty must be >= 1");
      const product = await tx.product.findUnique({ where: { id: item.productId } });
      if (!product) throw new NotFoundError("Product not found");
      affectedProducts.add(product.id);

      const orderItem = await tx.salesOrderItem.create({
        data: {
          salesOrderId: createdOrder.id,
          productId: product.id,
          qtyOrdered: item.qty,
          qtyReserved: item.qty,
          qtyPacked: 0,
          unitPrice: product.unitPrice,
        },
      });

      let remaining = item.qty;
      const boxes = await tx.boxBatch.findMany({
        where: {
          warehouseId: warehouse.id,
          productId: product.id,
          status: "ACTIVE",
          availableQty: { gt: 0 },
        },
        orderBy: { createdAt: "asc" },
      });

      for (const box of boxes) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, box.availableQty);

        const updated = await tx.boxBatch.updateMany({
          where: { id: box.id, status: "ACTIVE", availableQty: { gte: take } },
          data: {
            availableQty: { decrement: take },
            reservedOrderQty: { increment: take },
          },
        });
        if (updated.count !== 1) {
          throw new ConflictError(`Concurrent change on box ${box.barcode}`);
        }

        const refreshed = await tx.boxBatch.findUniqueOrThrow({ where: { id: box.id } });
        assertBoxAccountingInvariant(refreshed);

        await tx.salesOrderBoxAllocation.create({
          data: {
            salesOrderItemId: orderItem.id,
            boxBatchId: box.id,
            qtyReserved: take,
          },
        });

        await tx.stockLedger.create({
          data: {
            boxBatchId: box.id,
            warehouseId: warehouse.id,
            productId: product.id,
            movementType: "RESERVE_ORDER",
            qtyDelta: -take,
            availableAfter: refreshed.availableQty,
            referenceType: "SALES_ORDER",
            referenceId: createdOrder.id,
            actorId: params.actorId,
            note: `Order ${createdOrder.orderNumber} reservation`,
          },
        });

        remaining -= take;
      }

      if (remaining > 0) {
        throw new ConflictError(
          `Insufficient stock for ${product.sku} in ${warehouse.code} (short ${remaining})`
        );
      }
    }

    for (const productId of affectedProducts) {
      await enqueueMedusaStockSync(tx, {
        productId,
        warehouseId: warehouse.id,
        eventType: "ORDER_RESERVED",
        reason: `Order ${createdOrder.orderNumber} locked`,
      });
    }

    return createdOrder;
  });

  await invalidateInventoryCaches();
  void processMedusaOutbox();
  return order;
}

export async function cancelSalesOrderLock(params: {
  salesOrderId: string;
  actorId: string;
}) {
  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.salesOrder.findUnique({
      where: { id: params.salesOrderId },
      include: { items: { include: { allocations: true } } },
    });
    if (!order) throw new NotFoundError("Sales order not found");
    if (order.status === "CANCELLED") throw new ConflictError("Order already cancelled");
    if (order.status === "DISPATCHED" || order.status === "DELIVERED") {
      throw new ConflictError("Cannot cancel a dispatched/invoiced order");
    }

    const affectedProducts = new Set<string>();
    for (const item of order.items) {
      affectedProducts.add(item.productId);
      for (const alloc of item.allocations) {
        const releaseQty = alloc.qtyReserved - alloc.qtyDispatched;
        if (releaseQty <= 0) continue;

        const updated = await tx.boxBatch.updateMany({
          where: { id: alloc.boxBatchId, reservedOrderQty: { gte: releaseQty } },
          data: {
            reservedOrderQty: { decrement: releaseQty },
            availableQty: { increment: releaseQty },
            status: "ACTIVE",
          },
        });
        if (updated.count !== 1) {
          throw new ConflictError("Failed to release box reservation atomically");
        }

        const refreshed = await tx.boxBatch.findUniqueOrThrow({
          where: { id: alloc.boxBatchId },
        });
        assertBoxAccountingInvariant(refreshed);

        await tx.stockLedger.create({
          data: {
            boxBatchId: alloc.boxBatchId,
            warehouseId: order.warehouseId,
            productId: item.productId,
            movementType: "RELEASE_ORDER",
            qtyDelta: releaseQty,
            availableAfter: refreshed.availableQty,
            referenceType: "SALES_ORDER",
            referenceId: order.id,
            actorId: params.actorId,
            note: `Order ${order.orderNumber} cancelled; reservation released`,
          },
        });
      }
    }

    const updatedOrder = await tx.salesOrder.update({
      where: { id: order.id },
      data: { status: "CANCELLED" },
    });

    for (const productId of affectedProducts) {
      await enqueueMedusaStockSync(tx, {
        productId,
        warehouseId: order.warehouseId,
        eventType: "ORDER_CANCELLED",
        reason: `Order ${order.orderNumber} cancelled`,
      });
    }

    return updatedOrder;
  });

  await invalidateInventoryCaches();
  void processMedusaOutbox();
  return result;
}

/**
 * Packs order by verifying scanned box barcodes and saving mandatory Courier + Tracking Number.
 * Note: Units stay RESERVED_ORDER until finalized in SalesInvoice Gatekeeper!
 */
export async function packOrderWithTrackingTx(
  tx: Prisma.TransactionClient,
  params: {
    salesOrderId: string;
    courierName: string;
    trackingNumber: string;
    scannedBoxes: Array<{ barcode: string; qty: number }>;
    actorId: string;
  }
) {
  const courierName = params.courierName.trim();
  const trackingNumber = params.trackingNumber.trim();
  if (!courierName || !trackingNumber) {
    throw new ValidationError("Courier Name and Tracking Number are mandatory");
  }
  if (params.scannedBoxes.length === 0) {
    throw new ValidationError("At least one scanned box is required to pack order");
  }

  await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${params.salesOrderId} FOR UPDATE`;
  const order = await tx.salesOrder.findUnique({
    where: { id: params.salesOrderId },
    include: {
      items: {
        include: {
          product: true,
          allocations: { include: { boxBatch: true } },
        },
      },
    },
  });
  if (!order) throw new NotFoundError("Sales order not found");
  if (order.status !== "RESERVED" && order.status !== "PACKED") {
    throw new ConflictError(`Order ${order.orderNumber} is ${order.status}`);
  }

  const expectedTotal = order.items.reduce((s, it) => s + it.qtyOrdered, 0);
  for (const scan of params.scannedBoxes) {
    if (!Number.isInteger(scan.qty) || scan.qty < 1) {
      throw new ValidationError("Scanned box quantity must be a positive integer");
    }
  }
  const scannedTotal = params.scannedBoxes.reduce((s, b) => s + b.qty, 0);
  if (scannedTotal !== expectedTotal) {
    throw new ValidationError(
      `Scanned quantity (${scannedTotal}) must match ordered quantity (${expectedTotal})`
    );
  }

  const touchedBarcodes = new Set<string>();
  const scannedByProduct = new Map<string, number>();
  const scannedByItemBox = new Map<string, Array<{ boxId: string; qty: number }>>();

  for (const scan of params.scannedBoxes) {
    const barcode = scan.barcode.trim().toUpperCase();
    const box = await tx.boxBatch.findUnique({ where: { barcode } });
    if (!box) throw new NotFoundError(`Scanned box ${barcode} not found`);
    if (box.warehouseId !== order.warehouseId) {
      throw new ValidationError(`Box ${barcode} is not in order warehouse`);
    }

    const matchingItem = order.items.find((i) => i.productId === box.productId);
    if (!matchingItem) {
      throw new ValidationError(
        `Box ${barcode} SKU does not match any item in order ${order.orderNumber}`
      );
    }
    touchedBarcodes.add(box.barcode);
    scannedByProduct.set(
      box.productId,
      (scannedByProduct.get(box.productId) ?? 0) + scan.qty
    );
    const list = scannedByItemBox.get(matchingItem.id) ?? [];
    list.push({ boxId: box.id, qty: scan.qty });
    scannedByItemBox.set(matchingItem.id, list);
  }

  for (const item of order.items) {
    const packed = scannedByProduct.get(item.productId) ?? 0;
    if (packed !== item.qtyOrdered) {
      throw new ValidationError(
        `SKU ${item.product.sku} requires ${item.qtyOrdered} units, scanned ${packed}`
      );
    }

    const targetScans = scannedByItemBox.get(item.id) ?? [];
    const mergedByBox = new Map<string, number>();
    for (const s of targetScans) {
      mergedByBox.set(s.boxId, (mergedByBox.get(s.boxId) ?? 0) + s.qty);
    }

    // Check if scanned boxes match existing allocations identically
    const oldMap = new Map<string, number>();
    for (const oldAlloc of item.allocations) {
      touchedBarcodes.add(oldAlloc.boxBatch.barcode);
      const rem = oldAlloc.qtyReserved - oldAlloc.qtyDispatched;
      if (rem > 0) oldMap.set(oldAlloc.boxBatchId, rem);
    }

    const isIdenticalAlloc =
      oldMap.size === mergedByBox.size &&
      Array.from(mergedByBox.entries()).every(([k, v]) => oldMap.get(k) === v);

    if (!isIdenticalAlloc) {
      for (const oldAlloc of item.allocations) {
        const releaseQty = oldAlloc.qtyReserved - oldAlloc.qtyDispatched;
        if (releaseQty > 0) {
          const rel = await tx.boxBatch.updateMany({
            where: { id: oldAlloc.boxBatchId, reservedOrderQty: { gte: releaseQty } },
            data: {
              reservedOrderQty: { decrement: releaseQty },
              availableQty: { increment: releaseQty },
              status: "ACTIVE",
            },
          });
          if (rel.count !== 1) {
            throw new ConflictError("Concurrent change releasing old box allocation");
          }
          const refreshedOld = await tx.boxBatch.findUniqueOrThrow({
            where: { id: oldAlloc.boxBatchId },
          });
          assertBoxAccountingInvariant(refreshedOld);

          await tx.stockLedger.create({
            data: {
              boxBatchId: oldAlloc.boxBatchId,
              warehouseId: order.warehouseId,
              productId: item.productId,
              movementType: "RELEASE_ORDER",
              qtyDelta: releaseQty,
              availableAfter: refreshedOld.availableQty,
              referenceType: "SALES_ORDER_REPACK",
              referenceId: order.id,
              actorId: params.actorId,
              note: `Repacked ${order.orderNumber}: released from ${refreshedOld.barcode}`,
            },
          });
        }
      }

      await tx.salesOrderBoxAllocation.deleteMany({
        where: { salesOrderItemId: item.id },
      });

      for (const [boxId, qty] of mergedByBox.entries()) {
        const locked = await tx.boxBatch.updateMany({
          where: { id: boxId, status: "ACTIVE", availableQty: { gte: qty } },
          data: {
            availableQty: { decrement: qty },
            reservedOrderQty: { increment: qty },
          },
        });
        if (locked.count !== 1) {
          throw new ConflictError(
            `Scanned box lacks ${qty} available unit(s) for ${item.product.sku}`
          );
        }
        const refreshed = await tx.boxBatch.findUniqueOrThrow({ where: { id: boxId } });
        assertBoxAccountingInvariant(refreshed);

        await tx.salesOrderBoxAllocation.create({
          data: {
            salesOrderItemId: item.id,
            boxBatchId: boxId,
            qtyReserved: qty,
          },
        });

        await tx.stockLedger.create({
          data: {
            boxBatchId: boxId,
            warehouseId: order.warehouseId,
            productId: item.productId,
            movementType: "RESERVE_ORDER",
            qtyDelta: -qty,
            availableAfter: refreshed.availableQty,
            referenceType: "SALES_ORDER_PACK",
            referenceId: order.id,
            actorId: params.actorId,
            note: `Packed ${order.orderNumber} from scanned box ${refreshed.barcode}`,
          },
        });
      }
    }

    await tx.salesOrderItem.update({
      where: { id: item.id },
      data: { qtyPacked: packed },
    });
  }

  const updatedOrder = await tx.salesOrder.update({
    where: { id: order.id },
    data: {
      status: "PACKED",
      courierName,
      trackingNumber,
    },
    include: {
      warehouse: true,
      items: { include: { product: true, allocations: { include: { boxBatch: true } } } },
    },
  });

  return { updatedOrder, touchedBarcodes: Array.from(touchedBarcodes) };
}

export async function packOrderWithTracking(params: {
  salesOrderId: string;
  courierName: string;
  trackingNumber: string;
  scannedBoxes: Array<{ barcode: string; qty: number }>;
  actorId: string;
}) {
  const { updatedOrder, touchedBarcodes } = await prisma.$transaction((tx) =>
    packOrderWithTrackingTx(tx, params)
  );
  await Promise.all(touchedBarcodes.map((b) => invalidateInventoryCaches(b)));
  return updatedOrder;
}
