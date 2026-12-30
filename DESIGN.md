# Lisco Inventory, Barcode, Dispatch & Mechanic Custody CRM — DESIGN.md

## 1. Visual Philosophy & Surface Hierarchy
- **Aesthetic**: Industrial Precision SaaS — crisp, high-density, high-contrast operational tooling built for warehouse floors (tablet/phone) and operations desks (desktop).
- **Surface Allocation**: ~90% neutral zinc/slate surfaces, crisp `1px` borders, minimal shadows, and deep cobalt primary accent.
- **No decorative clutter**: Zero marketing hero sections, zero glassmorphism, zero purple-on-white gradients. Every pixel communicates stock custody, box counts, or compliance status.

## 2. Tailwind CSS v4 Design Tokens (`src/app/globals.css`)
```css
@import "tailwindcss";

:root {
  --background: #fafafa;
  --foreground: #09090b;
  --card: #ffffff;
  --card-foreground: #09090b;
  --popover: #ffffff;
  --popover-foreground: #09090b;
  --primary: #1d4ed8; /* Deep Cobalt */
  --primary-foreground: #ffffff;
  --secondary: #f4f4f5;
  --secondary-foreground: #18181b;
  --muted: #f4f4f5;
  --muted-foreground: #52525b;
  --accent: #eff6ff;
  --accent-foreground: #1e40af;
  --destructive: #be123c;
  --destructive-foreground: #ffffff;
  --border: #e4e4e7;
  --input: #d4d4d8;
  --ring: #1d4ed8;
  --radius: 0.5rem;
}
```

## 3. Typography & `tabular-nums` Rules
- **UI Sans**: `Inter` (`--font-inter`) for navigation, headers, labels, and descriptive copy.
- **Monospace (`font-mono tabular-nums`)**: **MANDATORY** on:
  - Every SKU (`SKU-...`, `KNC-INK-C1L`)
  - Every Box Barcode (`BX-YYYY-NNNNN`)
  - Every Invoice Number (`INV/26-27/...`) and Tracking Number
  - Every stock quantity (`initialQty`, `availableQty`, `reservedMechanicQty`, `reservedOrderQty`, `inTransitQty`, `soldQty`, `damagedQty`)
  - Every currency figure (`₹ 4,500.00`)
- **Scale**: `12px` metadata, `14px` table body & controls, `16px` mobile inputs (prevents iOS auto-zoom), `20px–24px` page headings.

## 4. Semantic Status Badge Palette
Every status badge MUST pair colour with an explicit uppercase/concise text label (never colour alone):

| State | Background | Text | Border |
| :--- | :--- | :--- | :--- |
| `AVAILABLE` / `SYNCED` / `ACTIVE` | `bg-emerald-50` | `text-emerald-800` | `border-emerald-200` |
| `RESERVED_MECHANIC` / `PENDING` / `OPEN` | `bg-amber-50` | `text-amber-800` | `border-amber-200` |
| `RESERVED_ORDER` / `DISPATCHED` | `bg-sky-50` | `text-sky-800` | `border-sky-200` |
| `IN_TRANSIT` | `bg-violet-50` | `text-violet-800` | `border-violet-200` |
| `SOLD` / `CLOSED` / `RECEIVED` | `bg-indigo-50` | `text-indigo-800` | `border-indigo-200` |
| `DAMAGED` / `FAILED` / `REJECTED` | `bg-rose-50` | `text-rose-800` | `border-rose-200` |
| `EMPTY` / `CANCELLED` | `bg-zinc-100` | `text-zinc-600` | `border-zinc-300` |

## 5. Responsive Breakpoints & Dual PWA Shells

### A. Desktop Operations Shell (`1440×900`, `/admin/*`)
- **Left Sidebar**: Persistent `240px` collapsible navigation sidebar (`bg-zinc-950 text-zinc-100` or crisp zinc-50 bordered rail) with grouped sections:
  - Operations: Dashboard, Scan Hub, Inventory Intake, Transfers
  - Fulfillment & Field: Orders, Mechanic Requests, Mechanic Returns, Invoices
  - System: Settings & Sync Health
- **Top Bar**: `56px` height showing active Warehouse filter context, current operator name + role badge, quick Scan Hub trigger (`Ctrl+K` / button), and Sign Out.
- **Content Area**: `max-w-[1400px]` container with `24px` padding, 3–5 KPI cards in a responsive grid, and `@tanstack/react-table` data tables with sticky headers and right-aligned `tabular-nums`.

### B. Admin / Warehouse Mobile Mode (`390×844`, `/admin/*`)
- Collapsible sidebar switches to a slide-over `Sheet` navigation drawer triggered from a `44×44px` menu button in the sticky mobile header.
- Zero horizontal page overflow (`overflow-x-hidden` on shell; tables wrap in `overflow-x-auto` containers or switch to stacked summary cards on narrow viewports).
- **Scanner & Warehouse Pages**:
  - Auto-focused USB/Bluetooth keyboard-wedge barcode input (`inputMode="text"`, Enter submits) **plus** live mobile camera QR/Barcode toggle (`html5-qrcode` / `BarcodeDetector`) with immediate manual fallback if camera permission is unavailable.
  - All primary buttons and touch targets `>= 44px` height (`min-h-11`).

### C. Mechanic Zero-Trust Mobile PWA (`390×844`, `/mechanic/*`)
- Native-like standalone mobile shell (`display: "standalone"`).
- **Sticky Top Header**: Lisco Mechanic branding, mechanic employee code badge, online/offline sync indicator (`aria-live="polite"`).
- **Fixed Bottom Tab Bar**: 3 primary destinations (`Tickets`, `Requests`, `My Custody`), each `>= 44px` tap target with icon + label.
- **Bottom Drawers (`vaul`)**: Submitting `MechanicPartRequest` (0% stock impact) and `BillingConfirmationRequest` (0% stock impact, subset of issued bag) uses Vaul bottom drawers with `16px` inputs and offline queue resilience in `localStorage`/IndexedDB when network is unavailable.
- **Zero-Trust UI**: Zero inventory edit controls, zero scanner mutation actions, zero invoice generation buttons.

## 6. Mandatory UI State Coverage
Every route implements:
1. `loading.tsx`: Content-shaped skeleton placeholders.
2. `error.tsx`: Clear error recovery card with retry action (no raw stack traces).
3. **Empty States**: Icon + clear explanation + primary next action (or clear-filters action).
4. **Feedback**: `sonner` toasts for every mutation + inline validation errors.

## 7. Print Sticker Spec (`@media print`)
- Pure `#000000` on `#ffffff`, zero grey backgrounds.
- Default `50mm × 25mm` thermal sticker or A4 grid (`2 columns`, `2mm` gap).
- Encodes **only** the immutable `BX-YYYY-NNNNN` Box ID inside Code 128 + QR code (never mutable qty).
- Displays human-readable `BX-YYYY-NNNNN`, `SKU`, truncated Product Title, `WH Code`, and `Initial Qty: N`.
