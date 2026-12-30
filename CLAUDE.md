# Printer Inventory CRM — Project Rules

> Status: **SETUP ONLY** (2026-12-29). No application code exists yet.
> **No implementation phase starts without the owner's explicit approval.**

## 1. Project summary

A CRM + inventory system for a company selling printers, printer ink and printer
spare parts, with mechanics who repair printers at customer sites.

- Incoming stock is received into **boxes**; every box gets a **QR/barcode label** carrying
  its quantity. Scanning a box shows remaining / reserved / sold.
- **Multiple warehouses**; stock is tracked per warehouse and per box.
- **Mechanic flow**: parts taken by a mechanic are RESERVED. Used parts create a billing
  request → accounts/admin confirms → invoice is issued → only then SOLD. Unused parts
  return to stock.
- **Customer order flow**: order = RESERVED; invoice at dispatch = SOLD.
- **Admin/owner portal**: reserved / sold / in-stock per box, per warehouse, per mechanic;
  returns; reports. Barcode generation only from admin.
- Product details come from the **Medusa platform API** (Medusa v2 assumed; latest verified
  on npm 2026-12-29 is `@medusajs/medusa` 2.25.7). No Medusa project exists in this folder yet.
- Custom features: box/QR inventory, mechanic portal, billing approval, warehouse transfer,
  GRN, GST invoice (India: CGST/SGST/IGST, HSN), role-based permissions, reports.
- Portals: Admin/Owner, Warehouse, Sales, Accounts, Mechanic (mobile friendly), limited Customer view.

## 2. Golden rules (never violate; enforce server-side)

1. **SOLD only on invoice.** A product is SOLD only when an issued invoice exists against it.
   Drafts, dispatch, delivery or "marked used" never make stock SOLD.
2. **Mechanic cannot edit inventory.** Mechanics reserve parts, mark used (billing request),
   return unused. No adjust / transfer / receive / delete / label rights.
3. **Barcode/QR generation only from admin** (owner/admin role), server-side, audit-logged.
4. **Every stock movement writes a ledger entry** in the same DB transaction. No direct
   quantity updates without an append-only `stock_ledger` row.
5. **Never delete records.** Use status changes and reverse entries / credit notes instead.
6. **No implementation starts without explicit owner approval.** Ask before scaffolding,
   installing app dependencies, creating a Medusa project, migrating DBs or deploying.

## 3. Medusa v2 vs custom (proposed split; confirm in ADR before build)

| Concern | Medusa v2 | Custom |
|---|---|---|
| Product catalogue, variants, prices, customers, regions | ✔ source of truth | read via Medusa API / SDK |
| Admin dashboard shell, auth for admins | ✔ | extended with widgets/routes |
| Cart/checkout/payment (online sales) | ✔ if needed | — |
| Box-level inventory, QR codes, labels, multi-warehouse | — (Medusa inventory is SKU-level, no box concept) | ✔ custom module + tables |
| Stock ledger, reservations per box, transfers, GRN | — | ✔ custom |
| Mechanic portal, jobs, billing requests/approval | — | ✔ custom |
| GST invoice (CGST/SGST/IGST, HSN), credit notes, numbering | — | ✔ custom module |
| Customer order flow with reservation at order & SOLD at dispatch | partially (order/fulfillment) | ✔ custom workflow tying to boxes + invoices |
| RBAC roles (owner, admin, warehouse, sales, accounts, mechanic, customer) | admin users only | ✔ custom roles & guards |
| Reports (per box/warehouse/mechanic, returns, GST) | — | ✔ custom |

Still to verify before building: whether to use Medusa's order/inventory modules at all or
keep box inventory entirely custom and read Medusa only for product data.

## 4. Open questions (owner must answer; do not silently assume)

| # | Question | Why it matters | Current assumption (unconfirmed) |
|---|---|---|---|
| 1 | **GST invoice source** — generate invoices in this system, or in existing accounting software (Tally/Zoho/etc.) and mirror them here? | Decides whether invoice is the source of truth for SOLD and numbering | This system generates GST invoices; accounting software receives exports |
| 2 | **Billing approver** — who confirms a mechanic's billing request (accounts only, admin only, either)? | Workflow role guard + audit | Accounts or admin; not the mechanic |
| 3 | **Warehouse count and locations** — how many warehouses, states (for GST place of supply), any mobile vans? | Schema, transfers, GST rates | 1-3 fixed warehouses; no van stock |
| 4 | **Box rules** — can a box hold mixed products? can boxes be split/merged? must every unit be scanned or only boxes? are serial numbers needed for printers? | Inventory model and label layout | One product per box; split allowed with ledger entries; box-level scanning; serials TBD |
| 5 | **AMC / warranty scope** — are parts under AMC/warranty billed or free? how does that affect invoice and SOLD? | Billing flow, invoice lines, revenue reports | Warranty parts have zero-value invoice lines; AMC contract billing out of scope for v1 |
| 6 | **Order source** — where do customer orders come from (phone, sales rep, website/Medusa store, WhatsApp)? | Order intake, whether Medusa checkout is used | Entered by sales/admin in this system; website not in v1 |
| 7 | **Offline mechanic app** — must the mechanic portal work offline in the field? | PWA + sync queue complexity | Online-first PWA with offline queue for scan actions |
| 8 | GST rates & HSN codes per product category, invoice series naming, e-invoicing applicability (turnover) | Compliance; confirm with CA | Rates/HSN stored as data; IRN skipped until confirmed |
| 9 | Reservation expiry for mechanic parts | Stock lock duration | 7 days, then auto-release with ledger entry |
| 10 | Partial dispatch / partial invoicing for customer orders | Invoice model | Forbid until full allocation (v1) |

## 5. Environment (verified 2026-12-29)

- Working dir: `c:\Users\Admin\Desktop\pro` — **not a git repo**, empty before setup.
- Node `v24.19.0`, npm `11.17.0`; pnpm **not installed** (install only if architecture chooses it).
- Claude Code `2.1.353`.
- No Medusa project here; Medusa v2 current on npm: `2.25.7` (MIT).

## 6. Claude Code setup in this repo

- Plugins (project scope, `.claude/settings.json`):
  - `medusa-dev@medusa` — official Medusa skills + `MedusaDocs` MCP (`https://docs.medusajs.com/mcp`).
  - `frontend-design@anthropic-plugin-directory` — Anthropic design skill.
  - `superpowers@anthropic-plugin-directory` — TDD, systematic debugging, planning, verification skills.
- MCP servers (`.mcp.json`, pre-approved in settings): `playwright` (`@playwright/mcp@0.0.88`),
  `shadcn` (`shadcn@4.24.1 mcp`), plus `MedusaDocs` from the medusa-dev plugin.
- Project skills (`.claude/skills/`): `react-best-practices` (Vercel, pinned),
  `design-system`, `nextjs-app-router`, `backend-api-standards`, `postgres-inventory-ledger`,
  `inventory-warehouse-domain`, `barcode-qr-labels`, `india-gst-invoicing`,
  `order-fulfilment-flow`, `docs-planning`.
- Sub-agents (`.claude/agents/`): `solution-architect`, `medusa-specialist`, `ui-ux-designer`,
  `frontend-developer`, `backend-developer`, `database-designer`, `inventory-domain-expert`,
  `gst-billing-expert`, `security-reviewer`, `qa-tester`, `documentation-writer`.
- Setup details and proof: `SETUP-REPORT.md`. Backups of global config: `.setup-backups/2026-12-29/`.

## 7. Working agreements

- Read `SETUP-REPORT.md` before proposing next steps. Ask the owner to resolve blocking open
  questions; do not invent business rules.
- Use the relevant skill before working in its area (e.g. load `india-gst-invoicing` before
  touching invoices, `design-system` before UI).
- Delegate to the matching sub-agent for its specialty; keep security-reviewer read-only.
- Never ask the owner for passwords or API keys in chat; list env variable names and where
  the owner creates them (`.env`, not committed).
- Documentation lives in `docs/` (requirements, workflows, adr, tasks, glossary — see
  `docs-planning` skill). Write in simple English.
- Commit/push only when the owner asks; repo is not initialised yet.
