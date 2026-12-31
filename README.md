# Lisco Inventory — Dual Mobile PWA (Warehouse & Mechanic)

A mobile-first inventory and field-team management platform built with **Next.js 15**, **Prisma**, **PostgreSQL**, **Redis**, and **Medusa v2** integration.

The platform consists of **two minimal, role-isolated Progressive Web Apps (PWAs)** designed for fast mobile operation:

1. **Warehouse Operator PWA (`/warehouse`)** — 3 bottom tabs (`Home`, `Mechanic Drafts`, `Products`)
2. **Mechanic PWA (`/mechanic`)** — 2 bottom tabs (`Acknowledge`, `My Products`)

---

## Key Features

### Warehouse Operator PWA (`/warehouse`)
- **Live 2×2 KPI Home Dashboard:** Available Shelf (with active box count), With Mechanics (with pending ack count), Active Mechanic Drafts, and Total Sold Units (with moves today).
- **Product IN (`/warehouse/in`):**
  - Dynamically fetches pending **Purchase Invoices** strictly for the logged-in operator's warehouse (`WH-AMD` / `WH-SRT`) and hides already-received invoices.
  - Auto-checks incoming product lines against the existing catalog by **exact product name** (`Existing` continues counting stock; `New Product` opens category `Printer` / `Ink` / `Spare Part`, name, photo, and description or printer specifications table).
  - Automatically syncs/creates new products in **Medusa v2** so Medusa's Inventory stays 1:1 with Lisco.
  - **Box Split & Partial Remainder Handling:** Enter **Boxes** and **Each Box Qty** using mobile-friendly `−` / `+` steppers (e.g., `15` total at `2/box` → `7 full boxes × 2` + `1 partial box × 1`).
  - Generates unique immutable `BX-YYYY-NNNNN` **QR + Code 128** stickers (partial/remainder boxes are highlighted distinctly in amber) and syncs label metadata to Medusa.
- **Product OUT (`/warehouse/out`):**
  - Strictly tied to verified **Sales Invoices** or **Invoiced Mechanic Drafts** for the operator's warehouse.
  - **3 clean input options:** Search/Box ID bar (`+ Add`), standard live **`Scan QR`** modal (QR + Code 128), and searchable **`Browse Available Stock`** bottom sheet.
  - **Strict Invoice Gatekeeper:** Rejects any SKU not on the selected invoice or any quantity exceeding the invoice limit **before** updating local stock or syncing Medusa.
  - Moves `AVAILABLE → SOLD` for regular sales and `RESERVED_MECHANIC → SOLD` for mechanic invoices; automatically removes dispatched invoices from the dropdown.
- **Assign Part to Mechanic (`/warehouse/mechanic/assign`):**
  - Strictly lists **only the logged-in operator's warehouse mechanics** and boxes.
  - Sends `PENDING_ACK` handoff to the mechanic's phone.
- **Mechanic Drafts (`/warehouse/mechanics`):**
  - Two sections: **Active Requests** and expandable **Mechanics** history accordion.
  - Edit/reduce quantities on `WAITING ACK` or `RESERVED` drafts (updates Medusa Draft Order & returns unused units to `AVAILABLE`).
  - 1-tap **Request Final Invoice** marks draft `INVOICED` (keeps stock reserved until dispatched in **Product OUT**).
  - **Export** menu (`Export as CSV` + `Print / Save PDF`).
- **Products (`/warehouse/details`):**
  - Compact expandable cards showing SKU, product title, live stock breakdown (`In Stock`, `Wait Ack`, `Reserved`, `Sold`), **Active Boxes (`BX-...`)**, photo, HSN/GST/price, description, and specifications table.
  - Searchable by SKU, name, description, or box barcode, with **Export CSV** and **Print / Save PDF**.
- **Notification Bell:** Shows live pending warehouse operational alerts (rejected handoffs, ready-to-invoice drafts, waiting acks, pending dispatches); clicking dismisses and navigates directly.

### Mechanic PWA (`/mechanic`)
- **Acknowledge (`/mechanic/acknowledge`):** Confirm receipt (`Yes, Received`) to reserve stock locally and create both a **Medusa Draft Order** and a **Medusa Reservation Item** (`Inventory → Reserved`), or report an issue (`Rejected`).
- **My Products (`/mechanic/products`):** Read-only grouped view of reserved parts currently held by the mechanic.
- **Notification Bell:** Alerts for pending handoffs waiting for confirmation.

### Security, RBAC & Sync
- **Multi-Warehouse Isolation:** `WH-AMD` and `WH-SRT` operators can only view and mutate their own warehouse's products, boxes, mechanics, drafts, and invoices (`403 Forbidden` cross-warehouse).
- **Role Enforcement:** `MECHANIC` accounts are strictly blocked from `/warehouse/*`, `/api/warehouse/*`, and `/api/external/*` (`403 Forbidden`).
- **Medusa v2 Integration:**
  - HTTP `Basic` auth support for Medusa v2 Secret API Keys (`sk_...`).
  - Automatic location-level creation (`POST /admin/inventory-items/{id}/location-levels`) on first sync (`404` fallback).
  - Automatic INR `region_id` resolution on `POST /admin/draft-orders` + `POST /admin/reservations`.
  - HMAC-SHA256 webhook verification (`/api/webhooks/medusa`) with anti-loop `syncHash` and exponential-backoff outbox retries (`MedusaSyncLog`).
- **Optimized Performance:** Cached binary product image endpoint (`GET /api/products/[sku]/image`), native `<Link prefetch>`, `loading.tsx` skeletons, and zero external Google Fonts build dependency.

---

## Tech Stack

- **Frontend / Fullstack:** Next.js 15 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4
- **Database & Cache:** PostgreSQL 16 (Prisma 6), Redis
- **Barcodes & QR:** `html5-qrcode`, `bwip-js`, `qrcode`
- **External Commerce:** Medusa v2 (`:9000`)
- **PWA:** `@ducanh2912/next-pwa`
- **Testing:** Vitest, Playwright

---

## Local Setup

### 1. Prerequisites
- Node.js 20+
- Docker Desktop (running PostgreSQL & Redis)
- Medusa v2 backend running on `http://localhost:9000` (optional — falls back to mock mode if `internal://mock-medusa`)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment (`.env`)
Copy `.env.example` to `.env` and fill in your values:

```env
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5434/lisco_crm?schema=public
REDIS_URL=redis://127.0.0.1:6380
JWT_SECRET=<your_jwt_secret>
ENCRYPTION_KEY=<your_encryption_key>
MEDUSA_WEBHOOK_SECRET=<shared_hmac_secret>
MEDUSA_BASE_URL=http://localhost:9000
MEDUSA_API_KEY=<medusa_secret_api_key_sk_...>
DASHBOARD_API_BASE_URL=http://localhost:9000
NEXT_PUBLIC_APP_URL=http://localhost:3001
```

### 4. Push Schema & Seed Demo Accounts
```bash
npm run db:generate
npx prisma db push
npm run db:seed
```

### 5. Run the App

**Development (PC + Phone on LAN):**
```bash
npx next dev --turbopack --hostname 0.0.0.0 --port 3001
```

**HTTPS Development (for native live camera prompt on phones):**
```bash
npm run dev:https
```

**Production Standalone Build:**
```powershell
npm run build
Copy-Item -Recurse -Force public .next\standalone\public
Copy-Item -Recurse -Force .next\static .next\standalone\.next\static
$env:PORT='3001'; $env:HOSTNAME='0.0.0.0'; node .next\standalone\server.js
```

> **Tip for Android Chrome over plain `http://192.168.x.x:3001`:**  
> Open `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, set **Enabled**, add `http://<your-lan-ip>:3001`, and tap **Relaunch** to allow live camera access without HTTPS.

---

## Demo Accounts (Password: `Lisco@2026`)

| Role | Email | Warehouse | Home Route |
| :--- | :--- | :---: | :--- |
| Warehouse Operator | `operator@lisco.in` | `WH-AMD` | `/warehouse` |
| Warehouse Operator | `operator.srt@lisco.in` | `WH-SRT` | `/warehouse` |
| Field Mechanic (`MECH-01`) | `sanju@lisco.in` | `WH-AMD` | `/mechanic/acknowledge` |
| Field Mechanic (`MECH-02`) | `ramesh@lisco.in` | `WH-SRT` | `/mechanic/acknowledge` |

---

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Next.js dev server (Turbopack) |
| `npm run dev:https` | Start HTTPS dev server for mobile live QR scanning |
| `npm run build` | Build production standalone bundle + PWA service worker |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run TypeScript type check (`tsc --noEmit`) |
| `npm test` | Run Vitest unit/regression/security suite |
| `npm run db:generate` | Regenerate Prisma Client |
| `npm run db:seed` | Seed warehouses, demo users, and templates |

---

## License

Private — Lisco Systems Pvt. Ltd.
