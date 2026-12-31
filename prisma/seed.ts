import { PrismaClient } from "@prisma/client";
import bcrypt from "bcrypt";

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash("Lisco@2026", 10);

  // 1. System Config
  await prisma.systemConfig.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      medusaBaseUrl: process.env.MEDUSA_BASE_URL || "internal://mock-medusa",
      stickerFormat: "50x25",
      companyName: "Lisco Systems Pvt. Ltd.",
      companyGstin: "24AABCL1234F1Z5",
      companyStateCode: "24",
      companyAddress: "Plot 42, GIDC Electronics Estate, Ahmedabad, Gujarat 380015",
    },
    update: {},
  });

  // 2. Warehouses (2 warehouses mapped to Medusa stock locations)
  const whAmd = await prisma.warehouse.upsert({
    where: { code: "WH-AMD" },
    create: {
      code: "WH-AMD",
      name: "Ahmedabad Main Hub",
      stateCode: "24",
      gstin: "24AABCL1234F1Z5",
      address: "Plot 42, GIDC Electronics Estate, Ahmedabad, GJ 380015",
      medusaStockLocationId: "sloc_amd_01",
      isActive: true,
    },
    update: {},
  });

  const whSrt = await prisma.warehouse.upsert({
    where: { code: "WH-SRT" },
    create: {
      code: "WH-SRT",
      name: "Surat Branch Warehouse",
      stateCode: "24",
      gstin: "24AABCL1234F1Z5",
      address: "Ring Road Tech Park, Surat, GJ 395002",
      medusaStockLocationId: "sloc_srt_02",
      isActive: true,
    },
    update: {},
  });

  // 3. Users: Super Admin, Warehouse Manager, Inventory Operator, 2 Mechanics
  const superAdmin = await prisma.user.upsert({
    where: { email: "admin@lisco.in" },
    create: {
      name: "Rajesh Patel (Super Admin)",
      email: "admin@lisco.in",
      passwordHash,
      role: "SUPER_ADMIN",
      empCode: "ADM-01",
      phone: "9825000001",
      defaultWarehouseId: whAmd.id,
      isActive: true,
    },
    update: {},
  });

  await prisma.user.upsert({
    where: { email: "manager@lisco.in" },
    create: {
      name: "Vikram Shah (WH Manager)",
      email: "manager@lisco.in",
      passwordHash,
      role: "WAREHOUSE_MANAGER",
      empCode: "MGR-01",
      phone: "9825000002",
      defaultWarehouseId: whAmd.id,
      isActive: true,
    },
    update: {},
  });

  await prisma.user.upsert({
    where: { email: "operator@lisco.in" },
    create: {
      name: "Kiran Desai (WH-AMD Operator)",
      email: "operator@lisco.in",
      passwordHash,
      role: "INVENTORY_OPERATOR",
      empCode: "OPR-01",
      phone: "9825000003",
      defaultWarehouseId: whAmd.id,
      isActive: true,
    },
    update: {
      defaultWarehouseId: whAmd.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "operator.srt@lisco.in" },
    create: {
      name: "Neha Joshi (WH-SRT Operator)",
      email: "operator.srt@lisco.in",
      passwordHash,
      role: "INVENTORY_OPERATOR",
      empCode: "OPR-02",
      phone: "9825000004",
      defaultWarehouseId: whSrt.id,
      isActive: true,
    },
    update: {
      defaultWarehouseId: whSrt.id,
    },
  });

  const mechSanju = await prisma.user.upsert({
    where: { email: "sanju@lisco.in" },
    create: {
      name: "Sanju Verma",
      email: "sanju@lisco.in",
      passwordHash,
      role: "MECHANIC",
      empCode: "MECH-01",
      phone: "9825000101",
      defaultWarehouseId: whAmd.id,
      isActive: true,
    },
    update: {},
  });

  const mechRamesh = await prisma.user.upsert({
    where: { email: "ramesh@lisco.in" },
    create: {
      name: "Ramesh Solanki",
      email: "ramesh@lisco.in",
      passwordHash,
      role: "MECHANIC",
      empCode: "MECH-02",
      phone: "9825000102",
      defaultWarehouseId: whSrt.id,
      isActive: true,
    },
    update: {},
  });

  // 4. Sample Catalog Products (Printers, Inks, Spare Parts)
  const products = [
    {
      sku: "KNC-INK-C1L",
      title: "Konica Cyan Ink (1L)",
      hsn: "32151990",
      gstRate: 18,
      unitPrice: 4500,
      uom: "BTL",
      medusaProductId: "med_prod_knc_c1l",
      medusaVariantId: "med_var_knc_c1l",
    },
    {
      sku: "KNC-INK-K1L",
      title: "Konica Black Ink (1L)",
      hsn: "32151990",
      gstRate: 18,
      unitPrice: 4500,
      uom: "BTL",
      medusaProductId: "med_prod_knc_k1l",
      medusaVariantId: "med_var_knc_k1l",
    },
    {
      sku: "PRT-FUSER-X9",
      title: "Lisco Industrial Fuser Assembly X9",
      hsn: "84439959",
      gstRate: 18,
      unitPrice: 18000,
      uom: "NOS",
      medusaProductId: "med_prod_fuser_x9",
      medusaVariantId: "med_var_fuser_x9",
    },
    {
      sku: "PRT-ROLL-P2",
      title: "High-Temp Pressure Roller P2",
      hsn: "84439959",
      gstRate: 18,
      unitPrice: 1200,
      uom: "NOS",
      medusaProductId: "med_prod_roll_p2",
      medusaVariantId: "med_var_roll_p2",
    },
  ];

  for (const p of products) {
    await prisma.product.upsert({
      where: { sku: p.sku },
      create: p,
      update: {},
    });
  }

  // 5. Sample Service Tickets for Mechanics
  await prisma.serviceTicket.upsert({
    where: { ticketNo: "TKT-2026-00001" },
    create: {
      ticketNo: "TKT-2026-00001",
      customerName: "Apex Packaging Pvt Ltd",
      customerPhone: "9898011223",
      customerAddress: "Vatva Industrial Estate Phase II, Ahmedabad",
      customerStateCode: "24",
      customerGstin: "24AABCA4455K1Z9",
      printerModel: "Konica Minolta AccurioPress C4070",
      issueSummary: "Fuser assembly heating fault & ink feed calibration",
      mechanicId: mechSanju.id,
      warehouseId: whAmd.id,
      status: "OPEN",
    },
    update: {},
  });

  await prisma.serviceTicket.upsert({
    where: { ticketNo: "TKT-2026-00002" },
    create: {
      ticketNo: "TKT-2026-00002",
      customerName: "PrintMax Commercial Press",
      customerPhone: "9898044556",
      customerAddress: "Udhna Magdalla Road, Surat",
      customerStateCode: "24",
      customerGstin: "24AABCP7788M1Z2",
      printerModel: "Lisco Wide-Format UV-3200",
      issueSummary: "Roller alignment & cyan head flush",
      mechanicId: mechRamesh.id,
      warehouseId: whSrt.id,
      status: "OPEN",
    },
    update: {},
  });

  // Ensure initial box seed if DB has zero boxes so dashboard immediately has data
  const boxCount = await prisma.boxBatch.count();
  if (boxCount === 0) {
    const prodCyan = await prisma.product.findUniqueOrThrow({
      where: { sku: "KNC-INK-C1L" },
    });
    const prodInk = await prisma.product.findUniqueOrThrow({
      where: { sku: "KNC-INK-K1L" },
    });
    const prodFuser = await prisma.product.findUniqueOrThrow({
      where: { sku: "PRT-FUSER-X9" },
    });
    const prodRoller = await prisma.product.findUniqueOrThrow({
      where: { sku: "PRT-ROLL-P2" },
    });

    const seedBoxes = [
      { barcode: "BX-2026-00001", product: prodInk, qty: 10 },
      { barcode: "BX-2026-00002", product: prodFuser, qty: 4 },
      { barcode: "BX-2026-00003", product: prodRoller, qty: 12 },
      { barcode: "BX-2026-00004", product: prodCyan, qty: 8 },
    ];

    for (const item of seedBoxes) {
      const box = await prisma.boxBatch.create({
        data: {
          barcode: item.barcode,
          warehouseId: whAmd.id,
          productId: item.product.id,
          initialQty: item.qty,
          availableQty: item.qty,
          status: "ACTIVE",
          lotNo: "LOT-2026-12",
          createdById: superAdmin.id,
        },
      });
      await prisma.stockLedger.create({
        data: {
          boxBatchId: box.id,
          warehouseId: whAmd.id,
          productId: item.product.id,
          movementType: "RECEIPT",
          qtyDelta: item.qty,
          availableAfter: item.qty,
          referenceType: "SEED",
          referenceId: box.id,
          actorId: superAdmin.id,
          note: "Initial opening warehouse stock",
        },
      });
    }
  }

  // Default Invoice Templates (Payment Terms)
  const templates = [
    {
      name: "Full Payment (100%)",
      paymentTerms: "100% Full Payment on Invoice",
      advancePercent: 100,
      notes: "Thank you for your business. Full payment received.",
      isDefault: true,
    },
    {
      name: "50% Advance / 50% Delivery",
      paymentTerms: "50% Advance with Order, 50% on Delivery",
      advancePercent: 50,
      notes: "Dispatch begins after 50% advance payment. Remaining 50% due at delivery.",
      isDefault: false,
    },
    {
      name: "30% Advance / 70% Balance",
      paymentTerms: "30% Advance, 70% Balance After Delivery",
      advancePercent: 30,
      notes: "Balance 70% payable within 7 days of delivery.",
      isDefault: false,
    },
    {
      name: "Partial / Pay Later",
      paymentTerms: "Custom Partial Payment — Balance Due Later",
      advancePercent: 0,
      notes: "Please clear remaining balance as per agreed schedule.",
      isDefault: false,
    },
  ];
  for (const tpl of templates) {
    await prisma.invoiceTemplate.upsert({
      where: { name: tpl.name },
      create: tpl,
      update: {},
    });
  }

  console.log("Seeded Lisco CRM database successfully.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
