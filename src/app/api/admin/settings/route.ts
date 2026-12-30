import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  MANAGER_OR_ADMIN_ROLES,
  SUPER_ADMIN_ONLY,
  hashPassword,
  requireRole,
} from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { ConflictError, handleApiError, NotFoundError } from "@/lib/errors";
import {
  processMedusaOutbox,
  pullFromMedusaNow,
  retrySyncLogById,
} from "@/services/medusa.service";

export async function GET() {
  try {
    const user = await requireRole(MANAGER_OR_ADMIN_ROLES);
    const isSuperAdmin = user.role === "SUPER_ADMIN";

    if (!isSuperAdmin) {
      const syncLogs = await prisma.medusaSyncLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 40,
        include: { warehouse: { select: { code: true } } },
      });
      return NextResponse.json({
        warehouses: [],
        users: [],
        config: null,
        syncLogs,
      });
    }

    const [warehouses, users, config, syncLogs] = await Promise.all([
      prisma.warehouse.findMany({ orderBy: { code: "asc" } }),
      prisma.user.findMany({
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          empCode: true,
          phone: true,
          defaultWarehouseId: true,
          isActive: true,
          createdAt: true,
        },
      }),
      prisma.systemConfig.findUnique({ where: { id: "default" } }),
      prisma.medusaSyncLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 40,
        include: { warehouse: { select: { code: true } } },
      }),
    ]);

    return NextResponse.json({
      warehouses,
      users,
      config: config
        ? {
            medusaBaseUrl: config.medusaBaseUrl,
            hasMedusaApiKey: Boolean(config.medusaApiKeyEncrypted),
            hasWebhookSecret: Boolean(config.medusaWebhookSecretEncrypted),
            stickerFormat: config.stickerFormat,
            companyName: config.companyName,
            companyGstin: config.companyGstin,
            companyStateCode: config.companyStateCode,
            companyAddress: config.companyAddress,
          }
        : null,
      syncLogs,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const createWarehouseSchema = z.object({
  action: z.literal("CREATE_WAREHOUSE"),
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(100),
  stateCode: z.string().length(2),
  gstin: z.string().optional(),
  address: z.string().optional(),
  medusaStockLocationId: z.string().optional(),
});

const updateWarehouseSchema = z.object({
  action: z.literal("UPDATE_WAREHOUSE"),
  warehouseId: z.string().min(1),
  name: z.string().min(2).max(100),
  stateCode: z.string().length(2),
  gstin: z.string().optional(),
  medusaStockLocationId: z.string().optional(),
  isActive: z.boolean(),
});

const createUserSchema = z.object({
  action: z.literal("CREATE_USER"),
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.enum([
    "SUPER_ADMIN",
    "WAREHOUSE_MANAGER",
    "INVENTORY_OPERATOR",
    "MECHANIC",
  ]),
  empCode: z.string().optional(),
  phone: z.string().optional(),
  defaultWarehouseId: z.string().optional(),
});

const updateUserSchema = z.object({
  action: z.literal("UPDATE_USER"),
  userId: z.string().min(1),
  name: z.string().min(2),
  role: z.enum([
    "SUPER_ADMIN",
    "WAREHOUSE_MANAGER",
    "INVENTORY_OPERATOR",
    "MECHANIC",
  ]),
  empCode: z.string().optional(),
  phone: z.string().optional(),
  defaultWarehouseId: z.string().optional(),
  isActive: z.boolean(),
});

const resetPasswordSchema = z.object({
  action: z.literal("RESET_USER_PASSWORD"),
  userId: z.string().min(1),
  newPassword: z.string().min(6),
});

const updateConfigSchema = z.object({
  action: z.literal("UPDATE_CONFIG"),
  medusaBaseUrl: z.string().min(3),
  medusaApiKey: z.string().optional(),
  medusaWebhookSecret: z.string().optional(),
  stickerFormat: z.enum(["50x25", "100x50"]).default("50x25"),
  companyName: z.string().min(2),
  companyGstin: z.string().min(15).max(15),
  companyStateCode: z.string().length(2),
  companyAddress: z.string().min(5),
});

const retrySyncSchema = z.object({
  action: z.enum(["RETRY_SYNC", "PROCESS_OUTBOX", "PULL_MEDUSA"]),
  syncLogId: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    await requireRole(MANAGER_OR_ADMIN_ROLES);
    const body = await request.json();

    if (body.action === "CREATE_WAREHOUSE") {
      await requireRole(SUPER_ADMIN_ONLY);
      const data = createWarehouseSchema.parse(body);
      const code = data.code.trim().toUpperCase();
      const existing = await prisma.warehouse.findUnique({ where: { code } });
      if (existing) throw new ConflictError(`Warehouse ${code} already exists`);

      const warehouse = await prisma.warehouse.create({
        data: {
          code,
          name: data.name.trim(),
          stateCode: data.stateCode,
          gstin: data.gstin?.trim() || null,
          address: data.address?.trim() || null,
          medusaStockLocationId: data.medusaStockLocationId?.trim() || null,
          isActive: true,
        },
      });
      return NextResponse.json({ warehouse }, { status: 201 });
    }

    if (body.action === "UPDATE_WAREHOUSE") {
      await requireRole(["SUPER_ADMIN"]);
      const data = updateWarehouseSchema.parse(body);
      const existing = await prisma.warehouse.findUnique({
        where: { id: data.warehouseId },
      });
      if (!existing) throw new NotFoundError("Warehouse not found");

      const warehouse = await prisma.warehouse.update({
        where: { id: data.warehouseId },
        data: {
          name: data.name.trim(),
          stateCode: data.stateCode,
          gstin: data.gstin?.trim() || null,
          medusaStockLocationId: data.medusaStockLocationId?.trim() || null,
          isActive: data.isActive,
        },
      });
      return NextResponse.json({ warehouse });
    }

    if (body.action === "CREATE_USER") {
      await requireRole(["SUPER_ADMIN"]);
      const data = createUserSchema.parse(body);
      const email = data.email.trim().toLowerCase();
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) throw new ConflictError(`User ${email} already exists`);

      const passwordHash = await hashPassword(data.password);
      const user = await prisma.user.create({
        data: {
          name: data.name.trim(),
          email,
          passwordHash,
          role: data.role,
          empCode: data.empCode?.trim().toUpperCase() || null,
          phone: data.phone?.trim() || null,
          defaultWarehouseId: data.defaultWarehouseId || null,
          isActive: true,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          empCode: true,
          phone: true,
          defaultWarehouseId: true,
          isActive: true,
        },
      });
      return NextResponse.json({ user }, { status: 201 });
    }

    if (body.action === "UPDATE_USER") {
      await requireRole(["SUPER_ADMIN"]);
      const data = updateUserSchema.parse(body);
      const existing = await prisma.user.findUnique({
        where: { id: data.userId },
      });
      if (!existing) throw new NotFoundError("User not found");

      const user = await prisma.user.update({
        where: { id: data.userId },
        data: {
          name: data.name.trim(),
          role: data.role,
          empCode: data.empCode?.trim().toUpperCase() || null,
          phone: data.phone?.trim() || null,
          defaultWarehouseId: data.defaultWarehouseId || null,
          isActive: data.isActive,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          empCode: true,
          phone: true,
          defaultWarehouseId: true,
          isActive: true,
        },
      });
      return NextResponse.json({ user });
    }

    if (body.action === "RESET_USER_PASSWORD") {
      await requireRole(["SUPER_ADMIN"]);
      const data = resetPasswordSchema.parse(body);
      const passwordHash = await hashPassword(data.newPassword);
      await prisma.user.update({
        where: { id: data.userId },
        data: { passwordHash },
      });
      return NextResponse.json({ ok: true });
    }

    if (body.action === "UPDATE_CONFIG") {
      await requireRole(["SUPER_ADMIN"]);
      const data = updateConfigSchema.parse(body);
      const updated = await prisma.systemConfig.upsert({
        where: { id: "default" },
        create: {
          id: "default",
          medusaBaseUrl: data.medusaBaseUrl.trim(),
          medusaApiKeyEncrypted: data.medusaApiKey
            ? encryptSecret(data.medusaApiKey)
            : null,
          medusaWebhookSecretEncrypted: data.medusaWebhookSecret
            ? encryptSecret(data.medusaWebhookSecret)
            : null,
          stickerFormat: data.stickerFormat,
          companyName: data.companyName.trim(),
          companyGstin: data.companyGstin.trim().toUpperCase(),
          companyStateCode: data.companyStateCode,
          companyAddress: data.companyAddress.trim(),
        },
        update: {
          medusaBaseUrl: data.medusaBaseUrl.trim(),
          ...(data.medusaApiKey
            ? { medusaApiKeyEncrypted: encryptSecret(data.medusaApiKey) }
            : {}),
          ...(data.medusaWebhookSecret
            ? {
                medusaWebhookSecretEncrypted: encryptSecret(
                  data.medusaWebhookSecret
                ),
              }
            : {}),
          stickerFormat: data.stickerFormat,
          companyName: data.companyName.trim(),
          companyGstin: data.companyGstin.trim().toUpperCase(),
          companyStateCode: data.companyStateCode,
          companyAddress: data.companyAddress.trim(),
        },
      });
      return NextResponse.json({ ok: true, medusaBaseUrl: updated.medusaBaseUrl });
    }

    const syncAction = retrySyncSchema.parse(body);
    if (syncAction.action === "PULL_MEDUSA") {
      const pullResult = await pullFromMedusaNow();
      return NextResponse.json(pullResult);
    }
    if (syncAction.action === "RETRY_SYNC" && syncAction.syncLogId) {
      const updated = await retrySyncLogById(syncAction.syncLogId);
      return NextResponse.json({ log: updated });
    }

    const results = await processMedusaOutbox(30);
    return NextResponse.json({ processed: results });
  } catch (err) {
    return handleApiError(err);
  }
}
