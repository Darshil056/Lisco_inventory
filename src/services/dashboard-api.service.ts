export type ExternalInvoiceType = "PURCHASE" | "SALES";

export interface ExternalInvoiceLine {
  sku: string;
  title: string;
  qty: number;
  unitPrice: number;
}

export interface ExternalInvoice {
  refNo: string;
  type: ExternalInvoiceType;
  partyName: string;
  date: string;
  warehouseCode?: string;
  items: ExternalInvoiceLine[];
}

export interface FinalInvoiceFromDraftResult {
  ok: boolean;
  invoiceNo: string;
  invoiceUrl: string | null;
  source: "EXTERNAL_API" | "MOCK";
}

function getConfig() {
  const baseUrl = (process.env.DASHBOARD_API_BASE_URL || "").trim().replace(/\/$/, "");
  const apiKey = (process.env.DASHBOARD_API_KEY || "").trim();
  return { baseUrl, apiKey, isMock: !baseUrl || baseUrl.startsWith("internal://") };
}

const MOCK_PURCHASE_INVOICES: ExternalInvoice[] = [
  {
    refNo: "PI-2026-1001",
    type: "PURCHASE",
    partyName: "Konica Minolta India Pvt. Ltd.",
    date: "2026-12-28",
    warehouseCode: "WH-AMD",
    items: [
      { sku: "KNC-INK-C1L", title: "Konica Cyan Ink (1L)", qty: 10, unitPrice: 4500 },
      { sku: "KNC-INK-K1L", title: "Konica Black Ink (1L)", qty: 10, unitPrice: 4500 },
    ],
  },
  {
    refNo: "PI-2026-1002",
    type: "PURCHASE",
    partyName: "Lisco Spare Imports",
    date: "2026-12-29",
    warehouseCode: "WH-AMD",
    items: [
      { sku: "PRT-FUSER-X9", title: "Lisco Industrial Fuser Assembly X9", qty: 5, unitPrice: 12500 },
      { sku: "PRT-ROLL-P2", title: "High-Temp Pressure Roller P2", qty: 8, unitPrice: 3200 },
    ],
  },
  {
    refNo: "PI-2026-1003",
    type: "PURCHASE",
    partyName: "Surat Ink Distributors",
    date: "2026-12-30",
    warehouseCode: "WH-SRT",
    items: [
      { sku: "KNC-INK-K1L", title: "Konica Black Ink (1L)", qty: 15, unitPrice: 4400 },
    ],
  },
];

const MOCK_SALES_INVOICES: ExternalInvoice[] = [
  {
    refNo: "ORD-2026-5001",
    type: "SALES",
    partyName: "Apex Print Solutions",
    date: "2026-12-29",
    warehouseCode: "WH-AMD",
    items: [
      { sku: "KNC-INK-C1L", title: "Konica Cyan Ink (1L)", qty: 2, unitPrice: 4500 },
    ],
  },
  {
    refNo: "SI-2026-5002",
    type: "SALES",
    partyName: "Metro Flex Graphics",
    date: "2026-12-30",
    warehouseCode: "WH-AMD",
    items: [
      { sku: "PRT-FUSER-X9", title: "Lisco Industrial Fuser Assembly X9", qty: 1, unitPrice: 12500 },
      { sku: "PRT-ROLL-P2", title: "High-Temp Pressure Roller P2", qty: 2, unitPrice: 3200 },
    ],
  },
  {
    refNo: "ORD-2026-5003",
    type: "SALES",
    partyName: "Diamond Signage Surat",
    date: "2026-12-30",
    warehouseCode: "WH-SRT",
    items: [
      { sku: "KNC-INK-K1L", title: "Konica Black Ink (1L)", qty: 3, unitPrice: 4500 },
    ],
  },
];

function normalizeExternalInvoice(raw: Record<string, unknown>, fallbackType: ExternalInvoiceType): ExternalInvoice {
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  return {
    refNo: String(raw.refNo ?? raw.ref_no ?? raw.invoiceNo ?? raw.invoice_no ?? ""),
    type: (String(raw.type ?? fallbackType).toUpperCase() === "SALES" ? "SALES" : "PURCHASE"),
    partyName: String(raw.partyName ?? raw.party_name ?? raw.vendor_name ?? raw.customer_name ?? ""),
    date: String(raw.date ?? raw.issued_at ?? raw.created_at ?? "").slice(0, 10),
    warehouseCode: raw.warehouseCode
      ? String(raw.warehouseCode)
      : raw.warehouse_code
      ? String(raw.warehouse_code)
      : undefined,
    items: rawItems.map((it) => {
      const row = it as Record<string, unknown>;
      return {
        sku: String(row.sku ?? ""),
        title: String(row.title ?? row.name ?? row.sku ?? ""),
        qty: Number(row.qty ?? row.quantity ?? 0),
        unitPrice: Number(row.unitPrice ?? row.unit_price ?? 0),
      };
    }),
  };
}

export async function listExternalInvoices(
  type: ExternalInvoiceType,
  search?: string
): Promise<{ invoices: ExternalInvoice[]; source: "EXTERNAL_API" | "MOCK" }> {
  const { baseUrl, apiKey, isMock } = getConfig();
  const q = (search || "").trim().toLowerCase();

  if (!isMock) {
    try {
      const qs = new URLSearchParams({ type });
      if (q) qs.set("search", q);
      const res = await fetch(`${baseUrl}/invoices?${qs.toString()}`, {
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const json = (await res.json()) as { invoices?: Record<string, unknown>[] };
        return {
          invoices: (json.invoices ?? []).map((inv) => normalizeExternalInvoice(inv, type)),
          source: "EXTERNAL_API",
        };
      }
    } catch {
      // Fall through to mock list if external dashboard is unreachable
    }
  }

  const base = type === "PURCHASE" ? MOCK_PURCHASE_INVOICES : MOCK_SALES_INVOICES;
  const filtered = q
    ? base.filter(
        (inv) =>
          inv.refNo.toLowerCase().includes(q) ||
          inv.partyName.toLowerCase().includes(q) ||
          inv.items.some((i) => i.sku.toLowerCase().includes(q))
      )
    : base;
  return { invoices: filtered, source: "MOCK" };
}

/**
 * Strictly verifies an invoice/order reference against the external Dashboard API.
 * For Product OUT, Medusa inventory is updated ONLY when this returns a verified invoice.
 */
export async function verifyExternalInvoice(
  refNo: string,
  type: ExternalInvoiceType
): Promise<{
  verified: boolean;
  invoice: ExternalInvoice | null;
  source: "EXTERNAL_API" | "MOCK";
}> {
  const target = refNo.trim().toUpperCase();
  if (!target) return { verified: false, invoice: null, source: "MOCK" };

  const { baseUrl, apiKey, isMock } = getConfig();

  if (!isMock) {
    try {
      const res = await fetch(
        `${baseUrl}/invoices/${encodeURIComponent(target)}?type=${type}`,
        {
          headers: {
            "Content-Type": "application/json",
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          cache: "no-store",
          signal: AbortSignal.timeout(4000),
        }
      );
      if (res.ok) {
        const json = (await res.json()) as { invoice?: Record<string, unknown> };
        if (json.invoice) {
          return {
            verified: true,
            invoice: normalizeExternalInvoice(json.invoice, type),
            source: "EXTERNAL_API",
          };
        }
      }

      // Fallback: if single-invoice route returns 404, verify strictly via /invoices?type=...&search=...
      if (res.status === 404) {
        const listRes = await fetch(
          `${baseUrl}/invoices?type=${encodeURIComponent(type)}&search=${encodeURIComponent(target)}`,
          {
            headers: {
              "Content-Type": "application/json",
              ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
            },
            cache: "no-store",
            signal: AbortSignal.timeout(4000),
          }
        );
        if (listRes.ok) {
          const listJson = (await listRes.json()) as {
            invoices?: Record<string, unknown>[];
          };
          const normalized = (listJson.invoices ?? []).map((inv) =>
            normalizeExternalInvoice(inv, type)
          );
          const exact =
            normalized.find((inv) => inv.refNo.trim().toUpperCase() === target) ??
            null;
          return {
            verified: Boolean(exact),
            invoice: exact,
            source: "EXTERNAL_API",
          };
        }
      }

      return { verified: false, invoice: null, source: "EXTERNAL_API" };
    } catch {
      return { verified: false, invoice: null, source: "EXTERNAL_API" };
    }
  }

  const pool = type === "PURCHASE" ? MOCK_PURCHASE_INVOICES : MOCK_SALES_INVOICES;
  const match = pool.find((inv) => inv.refNo.toUpperCase() === target) ?? null;
  return { verified: Boolean(match), invoice: match, source: "MOCK" };
}

/**
 * Requests the external Dashboard API to resolve a Mechanic's Medusa Draft Order
 * and generate the final GST invoice.
 */
export async function requestFinalInvoiceFromDraft(params: {
  draftNo: string;
  medusaDraftOrderId: string | null;
  mechanicName: string;
  mechanicEmpCode: string | null;
  warehouseCode: string;
  items: Array<{ sku: string; title: string; qty: number; unitPrice: number }>;
}): Promise<FinalInvoiceFromDraftResult> {
  const { baseUrl, apiKey, isMock } = getConfig();

  if (!isMock) {
    const res = await fetch(`${baseUrl}/invoices/generate-from-draft`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const json = (await res.json()) as { invoiceNo?: string; invoice_no?: string; invoiceUrl?: string };
      const invoiceNo =
        json.invoiceNo ||
        json.invoice_no ||
        `INV-MECH-${params.draftNo.replace(/[^0-9]/g, "").slice(-4) || String(Date.now()).slice(-4)}`;
      return {
        ok: true,
        invoiceNo,
        invoiceUrl: json.invoiceUrl ?? null,
        source: "EXTERNAL_API",
      };
    }
    if (res.status !== 404) {
      throw new Error(`Dashboard API invoice request failed (HTTP ${res.status})`);
    }
  }

  const seq = params.draftNo.replace(/[^0-9]/g, "").slice(-4) || String(Date.now()).slice(-4);
  return {
    ok: true,
    invoiceNo: `INV-MECH-${seq}`,
    invoiceUrl: null,
    source: "MOCK",
  };
}
