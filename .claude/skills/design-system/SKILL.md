---
name: design-system
description: Use for ANY UI work in this project - admin/owner, warehouse, sales, accounts, mechanic (mobile) and customer portals. Covers design tokens, spacing, typography, colour, accessibility, Tailwind CSS, shadcn/ui, @medusajs/ui, Lucide icons, dashboard/table/form UX, loading/empty/error states, printable QR label layout, scan-flow UX, and mobile-first design. Triggers on "design", "UI", "screen", "form", "table", "dashboard", "label", "scan screen", "portal", "layout", "mobile".
---

# Design System & Portal UX

Goal: a premium, clean, professional tool that a warehouse worker can use with
one hand, a mechanic can use on a phone in bright sunlight, and an owner can
read at a glance. Restraint beats decoration.

## 1. Stack

| Layer | Choice | Notes |
|---|---|---|
| Styling | Tailwind CSS (v4 unless the app already pins v3) | Tokens as CSS variables; no ad-hoc hex values in components |
| Components (custom portals) | shadcn/ui (Radix primitives) | Copy-in components via shadcn MCP; restyle with tokens |
| Components (Medusa Admin) | `@medusajs/ui` + `@medusajs/icons` | Only inside Medusa Admin widgets/routes; do not mix with shadcn in the same subtree |
| Icons | `lucide-react` | One icon family only, 16px inline / 20px buttons, `aria-hidden` when decorative |
| Charts | Recharts (or the dataviz skill's guidance) | Load the `dataviz` skill before writing chart code |

## 2. Tokens (define once in `globals.css`)

- **Colour roles, not names**: `--background`, `--foreground`, `--card`, `--muted`, `--border`, `--primary`, `--destructive`, `--success`, `--warning`, `--info`. Each has a dark-mode pair.
- **Stock state colours** (never the only signal - always pair with a text label or icon):
  - In stock = green/success, Reserved = amber/warning, Sold = neutral/slate, Returned = blue/info, Damaged = red/destructive, In transit = violet/info.
- **Spacing scale**: 4px base (`1, 2, 3, 4, 6, 8, 12, 16` in Tailwind). Page gutter 16px mobile / 24-32px desktop. Card padding 16-24px. Never invent 5px/7px gaps.
- **Type scale**: 12 / 14 / 16 / 18 / 20 / 24 / 30 / 36px, line-height 1.2 for headings, 1.5 for body. One font family (system UI or Inter/Geist). Numbers in tables use `tabular-nums`.
- **Radius**: `--radius: 0.5rem` (8px) for cards/inputs, 6px for buttons, full for pills.
- **Elevation**: 2 levels max (card border + subtle shadow; modal overlay). No glowing shadows.
- **Contrast**: WCAG 2.1 AA - 4.5:1 body text, 3:1 large text/UI borders. Check both light and dark.

## 3. Accessibility (non-negotiable)

- Every input has a visible `<label>`; errors use `aria-describedby` and `aria-invalid`.
- Keyboard: visible focus ring (`ring-2 ring-ring ring-offset-2`), logical tab order, Escape closes dialogs, no keyboard traps.
- Touch targets ≥ 44×44px in the mechanic portal; ≥ 36px elsewhere.
- Toasts and scan results announce via `aria-live="polite"` (assertive for errors).
- Never use colour alone for reserved/sold/damaged.
- Dialogs: title + description, focus trapped, return focus on close.
- Respect `prefers-reduced-motion`.

## 4. Dashboard & admin patterns

- **Layout**: persistent left sidebar on desktop (collapsible to icons), bottom tab bar on mobile (max 5 items, role-based).
- **Page header**: title + one primary action + filters in a second row. No more than one primary button per screen.
- **KPI row**: 3-5 stat cards (In stock, Reserved, Sold today, Pending billing approvals, Returns). Each card = label, big number, small delta or caption.
- **Tables**: sticky header, sortable columns, URL-synced filters/search/pagination (`?q=&warehouse=&status=&page=`), row action menu, badge for state, right-aligned numbers, empty state inside the table, skeleton rows while loading. Density: 44px rows.
- **Detail pages**: summary header (ID, state badge, key facts) → tabs (Items, Ledger, Documents, Activity) → timeline.
- **Forms**: single column max 640px (two columns only for short paired fields), group by section, inline validation on blur + submit, disable submit while pending with spinner, keep values on error, confirm destructive actions by typing or explicit dialog.
- **Destructive/irreversible actions** (void, write-off, cancel): red text button, confirm dialog explaining the ledger effect; never a bare icon.

## 5. States (every data view needs all four)

1. **Loading**: skeletons shaped like the content (not a full-page spinner). Buttons: spinner + disabled.
2. **Empty**: icon, one-line explanation, primary action ("Add opening stock", "Generate labels"). Distinguish "nothing yet" from "no results for this filter" (offer "Clear filters").
3. **Error**: what failed, what to do, a Retry button, and a copyable reference ID. Never a raw stack trace.
4. **Success**: toast + updated row/state; for stock actions show the new qty immediately.

Offline: persistent amber banner "Offline - actions will sync when connected" plus queued-count badge (mechanic portal).

## 6. Printable QR/barcode label layout

- Sizes: default **50 × 25 mm** (2-up on A4 or direct thermal), large **100 × 50 mm** carton label. Use `mm` units and `@media print`; hide app chrome.
- Mandatory fields on every box label: **human-readable box code** (large, monospace), **QR code ≥ 18 × 18 mm**, product SKU, product name (truncate to 2 lines), **QTY IN BOX: N** (bold), warehouse code, lot/batch if present.
- Quiet zone ≥ 4 modules around the QR. Pure black on white. No grey text below 8pt. No background images.
- Test at 203 dpi (common thermal printers): minimum font 8pt, QR ≥ 144px at 203dpi.
- The label code is generated **server-side and only by admin**; the printed code is opaque (see `barcode-qr-labels` skill).

## 7. Scan-flow UX (warehouse + mechanic)

- Full-screen scanner with a clear viewfinder frame; **manual code entry always available** (broken label, bad camera).
- After a scan: sheet slides up with big product name, box code, **qty in box**, and the four buckets: In stock / Reserved / Sold / Available. Haptic + sound feedback; distinct error buzz for unknown/duplicate/invalid codes.
- One primary action per scan result ("Issue 1", "Reserve 2", "Receive box"). Quantity stepper with large +/- buttons, default 1, capped at available.
- Prevent double-submit: disable action once tapped, idempotency key, and a 2s debounce on identical scans ("Already scanned" state).
- Camera permission denied → show manual entry immediately, never a dead end.
- Support handheld Bluetooth scanners (keyboard-wedge: focus hidden input, Enter submits).

## 8. Mobile-first mechanic portal

- Design 360px first; thumb zone at bottom; bottom nav: Jobs / Scan / Parts / Returns / Profile.
- One task per screen. Large titles, 16px inputs (prevents iOS zoom), sticky bottom primary action.
- Mechanic sees stock as **read-only**; there is no edit/delete/adjust control anywhere in this portal. Reservations and returns are explicit actions that create requests/ledger entries.
- Cache last-loaded job and parts list for poor connectivity; queue scan actions offline with visible pending state.

## 9. Tone & polish checklist

- Sentence case everywhere; verbs on buttons ("Reserve parts" not "Submit").
- Empty icons are Lucide outline, 20-24px, muted. No emoji in product UI.
- Consistent radii/borders; no mixed card styles; no purple-on-white AI cliché gradients.
- Before finishing UI work: check 360px, 768px, 1280px; keyboard-only pass; light + dark; loading/empty/error states exist.
