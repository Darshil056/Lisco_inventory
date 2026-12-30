import { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  computeSyncHash,
  decryptSecret,
  verifyMedusaHmac,
} from "@/lib/crypto";
import { logEvent } from "@/lib/logger";
import { invalidateInventoryCaches } from "@/lib/cache";
import { popRedisOutboxJobs, pushRedisOutboxJob } from "@/lib/redis";
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";

type DbClient = PrismaClient | Prisma.TransactionClient;

export async function getMedusaConfig(db: DbClient = prisma) {
  const cfg = await db.systemConfig.findUnique({ where: { id: "default" } });
  const baseUrl =
    cfg?.medusaBaseUrl || process.env.MEDUSA_BASE_URL || "internal://mock-medusa";
  let apiKey = process.env.MEDUSA_API_KEY || "";
  if (cfg?.medusaApiKeyEncrypted) {
    try {
      apiKey = decryptSecret(cfg.medusaApiKeyEncrypted);
    } catch {
      // keep env fallback
    }
  }
  let webhookSecret =
    process.env.MEDUSA_WEBHOOK_SECRET || "lisco-medusa-webhook-secret-key";
  if (cfg?.medusaWebhookSecretEncrypted) {
    try {
      webhookSecret = decryptSecret(cfg.medusaWebhookSecretEncrypted);
    } catch {
      // keep env fallback
    }
  }
  return { baseUrl, apiKey, webhookSecret };
}

/**
 * Computes sellable qty per SKU & Warehouse strictly from BoxBatch.availableQty.
 * Excludes reservedMechanicQty, reservedOrderQty, inTransitQty, soldQty, damagedQty.
 */
export async function computeSellableQty(
  db: DbClient,
  productId: string,
  warehouseId: string
): Promise<number> {
  const agg = await db.boxBatch.aggregate({
    where: {
      productId,
      warehouseId,
      status: "ACTIVE",
    },
    _sum: {
      availableQty: true,
    },
  });
  return agg._sum.availableQty ?? 0;
}

export async function enqueueMedusaStockSync(
  db: DbClient,
  params: {
    productId: string;
    warehouseId: string;
    eventType: string;
    reason?: string;
  }
) {
  const [product, warehouse, sellableQty] = await Promise.all([
    db.product.findUnique({ where: { id: params.productId } }),
    db.warehouse.findUnique({ where: { id: params.warehouseId } }),
    computeSellableQty(db, params.productId, params.warehouseId),
  ]);

  if (!product || !warehouse) return null;

  const payload = {
    sku: product.sku,
    medusaProductId: product.medusaProductId,
    medusaVariantId: product.medusaVariantId,
    medusaInventoryItemId: product.medusaInventoryItemId,
    warehouseCode: warehouse.code,
    medusaStockLocationId: warehouse.medusaStockLocationId,
    sellableQty,
    reason: params.reason ?? params.eventType,
    timestamp: new Date().toISOString(),
  };

  const payloadHash = computeSyncHash({
    sku: product.sku,
    warehouseCode: warehouse.code,
    sellableQty,
  });

  const syncLog = await db.medusaSyncLog.create({
    data: {
      direction: "PUSH",
      eventType: params.eventType,
      entityType: "INVENTORY_LEVEL",
      entityId: `${product.sku}:${warehouse.code}`,
      warehouseId: warehouse.id,
      payloadJson: payload,
      payloadHash,
      status: "PENDING",
      retryCount: 0,
    },
  });

  // Non-blocking Redis push; DB outbox guarantees durability even if Redis is offline
  void pushRedisOutboxJob(syncLog.id);
  return syncLog;
}

export async function enqueueMedusaFulfillmentSync(
  db: DbClient,
  params: {
    salesOrderId: string;
    warehouseId: string;
    medusaOrderId: string;
    courierName: string;
    trackingNumber: string;
    invoiceNo: string;
  }
) {
  const payload = {
    medusaOrderId: params.medusaOrderId,
    courierName: params.courierName,
    trackingNumber: params.trackingNumber,
    invoiceNo: params.invoiceNo,
    fulfillmentStatus: "DELIVERED",
    shippedAt: new Date().toISOString(),
  };
  const payloadHash = computeSyncHash(payload);

  const syncLog = await db.medusaSyncLog.create({
    data: {
      direction: "PUSH",
      eventType: "ORDER_FULFILLED",
      entityType: "SALES_ORDER",
      entityId: params.medusaOrderId,
      warehouseId: params.warehouseId,
      payloadJson: payload,
      payloadHash,
      status: "PENDING",
      retryCount: 0,
    },
  });

  void pushRedisOutboxJob(syncLog.id);
  return syncLog;
}

async function sendToMedusaApi(
  syncLog: {
    id: string;
    eventType: string;
    entityType: string;
    entityId: string;
    payloadJson: unknown;
  },
  config: { baseUrl: string; apiKey: string }
): Promise<void> {
  if (process.env.MEDUSA_SIMULATE_503 === "true") {
    throw new Error("Simulated Medusa 503 Service Unavailable");
  }

  // Built-in standalone mock mode when no external Medusa HTTP server URL is set
  if (config.baseUrl.startsWith("internal://")) {
    return;
  }

  const base = config.baseUrl.replace(/\/$/, "");
  const payload = (syncLog.payloadJson ?? {}) as Record<string, unknown>;
  let endpoint = `${base}/admin/inventory-items/sync`;
  let bodyPayload: Record<string, unknown> = payload;

  if (syncLog.entityType === "SALES_ORDER") {
    endpoint = `${base}/admin/orders/${encodeURIComponent(
      syncLog.entityId
    )}/fulfillments`;
  } else if (syncLog.entityType === "PRODUCT") {
    endpoint = `${base}/admin/products`;
  } else if (
    syncLog.entityType === "INVENTORY_LEVEL" &&
    typeof payload.medusaInventoryItemId === "string" &&
    payload.medusaInventoryItemId &&
    typeof payload.medusaStockLocationId === "string" &&
    payload.medusaStockLocationId
  ) {
    // Medusa v2 inventory item location-level endpoint
    endpoint = `${base}/admin/inventory-items/${encodeURIComponent(
      payload.medusaInventoryItemId
    )}/location-levels/${encodeURIComponent(payload.medusaStockLocationId)}`;
    bodyPayload = {
      stocked_quantity: payload.sellableQty,
      sku: payload.sku,
      warehouseCode: payload.warehouseCode,
    };
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
    },
    body: JSON.stringify(bodyPayload),
    signal: AbortSignal.timeout(4000),
  });

  if (!response.ok) {
    throw new Error(`Medusa API responded with HTTP ${response.status}`);
  }
}

let outboxRunPromise: Promise<Array<{ id: string; status: string; error?: string }>> | null =
  null;

export async function processMedusaOutbox(limit = 25) {
  if (outboxRunPromise) {
    return outboxRunPromise;
  }
  outboxRunPromise = runOutboxBatch(limit).finally(() => {
    outboxRunPromise = null;
  });
  return outboxRunPromise;
}

async function runOutboxBatch(limit: number) {
  const config = await getMedusaConfig(prisma);
  const redisIds = await popRedisOutboxJobs(limit);

  const dueLogs = await prisma.medusaSyncLog.findMany({
    where: {
      direction: "PUSH",
      OR: [
        ...(redisIds.length > 0 ? [{ id: { in: redisIds } }] : []),
        {
          status: { in: ["PENDING", "RETRYING"] },
          OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: new Date() } }],
        },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  const results: Array<{ id: string; status: string; error?: string }> = [];

  for (const log of dueLogs) {
    if (log.status === "SYNCED" || log.status === "SKIPPED") continue;
    // Atomic optimistic claim so concurrent processes never double-send the same outbox entry
    const claimed = await prisma.medusaSyncLog.updateMany({
      where: {
        id: log.id,
        status: log.status,
        updatedAt: log.updatedAt,
      },
      data: { updatedAt: new Date() },
    });
    if (claimed.count !== 1) continue;

    try {
      await sendToMedusaApi(log, config);
      await prisma.medusaSyncLog.update({
        where: { id: log.id },
        data: {
          status: "SYNCED",
          errorMessage: null,
          nextRetryAt: null,
        },
      });
      results.push({ id: log.id, status: "SYNCED" });
    } catch (err) {
      const nextRetry = log.retryCount + 1;
      const backoffSeconds = Math.min(300, Math.pow(2, nextRetry) * 5);
      const message = err instanceof Error ? err.message : "Unknown sync error";
      const nextStatus = nextRetry >= 8 ? "FAILED" : "RETRYING";

      await prisma.medusaSyncLog.update({
        where: { id: log.id },
        data: {
          status: nextStatus,
          retryCount: nextRetry,
          nextRetryAt:
            nextStatus === "RETRYING"
              ? new Date(Date.now() + backoffSeconds * 1000)
              : null,
          errorMessage: message,
        },
      });

      logEvent("warn", "medusa.sync.retry", {
        syncLogId: log.id,
        retryCount: nextRetry,
        error: message,
      });
      results.push({ id: log.id, status: nextStatus, error: message });
    }
  }

  return results;
}

export async function retrySyncLogById(syncLogId: string) {
  const log = await prisma.medusaSyncLog.findUnique({ where: { id: syncLogId } });
  if (!log) throw new NotFoundError("Sync log not found");

  const config = await getMedusaConfig(prisma);
  try {
    await sendToMedusaApi(log, config);
    return prisma.medusaSyncLog.update({
      where: { id: log.id },
      data: {
        status: "SYNCED",
        errorMessage: null,
        nextRetryAt: null,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sync failed";
    return prisma.medusaSyncLog.update({
      where: { id: log.id },
      data: {
        status: "RETRYING",
        retryCount: { increment: 1 },
        nextRetryAt: new Date(Date.now() + 15_000),
        errorMessage: message,
      },
    });
  }
}

export async function createProductInMedusaAndCache(params: {
  sku: string;
  title: string;
  hsn: string;
  gstRate: number;
  unitPrice: number;
  uom: string;
  productType?: "PRINTER" | "INK" | "SPARE_PART";
  description?: string;
  specifications?: Array<{ item: string; specification: string }>;
  imageDataUrl?: string | null;
}) {
  const sku = params.sku.trim().toUpperCase();
  const existing = await prisma.product.findUnique({ where: { sku } });
  if (existing) {
    throw new ConflictError(`Product SKU ${sku} already exists`);
  }

  const config = await getMedusaConfig(prisma);
  let medusaProductId = `med_prod_${sku.toLowerCase().replace(/[^a-z0-9]/g, "_")}`;
  let medusaVariantId = `med_var_${sku.toLowerCase().replace(/[^a-z0-9]/g, "_")}`;
  const medusaInventoryItemId = `med_inv_${sku.toLowerCase().replace(/[^a-z0-9]/g, "_")}`;
  let medusaSyncFailure: string | null = null;

  const medusaPayload = {
    title: params.title.trim(),
    variants: [
      {
        title: "Default",
        sku,
        prices: [
          { amount: Math.round(params.unitPrice * 100), currency_code: "inr" },
        ],
      },
    ],
  };

  if (!config.baseUrl.startsWith("internal://")) {
    try {
      const res = await fetch(
        `${config.baseUrl.replace(/\/$/, "")}/admin/products`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(config.apiKey
              ? { Authorization: `Bearer ${config.apiKey}` }
              : {}),
          },
          body: JSON.stringify(medusaPayload),
          signal: AbortSignal.timeout(1500),
        }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          product?: { id?: string; variants?: Array<{ id?: string }> };
        };
        if (json.product?.id) medusaProductId = json.product.id;
        if (json.product?.variants?.[0]?.id) {
          medusaVariantId = json.product.variants[0].id;
        }
      } else {
        medusaSyncFailure = `Medusa product push HTTP ${res.status}`;
      }
    } catch (err) {
      medusaSyncFailure =
        err instanceof Error ? err.message : "Medusa unreachable during product create";
    }
  }

  const syncHash = computeSyncHash({
    sku,
    title: params.title.trim(),
    hsn: params.hsn.trim(),
    gstRate: params.gstRate,
    unitPrice: params.unitPrice,
  });

  const product = await prisma.product.create({
    data: {
      sku,
      title: params.title.trim(),
      hsn: params.hsn.trim(),
      gstRate: params.gstRate,
      unitPrice: params.unitPrice,
      uom: params.uom || "NOS",
      productType: params.productType ?? "SPARE_PART",
      description: params.description?.trim() || null,
      specifications: params.specifications ?? undefined,
      imageDataUrl: params.imageDataUrl || null,
      medusaProductId,
      medusaVariantId,
      medusaInventoryItemId,
      syncHash,
    },
  });

  if (medusaSyncFailure) {
    const syncLog = await prisma.medusaSyncLog.create({
      data: {
        direction: "PUSH",
        eventType: "PRODUCT_CREATE",
        entityType: "PRODUCT",
        entityId: product.sku,
        payloadJson: medusaPayload as Prisma.InputJsonValue,
        payloadHash: syncHash,
        status: "RETRYING",
        retryCount: 1,
        nextRetryAt: new Date(Date.now() + 15_000),
        errorMessage: medusaSyncFailure,
      },
    });
    void pushRedisOutboxJob(syncLog.id);
  }

  return product;
}

export async function pullFromMedusaNow() {
  const config = await getMedusaConfig(prisma);
  if (config.baseUrl.startsWith("internal://")) {
    const payload = { mode: "internal-mock", syncedAt: new Date().toISOString() };
    await prisma.medusaSyncLog.create({
      data: {
        direction: "PULL",
        eventType: "MANUAL_CATALOG_ORDER_PULL",
        entityType: "SYSTEM",
        entityId: "MEDUSA_V2",
        payloadJson: payload as Prisma.InputJsonValue,
        payloadHash: computeSyncHash(payload),
        status: "SYNCED",
      },
    });
    return {
      mode: "internal-mock",
      productsPulled: 0,
      ordersChecked: 0,
      message: "Standalone mock Medusa mode active; local catalog & orders are current.",
    };
  }

  const base = config.baseUrl.replace(/\/$/, "");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
  };

  let productsPulled = 0;
  let ordersChecked = 0;

  const prodRes = await fetch(`${base}/admin/products?limit=100`, {
    headers,
    signal: AbortSignal.timeout(4000),
  });
  if (!prodRes.ok) {
    throw new Error(`Medusa /admin/products returned HTTP ${prodRes.status}`);
  }
  const prodJson = (await prodRes.json()) as {
    products?: Array<{
      id?: string;
      title?: string;
      variants?: Array<{ id?: string; sku?: string }>;
    }>;
  };
  for (const mp of prodJson.products ?? []) {
    const firstVar = mp.variants?.[0];
    const sku = firstVar?.sku?.trim().toUpperCase();
    if (!sku || !mp.title) continue;
    const syncHash = computeSyncHash({
      sku,
      title: mp.title,
      hsn: "84439959",
      gstRate: 18,
      unitPrice: 0,
    });
    await prisma.product.upsert({
      where: { sku },
      create: {
        sku,
        title: mp.title,
        medusaProductId: mp.id ?? null,
        medusaVariantId: firstVar?.id ?? null,
        syncHash,
      },
      update: {
        title: mp.title,
        medusaProductId: mp.id ?? undefined,
        medusaVariantId: firstVar?.id ?? undefined,
        syncHash,
      },
    });
    productsPulled += 1;
  }

  const ordRes = await fetch(`${base}/admin/orders?limit=50`, {
    headers,
    signal: AbortSignal.timeout(4000),
  });
  if (ordRes.ok) {
    const ordJson = (await ordRes.json()) as { orders?: unknown[] };
    ordersChecked = ordJson.orders?.length ?? 0;
  }

  const summary = {
    productsPulled,
    ordersChecked,
    pulledAt: new Date().toISOString(),
  };
  await prisma.medusaSyncLog.create({
    data: {
      direction: "PULL",
      eventType: "MANUAL_CATALOG_ORDER_PULL",
      entityType: "SYSTEM",
      entityId: "MEDUSA_V2",
      payloadJson: summary as Prisma.InputJsonValue,
      payloadHash: computeSyncHash(summary),
      status: "SYNCED",
    },
  });

  return { mode: "medusa-v2", ...summary };
}

export async function handleInboundMedusaWebhook(
  rawBody: string,
  signatureHeader: string | null
) {
  const config = await getMedusaConfig(prisma);
  const valid = verifyMedusaHmac(rawBody, signatureHeader, config.webhookSecret);
  if (!valid) {
    throw new UnauthorizedError("Invalid Medusa webhook HMAC signature");
  }

  let payload: { event: string; data: Record<string, unknown> };
  try {
    payload = JSON.parse(rawBody) as {
      event: string;
      data: Record<string, unknown>;
    };
  } catch {
    throw new ValidationError("Invalid JSON webhook payload");
  }
  const payloadHash = computeSyncHash(payload);

  if (payload.event === "product.created" || payload.event === "product.updated") {
    const data = payload.data as {
      id?: string;
      sku: string;
      title: string;
      hsn?: string;
      gstRate?: number;
      unitPrice?: number;
      medusaProductId?: string;
      medusaVariantId?: string;
      medusaInventoryItemId?: string;
    };

    const sku = String(data.sku).trim().toUpperCase();
    const productSyncHash = computeSyncHash({
      sku,
      title: data.title,
      hsn: data.hsn ?? "84439959",
      gstRate: data.gstRate ?? 18,
      unitPrice: data.unitPrice ?? 0,
    });

    const existingProduct = await prisma.product.findUnique({ where: { sku } });
    if (existingProduct && existingProduct.syncHash === productSyncHash) {
      await prisma.medusaSyncLog.create({
        data: {
          direction: "PULL",
          eventType: payload.event,
          entityType: "PRODUCT",
          entityId: sku,
          payloadJson: payload as Prisma.InputJsonValue,
          payloadHash,
          status: "SKIPPED",
        },
      });
      return { skipped: true, reason: "Product syncHash unchanged" };
    }

    const product = await prisma.product.upsert({
      where: { sku },
      create: {
        sku,
        title: data.title,
        hsn: data.hsn ?? "84439959",
        gstRate: data.gstRate ?? 18,
        unitPrice: data.unitPrice ?? 0,
        medusaProductId: data.medusaProductId ?? data.id ?? null,
        medusaVariantId: data.medusaVariantId ?? null,
        medusaInventoryItemId: data.medusaInventoryItemId ?? null,
        syncHash: productSyncHash,
      },
      update: {
        title: data.title,
        ...(data.hsn ? { hsn: data.hsn } : {}),
        ...(data.gstRate !== undefined ? { gstRate: data.gstRate } : {}),
        ...(data.unitPrice !== undefined ? { unitPrice: data.unitPrice } : {}),
        medusaProductId: data.medusaProductId ?? data.id ?? undefined,
        medusaVariantId: data.medusaVariantId ?? undefined,
        syncHash: productSyncHash,
      },
    });

    await prisma.medusaSyncLog.create({
      data: {
        direction: "PULL",
        eventType: payload.event,
        entityType: "PRODUCT",
        entityId: product.sku,
        payloadJson: payload as Prisma.InputJsonValue,
        payloadHash,
        status: "SYNCED",
      },
    });
    return { skipped: false, product };
  }

  if (payload.event === "order.placed") {
    const orderData = payload.data as {
      medusaOrderId: string;
      orderNumber: string;
      warehouseCode?: string;
      warehouseId?: string;
      medusaStockLocationId?: string;
      customerName: string;
      customerPhone?: string;
      customerEmail?: string;
      customerGstin?: string;
      shippingAddress: string;
      placeOfSupplyStateCode?: string;
      items: Array<{ sku: string; qty: number; unitPrice?: number }>;
    };

    const existingOrder = await prisma.salesOrder.findUnique({
      where: { medusaOrderId: orderData.medusaOrderId },
    });
    if (existingOrder) {
      return { skipped: true, reason: "Order already locked locally", order: existingOrder };
    }

    const result = await prisma.$transaction(async (tx) => {
      const warehouse = await tx.warehouse.findFirst({
        where: orderData.warehouseId
          ? { id: orderData.warehouseId }
          : orderData.warehouseCode
          ? { code: orderData.warehouseCode }
          : orderData.medusaStockLocationId
          ? { medusaStockLocationId: orderData.medusaStockLocationId }
          : { isActive: true },
      });
      if (!warehouse) throw new NotFoundError("Target warehouse for Medusa order not found");

      const systemActor = await tx.user.findFirst({
        where: { role: "SUPER_ADMIN", isActive: true },
      });
      if (!systemActor) throw new NotFoundError("No active admin actor for order lock");

      const order = await tx.salesOrder.create({
        data: {
          medusaOrderId: orderData.medusaOrderId,
          orderNumber: orderData.orderNumber,
          warehouseId: warehouse.id,
          customerName: orderData.customerName,
          customerPhone: orderData.customerPhone ?? null,
          customerEmail: orderData.customerEmail ?? null,
          customerGstin: orderData.customerGstin ?? null,
          shippingAddress: orderData.shippingAddress,
          placeOfSupplyStateCode: orderData.placeOfSupplyStateCode ?? warehouse.stateCode,
          status: "RESERVED",
          syncHash: payloadHash,
        },
      });

      const affectedProductIds: string[] = [];

      for (const item of orderData.items) {
        const product = await tx.product.findUnique({
          where: { sku: item.sku.trim().toUpperCase() },
        });
        if (!product) throw new NotFoundError(`SKU ${item.sku} not found`);
        affectedProductIds.push(product.id);

        const orderItem = await tx.salesOrderItem.create({
          data: {
            salesOrderId: order.id,
            productId: product.id,
            qtyOrdered: item.qty,
            qtyReserved: 0,
            qtyPacked: 0,
            unitPrice: item.unitPrice ?? product.unitPrice,
          },
        });

        let remainingToReserve = item.qty;
        const candidateBoxes = await tx.boxBatch.findMany({
          where: {
            warehouseId: warehouse.id,
            productId: product.id,
            status: "ACTIVE",
            availableQty: { gt: 0 },
          },
          orderBy: { createdAt: "asc" },
        });

        for (const box of candidateBoxes) {
          if (remainingToReserve <= 0) break;
          const take = Math.min(remainingToReserve, box.availableQty);

          const updated = await tx.boxBatch.updateMany({
            where: { id: box.id, status: "ACTIVE", availableQty: { gte: take } },
            data: {
              availableQty: { decrement: take },
              reservedOrderQty: { increment: take },
            },
          });
          if (updated.count !== 1) {
            throw new ConflictError(`Concurrent stock change on box ${box.barcode}`);
          }

          const refreshed = await tx.boxBatch.findUniqueOrThrow({ where: { id: box.id } });
          const sum =
            refreshed.availableQty +
            refreshed.reservedMechanicQty +
            refreshed.reservedOrderQty +
            refreshed.inTransitQty +
            refreshed.soldQty +
            refreshed.damagedQty;
          if (refreshed.initialQty !== sum) {
            throw new ConflictError(`Box accounting invariant violated on ${refreshed.barcode}`);
          }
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
              referenceId: order.id,
              actorId: systemActor.id,
              note: `Medusa Order ${order.orderNumber} reservation`,
            },
          });

          remainingToReserve -= take;
        }

        if (remainingToReserve > 0) {
          throw new ConflictError(
            `Insufficient available stock in ${warehouse.code} for SKU ${product.sku} (short by ${remainingToReserve})`
          );
        }

        await tx.salesOrderItem.update({
          where: { id: orderItem.id },
          data: { qtyReserved: item.qty },
        });
      }

      for (const productId of new Set(affectedProductIds)) {
        await enqueueMedusaStockSync(tx, {
          productId,
          warehouseId: warehouse.id,
          eventType: "ORDER_RESERVED",
          reason: `Order ${order.orderNumber} placed`,
        });
      }

      await tx.medusaSyncLog.create({
        data: {
          direction: "PULL",
          eventType: "order.placed",
          entityType: "SALES_ORDER",
          entityId: order.medusaOrderId,
          warehouseId: warehouse.id,
          payloadJson: payload as Prisma.InputJsonValue,
          payloadHash,
          status: "SYNCED",
        },
      });

      return order;
    });

    await invalidateInventoryCaches();
    void processMedusaOutbox();
    return { skipped: false, order: result };
  }

  if (payload.event === "order.cancelled") {
    const { medusaOrderId } = payload.data as { medusaOrderId: string };
    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUnique({
        where: { medusaOrderId },
        include: {
          items: { include: { allocations: true } },
        },
      });
      if (!order) throw new NotFoundError(`Order ${medusaOrderId} not found`);
      if (order.status === "CANCELLED") {
        return { alreadyCancelled: true, order };
      }
      if (order.status === "DISPATCHED" || order.status === "DELIVERED") {
        throw new ConflictError("Cannot cancel an already dispatched/invoiced order");
      }

      const systemActor = await tx.user.findFirst({
        where: { role: "SUPER_ADMIN", isActive: true },
      });
      if (!systemActor) throw new NotFoundError("No active admin actor");

      const affectedProducts = new Set<string>();

      for (const item of order.items) {
        affectedProducts.add(item.productId);
        for (const alloc of item.allocations) {
          const toRelease = alloc.qtyReserved - alloc.qtyDispatched;
          if (toRelease <= 0) continue;

          const updated = await tx.boxBatch.updateMany({
            where: { id: alloc.boxBatchId, reservedOrderQty: { gte: toRelease } },
            data: {
              reservedOrderQty: { decrement: toRelease },
              availableQty: { increment: toRelease },
              status: "ACTIVE",
            },
          });
          if (updated.count !== 1) {
            throw new ConflictError("Failed to release order reservation atomically");
          }

          const refreshed = await tx.boxBatch.findUniqueOrThrow({
            where: { id: alloc.boxBatchId },
          });
          const sum =
            refreshed.availableQty +
            refreshed.reservedMechanicQty +
            refreshed.reservedOrderQty +
            refreshed.inTransitQty +
            refreshed.soldQty +
            refreshed.damagedQty;
          if (refreshed.initialQty !== sum) {
            throw new ConflictError(`Box accounting invariant violated on ${refreshed.barcode}`);
          }

          await tx.stockLedger.create({
            data: {
              boxBatchId: alloc.boxBatchId,
              warehouseId: order.warehouseId,
              productId: item.productId,
              movementType: "RELEASE_ORDER",
              qtyDelta: toRelease,
              availableAfter: refreshed.availableQty,
              referenceType: "SALES_ORDER",
              referenceId: order.id,
              actorId: systemActor.id,
              note: `Released on cancellation of ${order.orderNumber}`,
            },
          });
        }
      }

      const updatedOrder = await tx.salesOrder.update({
        where: { id: order.id },
        data: { status: "CANCELLED", syncHash: payloadHash },
      });

      for (const productId of affectedProducts) {
        await enqueueMedusaStockSync(tx, {
          productId,
          warehouseId: order.warehouseId,
          eventType: "ORDER_CANCELLED",
          reason: `Order ${order.orderNumber} cancelled`,
        });
      }

      await tx.medusaSyncLog.create({
        data: {
          direction: "PULL",
          eventType: "order.cancelled",
          entityType: "SALES_ORDER",
          entityId: order.medusaOrderId,
          warehouseId: order.warehouseId,
          payloadJson: payload as Prisma.InputJsonValue,
          payloadHash,
          status: "SYNCED",
        },
      });

      return { alreadyCancelled: false, order: updatedOrder };
    });

    await invalidateInventoryCaches();
    void processMedusaOutbox();
    return { skipped: false, ...result };
  }

  return { skipped: true, reason: `Unhandled webhook event ${payload.event}` };
}
