---
name: barcode-qr-labels
description: Use when implementing QR/barcode generation, label printing, scanning flows, box codes or handheld scanner input. Covers payload format, code generation libraries (qrcode, bwip-js), label layout in mm for thermal/A4 printers, camera and Bluetooth scanner UX, offline scanning and duplicate protection. Triggers on "QR", "barcode", "label", "print", "scan", "scanner", "box code".
---

# Barcode / QR Generation, Labels & Scanning

## 1. Code generation rules

- **Only admin (owner/admin role) can generate box codes and labels.** The endpoint is `POST /api/v1/boxes/:id/label` (or Medusa admin route), role-guarded and audit-logged.
- Codes are generated **server-side**, never in the browser. Use an opaque, unguessable, human-readable code:
  `BOX-<WH>-<YYYYMMDD>-<6 random base32 chars>` e.g. `BOX-DEL-20261229-7KQ2MX`.
  Never encode sequential database ids or prices in the QR.
- QR payload: a URL or URN that the app resolves: `prnp://box/BOX-DEL-20261229-7KQ2MX` or
  `https://<host>/s/BOX-DEL-20261229-7KQ2MX`. The server maps the code → box record. One code per box, immutable.
- QR error correction `M` (or `Q` for harsh print environments). Minimum printed size 18×18 mm with a 4-module quiet zone.
- A 1D barcode (Code 128) is optional; if a retailer requires it, encode the same box code. Prefer QR only (more robust on thermal printers, holds more).
- The same code must never be reused, even after the box is empty.

## 2. Libraries (verify version at install time)

| Job | Library | Notes |
|---|---|---|
| QR image/SVG server-side (Node) | `qrcode` | MIT; output SVG for print, PNG for PDF |
| PDF labels server-side | `pdf-lib` or `@react-pdf/renderer` (or Playwright print-to-PDF) | mm page sizes |
| Code 128 barcode SVG | `bwip-js` | BSD; only if 1D needed |
| Camera scanning (web/PWA) | `@zxing/browser` or `html5-qrcode`; native `BarcodeDetector` where supported | Fallback always manual entry |
| Playwright e2e | mock camera or feed an image to the scanner library test harness | Do not depend on a physical camera in CI |

Do not load tracking/analytics scripts from QR redirects. The scan resolves inside our app.

## 3. Label layout (print-ready)

Default carton label **50 × 25 mm**, optional 100 × 50 mm. Implement with a dedicated print route
(`/print/labels?boxIds=...`) using `@page { size: 50mm 25mm; margin: 0 }` and `@media print`.

```
+--------------------------------------------------+
| BOX-DEL-20261229-7KQ2MX        [QR 18x18mm]      |
| HP 56A Toner Cartridge (CF256A)                   |
| QTY IN BOX: 4     WH: DELHI-01    Lot: 2026-11    |
+--------------------------------------------------+
```
- Box code in bold monospace, 10-12pt; product name 8pt max 2 lines; **QTY** bold 11pt.
- Black on white, no grey backgrounds, no colour-only info.
- Thermal printers (203 dpi): keep lines ≥ 0.25mm thick and fonts ≥ 8pt; test one physical print before rollout.
- A4 sheet mode: 2 columns × N rows of 50×25mm labels with 2mm gaps for laser printers.
- Every reprint is logged (who, when, count). Preview before printing (browser print dialog) and support "print failed" reprint.

## 4. Scanning flow (server + client)

1. Client captures code → normalises (trim/uppercase) → calls `POST /api/v1/scan` (or box lookup) with `Idempotency-Key`.
2. Server resolves code → returns box: product, qty in box, on-hand, reserved, sold, available, warehouse, status.
3. Unknown code → 404 with "Unknown label - check the code or contact admin". Malformed → 400.
4. Duplicate scan within 2 s or same action repeated → client shows "Already scanned", server idempotency returns the original result.
5. After a successful stock action, re-fetch the box summary so buckets are current.
6. Log scan events (who scanned what, when, device) for audit; failed scans too.

## 5. Hardware support

- **Phone camera** (mechanic portal): requires HTTPS; request camera only when the scan screen opens; handle permission denied with manual entry.
- **Bluetooth/USB handheld scanners** act as keyboards: keep a focused hidden input on the scan screen, submit on Enter, do not rely on keydown timing. Show the typed code briefly.
- **Offline (mechanic)**: cache product/box lookups for the job; queue scan actions in IndexedDB with a client UUID; sync with that UUID as the idempotency key; show pending/synced/conflict states. The server is the source of truth and may reject a queued reservation if stock ran out.

## 6. Test checklist

- Generate label → print preview → QR decodes to the exact box code.
- Two boxes same product, different codes → scans resolve to the correct qty.
- Empty box scan shows qty 0 and status empty.
- Unknown / tampered / lowercase / whitespace codes.
- Double-tap on "Reserve 1" creates one reservation only (idempotency test).
- Offline queue: 3 queued scans sync in order, one conflict handled visibly.
- Label at 100% scale on A4 and on 50×25mm thermal stock; QR still scannable (phone + handheld).
