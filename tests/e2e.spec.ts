import fs from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import {
  captureDbBaseline,
  restoreDbBaseline,
  type DbBaseline,
} from "./test-cleanup";

const e2ePrisma = new PrismaClient();
let e2eBaseline: DbBaseline;

test.describe("Lisco CRM — Full E2E Security, Flow A & Flow B (Desktop 1440x900 & Mobile 390x844)", () => {
  test.beforeAll(async () => {
    e2eBaseline = await captureDbBaseline(e2ePrisma);
  });
  test("Security & Zero-Trust RBAC: unauthenticated files fail, MECHANIC blocked with 403 on admin routes", async ({
    request,
    browser,
  }) => {
    const unauthFile = await request.get("/api/files/nonexistent-file-id");
    expect([401, 403]).toContain(unauthFile.status());

    const mechCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const mechPage = await mechCtx.newPage();
    await mechPage.goto("/login");
    // Verify password show/hide toggle & inline error on bad credentials
    await mechPage.locator("#email").fill("sanju@lisco.in");
    await mechPage.locator("#password").fill("WrongPass");
    await mechPage.getByRole("button", { name: "Show password" }).click();
    await expect(mechPage.locator("#password")).toHaveAttribute("type", "text");
    await mechPage.getByRole("button", { name: "Hide password" }).click();
    await mechPage.getByRole("button", { name: "Sign in" }).click();
    await expect(
      mechPage.getByRole("alert").filter({ hasText: /Invalid email or password/i })
    ).toBeVisible();

    await mechPage.getByRole("button", { name: /Field Mechanic/i }).click();
    await mechPage.getByRole("button", { name: "Sign in" }).click();
    await mechPage.waitForURL("**/mechanic/tickets");

    // Verify HTTP session cookie is not forced Secure over HTTP
    const mechCookies = await mechCtx.cookies();
    const sessionCookie = mechCookies.find((c) => c.name === "lisco_session");
    expect(sessionCookie?.value).toBeTruthy();
    expect(sessionCookie?.secure).toBe(false);

    const adminPageRes = await mechPage.request.get("/admin/dashboard");
    expect(adminPageRes.status()).toBe(403);

    for (const forbiddenEndpoint of [
      "/api/boxes/scan?barcode=BX-2026-00001",
      "/api/inventory/intake",
      "/api/transfers",
      "/api/orders/dispatch",
      "/api/invoices",
      "/api/mechanics/requests",
      "/api/mechanics/reconcile",
      "/api/admin/reports",
    ]) {
      const apiRes = await mechPage.request.get(forbiddenEndpoint);
      expect(apiRes.status()).toBe(403);
    }

    const mechAdjustRes = await mechPage.request.post("/api/boxes/scan", {
      data: {
        action: "ADJUST_STOCK",
        boxId: "nonexistent",
        mode: "ADD",
        qty: 1,
        reason: "Unauthorized attempt",
      },
    });
    expect(mechAdjustRes.status()).toBe(403);

    // Verify 1-tap Logout in MechanicShell clears session cookie & blocks Back/session
    await mechPage.getByRole("button", { name: "Sign out" }).click();
    await mechPage.waitForURL("**/login");
    const afterMechLogout = await mechPage.request.get("/api/auth/logout");
    expect(afterMechLogout.status()).toBe(401);

    await mechCtx.close();

    // INVENTORY_OPERATOR is blocked (403) from altering system settings
    const opCtx = await browser.newContext();
    const opPage = await opCtx.newPage();
    await opPage.goto("/login");
    await opPage.getByRole("button", { name: /Warehouse Operator/i }).click();
    await opPage.getByRole("button", { name: "Sign in" }).click();
    await opPage.waitForURL("**/admin/dashboard");

    const opSettingsRes = await opPage.request.post("/api/admin/settings", {
      data: {
        action: "CREATE_WAREHOUSE",
        code: "WH-UNAUTH",
        name: "Unauthorized",
        stateCode: "24",
      },
    });
    expect(opSettingsRes.status()).toBe(403);
    await opCtx.close();

    // Medusa webhook rejects invalid HMAC with 401
    const badWebhook = await request.post("/api/webhooks/medusa", {
      headers: { "x-medusa-signature": "invalid-sig" },
      data: { event: "product.updated", data: {} },
    });
    expect(badWebhook.status()).toBe(401);
  });

  test("Flow A (Desktop 1440x900): Settings -> Intake -> Scan Hub -> Transfer -> Order Lock + Scan -> Dispatch & Tracking -> GST Invoice PDF + Dashboard", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedCalls: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });
    page.on("response", (res) => {
      if (res.status() >= 400) {
        failedCalls.push(`${res.status()} ${res.url()}`);
      }
    });

    // Login as Super Admin
    await page.goto("/login");
    await page.getByRole("button", { name: /Super Admin/i }).click();
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/admin/dashboard");

    const overflowDesktop = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflowDesktop).toBe(false);

    // Settings: Verify Edit Warehouse & Manual Medusa Pull Sync
    await page.goto("/admin/settings");
    await page.getByRole("button", { name: "Edit" }).first().click();
    await page.getByRole("button", { name: /Save Warehouse Changes/i }).click();
    await expect(page.getByText(/Warehouse .* updated/i)).toBeVisible();

    await page.getByRole("tab", { name: /Sync Console/i }).click();
    await page
      .getByRole("button", { name: /Pull Products & Orders from Medusa Now/i })
      .click();
    await expect(page.getByText(/Standalone mock Medusa mode active|Pulled/i)).toBeVisible();

    // Intake 5x10 in WH-AMD with searchable product filter
    await page.goto("/admin/inventory/incoming");
    await page.getByLabel("Search Product").fill("KNC-INK");
    await page.getByLabel("Number of Boxes").fill("5");
    await page.getByLabel("Quantity per Box").fill("10");
    await page
      .getByRole("button", { name: /Receive Boxes & Generate Stickers/i })
      .click();
    await expect(page.getByText(/Generated Carton Stickers/i)).toBeVisible();

    const firstBarcodeText = await page
      .locator(".sticker-card p.font-mono.text-sm")
      .first()
      .innerText();
    const barcode = firstBarcodeText.trim();
    expect(barcode).toMatch(/^BX-\d{4}-\d{5}$/);

    // Scan Hub lookup (measure snappy response) + Action #7 Adjust Stock
    const scanStart = Date.now();
    await page.goto(`/admin/inventory/scanner?barcode=${encodeURIComponent(barcode)}`);
    await expect(page.getByText("7 Contextual Quick Actions")).toBeVisible();
    const scanElapsedMs = Date.now() - scanStart;
    expect(scanElapsedMs).toBeLessThan(3000);
    await expect(page.getByText("Invariant: 10 = 10+0+0+0+0+0")).toBeVisible();

    // Global Quick Scan in Header: extract BX-... from full QR URL + inline ADD +2 -> 12
    await page.getByRole("button", { name: /Quick Scan/i }).click();
    await page
      .getByLabel("Box Barcode Input")
      .last()
      .fill(`http://127.0.0.1:3000/admin/inventory/scanner?barcode=${barcode}`);
    await page.getByRole("button", { name: /Lookup Box/i }).last().click();
    await expect(page.getByText(/Quick Stock Adjust/i)).toBeVisible();
    await page.getByLabel("Quick Adjust Qty").fill("2");
    await page.getByLabel("Quick Adjust Reason").fill("Extra found on rack");
    await page.getByRole("button", { name: /Apply Quick Stock Change/i }).click();
    await expect(page.getByText(/Adjusted .*: Available = 12/i)).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();

    // Scan Hub Action #7: SET_EXACT back to 10
    await page.reload();
    await page.getByRole("button", { name: /7\. Adjust \/ Change Stock/i }).click();
    await page.getByLabel("Adjustment Mode").selectOption("SET_EXACT");
    await page.getByLabel("Adjustment Quantity").fill("10");
    await page.getByLabel("Adjustment Reason").fill("Reset to physical count 10");
    await page.getByRole("button", { name: /Apply Stock Adjustment/i }).click();
    await expect(page.getByText("Invariant: 10 = 10+0+0+0+0+0")).toBeVisible();

    // Verify Scan Hub -> /admin/orders?barcode=... handoff
    await page.getByRole("link", { name: /2\. Dispatch Customer Order/i }).click();
    await page.waitForURL(`**/admin/orders?barcode=${encodeURIComponent(barcode)}`);
    await expect(page.getByText(/Filtered by Box:/i)).toBeVisible();
    await page.getByRole("button", { name: /Clear Box Filter/i }).click();

    // Return to Scan Hub for Inter-Warehouse Transfer (Full box -> IN_TRANSIT -> Receive)
    await page.goto(`/admin/inventory/scanner?barcode=${encodeURIComponent(barcode)}`);
    await page.getByRole("button", { name: /4\. Transfer Warehouse/i }).click();
    await page.getByRole("button", { name: /Dispatch Transfer/i }).click();
    await expect(page.getByText(/IN_TRANSIT/i).first()).toBeVisible();

    await page.goto("/admin/transfers");
    await page.getByRole("tab", { name: /In Transit/i }).click();
    await page.getByRole("button", { name: "Receive", exact: true }).first().click();
    await expect(page.getByText(/Received TRF-/i)).toBeVisible();

    // Initiate a partial split transfer (2 units) and receive it by scanning TRF-... number!
    await page.getByLabel("Transfer Quantity").fill("2");
    await page
      .getByRole("button", { name: /Dispatch IN_TRANSIT Transfer/i })
      .click();
    await expect(page.getByText(/units IN_TRANSIT/i)).toBeVisible();
    const rawCell = await page
      .locator("table tbody tr td.font-mono")
      .first()
      .innerText();
    const trfNo = rawCell.match(/TRF-\d{4}-\d{5}/)?.[0] ?? "";
    expect(trfNo).toMatch(/^TRF-\d{4}-\d{5}$/);

    await page.getByLabel("Box Barcode Input").first().fill(trfNo);
    await page.getByRole("button", { name: /Receive Scan/i }).click();
    await expect(page.getByText(new RegExp(`Received ${trfNo}`))).toBeVisible();
    await page.getByRole("tab", { name: /^All/i }).click();

    // Order Lock -> Embedded Box Scanner -> Dispatch + Courier + Tracking -> GST Invoice PDF
    await page.goto("/admin/orders");
    const uniqueOrd = `ORD-E2E-${Date.now().toString().slice(-4)}`;
    await page.getByPlaceholder("Order No").fill(uniqueOrd);
    await page.getByPlaceholder("Customer Name").fill("PrintMax E2E Client");
    await page.getByPlaceholder("Shipping Address").fill("GIDC Vatva, Ahmedabad");
    await page.getByRole("button", { name: /Lock Order Reservation/i }).click();
    await expect(page.getByText(uniqueOrd, { exact: true })).toBeVisible();

    const orderCard = page
      .locator("div.rounded-xl, div[data-slot='card']", { hasText: uniqueOrd })
      .first();
    await orderCard.getByPlaceholder("Courier (e.g. BlueDart)").fill("BlueDart");
    await orderCard.getByPlaceholder("Tracking # (Mandatory)").fill("BD-E2E-77492");
    await orderCard.getByRole("button", { name: /Dispatch & Invoice/i }).click();
    await expect(orderCard.getByText("GST Invoice PDF")).toBeVisible();
    const pdfHref = await orderCard
      .getByRole("link", { name: /GST Invoice PDF/i })
      .getAttribute("href");
    expect(pdfHref).toMatch(/^\/api\/files\//);

    // Verify Admin can stream real %PDF- bytes while unauthenticated gets 401
    const adminPdfRes = await page.request.get(pdfHref!);
    expect(adminPdfRes.status()).toBe(200);
    const pdfBytes = await adminPdfRes.body();
    expect(pdfBytes.subarray(0, 5).toString()).toBe("%PDF-");

    const anonCtx = await page.context().browser()!.newContext();
    const anonPdfRes = await anonCtx.request.get(pdfHref!);
    expect(anonPdfRes.status()).toBe(401);
    await anonCtx.close();

    // Lock a second Order and finalize it via /admin/invoices Customer Order Queue (with GST Preview)
    const queueOrd = `ORD-INV-${Date.now().toString().slice(-4)}`;
    await page.getByPlaceholder("Order No").fill(queueOrd);
    await page.getByPlaceholder("Customer Name").fill("Galaxy Print Client");
    await page.getByPlaceholder("Shipping Address").fill("Naroda GIDC, Ahmedabad");
    await page.getByRole("button", { name: /Lock Order Reservation/i }).click();
    await expect(page.getByText(queueOrd, { exact: true })).toBeVisible();

    // Verify /api/invoices payload stays slim (< 50 KB)
    const invApiRes = await page.request.get("/api/invoices?page=0&take=20");
    expect(invApiRes.status()).toBe(200);
    const invPayloadBytes = (await invApiRes.body()).byteLength;
    expect(invPayloadBytes).toBeLessThan(50 * 1024);

    await page.goto("/admin/invoices");
    await page.getByRole("tab", { name: /Customer Order Queue/i }).click();
    const queueCard = page
      .locator("div.rounded-xl, div[data-slot='card']", { hasText: queueOrd })
      .first();
    await expect(queueCard).toBeVisible();
    await expect(queueCard.getByText(/GST Preview/i)).toBeVisible();
    await queueCard.getByPlaceholder("Courier Name (Mandatory)").fill("DTDC");
    await queueCard.getByPlaceholder("Tracking # (Mandatory)").fill("DTDC-E2E-8811");
    await queueCard
      .getByRole("button", { name: /Finalize Order GST Invoice/i })
      .click();
    await expect(page.getByText(/RESERVED_ORDER → SOLD/i).first()).toBeVisible();

    await page.getByRole("tab", { name: /Finalized GST Invoices/i }).click();
    await expect(page.locator("table").getByText("PrintMax E2E Client")).toBeVisible();
    await expect(page.locator("table").getByText("Galaxy Print Client")).toBeVisible();

    // Test Search + Preview Drawer in Tab 4
    await page.getByLabel("Search GST Invoices").fill("Galaxy Print Client");
    await expect(page.locator("table").getByText("Galaxy Print Client")).toBeVisible();
    await page.locator("table").getByRole("button", { name: "Preview" }).first().click();
    await expect(page.getByText("Taxable Subtotal")).toBeVisible();
    await expect(page.getByText("Grand Total")).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();
    await page.getByLabel("Search GST Invoices").fill("");

    // Verify /api/files/[invoiceId] regeneration when pdfStorageKey is null
    const queueInvoice = await e2ePrisma.salesInvoice.findFirstOrThrow({
      where: { salesOrder: { orderNumber: queueOrd } },
    });
    await e2ePrisma.privateFile.deleteMany({ where: { invoiceId: queueInvoice.id } });
    await e2ePrisma.salesInvoice.update({
      where: { id: queueInvoice.id },
      data: { pdfStorageKey: null },
    });
    await fs
      .unlink(path.join(process.cwd(), "storage", "invoices", `${queueInvoice.id}.pdf`))
      .catch(() => {});

    const regenRes = await page.request.get(`/api/files/${queueInvoice.id}`);
    expect(regenRes.status()).toBe(200);
    const regenBytes = await regenRes.body();
    expect(regenBytes.subarray(0, 5).toString()).toBe("%PDF-");

    // Verify MECHANIC receives 403 on ORDER invoice PDF
    const mechPdfCtx = await browser.newContext();
    const mechPdfPage = await mechPdfCtx.newPage();
    await mechPdfPage.goto("/login");
    await mechPdfPage.getByRole("button", { name: /Mechanic PWA/i }).click();
    await mechPdfPage.getByRole("button", { name: "Sign in" }).click();
    await mechPdfPage.waitForURL("**/mechanic/tickets");
    const mechOrderPdfRes = await mechPdfPage.request.get(`/api/files/${queueInvoice.id}`);
    expect(mechOrderPdfRes.status()).toBe(403);
    await mechPdfCtx.close();

    // Verify Dashboard filters & pagination load cleanly
    await page.goto("/admin/dashboard");
    await page.getByLabel("Filter by Warehouse").selectOption({ index: 1 });
    await expect(page.getByText(/Multi-Warehouse Stock Breakdown/i)).toBeVisible();

    // Verify Reports module (/admin/reports): all 5 tabs + Export CSV download
    await page.goto("/admin/reports");
    await expect(
      page.getByText(/Operations Reports, GST Register & CSV Export/i)
    ).toBeVisible();
    for (const tabLabel of [
      /Box Inventory/i,
      /Mechanic Custody/i,
      /GST Tax Register/i,
      /Stock Audit/i,
      /Stock Summary/i,
    ]) {
      await page.getByRole("tab", { name: tabLabel }).click();
    }
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Export CSV/i }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^lisco-stock-summary-.*\.csv$/);

    // Verify 1-tap top-header Logout in AdminShell on Desktop
    await page.getByRole("button", { name: "Logout" }).click();
    await page.waitForURL("**/login");
    const afterAdminLogout = await page.request.get("/api/auth/logout");
    expect(afterAdminLogout.status()).toBe(401);

    expect(consoleErrors).toHaveLength(0);
    expect(pageErrors).toHaveLength(0);
    expect(failedCalls).toHaveLength(0);
    await context.close();
  });

  test("Flow B (Mobile 390x844): Mechanic PWA Request -> Admin Cut & Issue -> Billing Request + Direct Custody Invoice + Return + Damage Penalty", async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const adminPage = await adminCtx.newPage();
    const adminErrors: string[] = [];
    const adminPageErrors: string[] = [];
    const adminFailedCalls: string[] = [];
    adminPage.on("console", (m) => {
      if (m.type() === "error") adminErrors.push(m.text());
    });
    adminPage.on("pageerror", (err) => {
      adminPageErrors.push(err.message);
    });
    adminPage.on("response", (res) => {
      if (res.status() >= 400) adminFailedCalls.push(`${res.status()} ${res.url()}`);
    });
    await adminPage.goto("/login");
    await adminPage.getByRole("button", { name: /Super Admin/i }).click();
    await adminPage.getByRole("button", { name: "Sign in" }).click();
    await adminPage.waitForURL("**/admin/dashboard");

    const adminMobileOverflow = await adminPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(adminMobileOverflow).toBe(false);

    // Verify Admin Mobile Bottom Quick-Action Bar & 1-tap header Logout are visible on 390x844
    await expect(
      adminPage.getByRole("navigation", { name: /Mobile admin quick navigation/i })
    ).toBeVisible();
    await expect(adminPage.getByRole("button", { name: "Logout" })).toBeVisible();

    // Check zero horizontal overflow across key admin mobile screens
    for (const mobileRoute of [
      "/admin/transfers",
      "/admin/invoices",
      "/admin/reports",
      "/admin/settings",
    ]) {
      await adminPage.goto(mobileRoute);
      await adminPage.waitForLoadState("networkidle");
      const hasOverflow = await adminPage.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(hasOverflow, `Overflow detected on ${mobileRoute}`).toBe(false);
    }
    await adminPage.goto("/admin/dashboard");

    // 0. Create inter-state ServiceTicket (State 27) for Sanju (MECH-01)
    // Verify Global Quick Scan opens cleanly on Mobile 390x844 with zero overflow
    await adminPage.getByRole("button", { name: /Quick Scan/i }).click();
    await expect(adminPage.getByText(/Global Quick Box Scan/i)).toBeVisible();
    const quickScanOverflow = await adminPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(quickScanOverflow).toBe(false);
    await adminPage.getByRole("button", { name: "Close" }).click();

    await adminPage.goto("/admin/mechanics/requests");
    await adminPage.getByRole("button", { name: /New Service Ticket/i }).click();
    const ticketCustomer = `Apex Mobile ${Date.now().toString().slice(-4)}`;
    await adminPage.getByPlaceholder("Customer Name").fill(ticketCustomer);
    await adminPage.getByPlaceholder("Customer Phone").fill("9825099887");
    await adminPage.getByPlaceholder("Site Address").fill("MIDC Andheri, Mumbai");
    await adminPage.getByLabel("Customer State Code").fill("27");
    await adminPage.getByLabel("Customer GSTIN").fill("27AABCA4455K1Z9");
    await adminPage.getByPlaceholder("Printer Model").fill("Konica C4070");
    await adminPage.getByPlaceholder("Issue Summary").fill("Fuser & Ink service");
    const mechSelect = adminPage.locator("form select").first();
    const sanjuOption = await mechSelect
      .locator("option", { hasText: "Sanju Verma" })
      .getAttribute("value");
    if (sanjuOption) {
      await mechSelect.selectOption(sanjuOption);
    }
    await adminPage.getByRole("button", { name: /Create & Assign Ticket/i }).click();
    await expect(adminPage.getByText(/Ticket .* assigned/i)).toBeVisible();

    // 1. Mobile Mechanic PWA at 390x844
    const mechCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const mechPage = await mechCtx.newPage();
    const mechErrors: string[] = [];
    const mechPageErrors: string[] = [];
    const mechFailedCalls: string[] = [];
    mechPage.on("console", (m) => {
      if (m.type() === "error") mechErrors.push(m.text());
    });
    mechPage.on("pageerror", (err) => {
      mechPageErrors.push(err.message);
    });
    mechPage.on("response", (res) => {
      if (res.status() >= 400) mechFailedCalls.push(`${res.status()} ${res.url()}`);
    });

    await mechPage.goto("/login");
    await mechPage.getByRole("button", { name: /Field Mechanic/i }).click();
    await mechPage.getByRole("button", { name: "Sign in" }).click();
    await mechPage.waitForURL("**/mechanic/tickets");

    const mobileOverflow = await mechPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(mobileOverflow).toBe(false);

    // Submit part request (qty 5) via Vaul drawer
    const mechTicketCard = mechPage
      .locator("div.rounded-lg", { hasText: ticketCustomer })
      .first();
    await mechTicketCard
      .getByRole("button", { name: /Request Spare Parts/i })
      .click();
    await mechPage.locator("input[type='number']").fill("5");
    await mechPage.getByRole("button", { name: "Submit Part Request" }).click();
    await expect(mechPage.getByText(/Part request submitted/i)).toBeVisible();

    // 2. Admin cuts requestedQty 5 -> approvedQty 4 & issues from box on Mobile 390x844
    await adminPage.reload();
    await adminPage.getByLabel("Quantity to Issue").first().fill("4");
    await adminPage.getByRole("button", { name: "Issue" }).first().click();
    await expect(
      adminPage.getByText(/Issued 4 unit\(s\) to .* Van Custody/i)
    ).toBeVisible();

    // 3. Mechanic checks My Custody and submits Billing Confirmation Request for 1 unit
    await mechPage.goto("/mechanic/custody");
    await mechPage
      .getByRole("button", { name: /Request Office Billing/i })
      .first()
      .click();
    await mechPage.getByRole("button", { name: /Send Billing Request/i }).click();
    await expect(
      mechPage.getByText(/Billing confirmation sent to Office Admin/i)
    ).toBeVisible();

    // 4. Admin finalizes Billing Confirmation GST Invoice (1 unit -> SOLD)
    await adminPage.goto("/admin/invoices");
    await adminPage
      .getByRole("button", { name: /Verify & Finalize GST Invoice/i })
      .first()
      .click();
    await expect(
      adminPage.getByText(/RESERVED_MECHANIC → SOLD/i).first()
    ).toBeVisible();

    // 5. Admin performs Phone-Call Direct Custody Billing for 1 more unit via Direct Custody Billing tab
    await adminPage.getByRole("tab", { name: /Bill Issued Parts Directly/i }).click();
    const directCard = adminPage
      .locator("div.rounded-xl, div[data-slot='card']", { hasText: ticketCustomer })
      .first();
    await expect(directCard).toBeVisible();
    await expect(directCard.getByText(/Tax Preview/i)).toBeVisible();
    await directCard.locator("input[type='number']").first().fill("1");
    await directCard
      .getByRole("button", { name: /Generate Direct GST Invoice/i })
      .click();
    await expect(
      adminPage.getByText(/Phone-call GST Invoice/i)
    ).toBeVisible();

    // Mechanic can view GST PDF link on /mechanic/requests for own ticket
    await mechPage.goto("/mechanic/requests");
    const mechPdfHref = await mechPage
      .getByRole("link", { name: /GST PDF/i })
      .first()
      .getAttribute("href");
    expect(mechPdfHref).toMatch(/^\/api\/files\//);
    const mechOwnPdfRes = await mechPage.request.get(mechPdfHref!);
    expect(mechOwnPdfRes.status()).toBe(200);

    // 6. Admin reconciles remaining 2 units: 1 Returned Unused + 1 Lost/Damaged with Penalty -> Ticket CLOSED
    await adminPage.goto("/admin/mechanics/returns");
    const firstCustodyCard = adminPage
      .locator("div.rounded-xl, div[data-slot='card']", { hasText: ticketCustomer })
      .first();
    const boxBarcode = (
      await firstCustodyCard.locator("p span.font-mono.font-semibold").last().innerText()
    ).trim();

    await firstCustodyCard.getByRole("button", { name: "Return" }).click();
    await expect(
      adminPage.getByText(/Reconciled \(1 pending on ticket\)/i)
    ).toBeVisible();

    await firstCustodyCard.getByPlaceholder("Penalty ₹").fill("4500");
    await firstCustodyCard.getByRole("button", { name: "Lost" }).click();
    await expect(adminPage.getByText(/ServiceTicket CLOSED/i)).toBeVisible();

    // Verify Scan Hub -> /admin/mechanics/returns?barcode=... handoff
    await adminPage.goto(`/admin/inventory/scanner?barcode=${encodeURIComponent(boxBarcode)}`);
    await adminPage.getByRole("link", { name: /3\. Verify Mechanic Return/i }).click();
    await adminPage.waitForURL(
      `**/admin/mechanics/returns?barcode=${encodeURIComponent(boxBarcode)}`
    );
    await expect(adminPage.getByText(/Filtered by Box:/i)).toBeVisible();

    expect(mechFailedCalls).toHaveLength(0);
    expect(mechErrors).toHaveLength(0);
    expect(mechPageErrors).toHaveLength(0);
    expect(adminFailedCalls).toHaveLength(0);
    expect(adminErrors).toHaveLength(0);
    expect(adminPageErrors).toHaveLength(0);
    await mechCtx.close();
    await adminCtx.close();
  });

  test.afterAll(async () => {
    await restoreDbBaseline(e2ePrisma, e2eBaseline);
    await e2ePrisma.$disconnect();
  });
});
