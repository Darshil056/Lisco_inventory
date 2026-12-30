import fs from "node:fs/promises";
import path from "node:path";
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const SEEDED_WAREHOUSE_CODES = ["WH-AMD", "WH-SRT"];
const SEEDED_USER_EMAILS = [
  "admin@lisco.in",
  "manager@lisco.in",
  "operator@lisco.in",
  "sanju@lisco.in",
  "ramesh@lisco.in",
];
const SEEDED_PRODUCT_SKUS = [
  "KNC-INK-C1L",
  "KNC-INK-K1L",
  "PRT-FUSER-X9",
  "PRT-ROLL-P2",
];

async function cleanAndReset() {
  console.log("Cleaning transactional and test pollution tables from lisco_crm...");

  await prisma.$transaction(async (tx) => {
    await tx.privateFile.deleteMany({});
    await tx.salesInvoiceLine.deleteMany({});
    await tx.billingConfirmationRequest.deleteMany({});
    await tx.salesInvoice.deleteMany({});
    await tx.salesOrderBoxAllocation.deleteMany({});
    await tx.salesOrderItem.deleteMany({});
    await tx.salesOrder.deleteMany({});
    await tx.mechanicCustodyItem.deleteMany({});
    await tx.mechanicPartRequest.deleteMany({});
    await tx.serviceTicket.deleteMany({});
    await tx.warehouseTransfer.deleteMany({});
    await tx.stockLedger.deleteMany({});
    await tx.boxBatch.updateMany({ data: { parentBoxId: null } });
    await tx.boxBatch.deleteMany({});
    await tx.medusaSyncLog.deleteMany({});

    await tx.product.deleteMany({
      where: { sku: { notIn: SEEDED_PRODUCT_SKUS } },
    });
    await tx.user.deleteMany({
      where: { email: { notIn: SEEDED_USER_EMAILS } },
    });
    await tx.warehouse.deleteMany({
      where: { code: { notIn: SEEDED_WAREHOUSE_CODES } },
    });
  });

  // Clean generated private invoice PDFs so storage matches clean DB
  const invoicesDir = path.join(process.cwd(), "storage", "invoices");
  try {
    const entries = await fs.readdir(invoicesDir);
    await Promise.all(
      entries
        .filter((f) => f.endsWith(".pdf"))
        .map((f) => fs.unlink(path.join(invoicesDir, f)).catch(() => {}))
    );
  } catch {
    // directory may not exist yet
  }

  console.log("Re-seeding clean Lisco CRM baseline...");
  execSync("npm run db:seed", { stdio: "inherit" });

  const [wh, u, prod, boxes, tkt] = await Promise.all([
    prisma.warehouse.count(),
    prisma.user.count(),
    prisma.product.count(),
    prisma.boxBatch.count(),
    prisma.serviceTicket.count(),
  ]);
  console.log("Clean baseline ready:", { wh, u, prod, boxes, tkt });
}

cleanAndReset()
  .catch((err) => {
    console.error("db:reset:clean failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
