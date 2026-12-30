---
name: inventory-warehouse-domain
description: Use when modelling or implementing stock states, boxes, warehouses, warehouse transfers, GRN, reservations, returns, adjustments or stock reports. Covers the business meaning of IN STOCK / RESERVED / SOLD, box-level quantities, multi-warehouse rules and the invariant that sold requires an invoice. Triggers on "stock", "inventory", "box", "warehouse", "reserved", "sold", "transfer", "GRN", "return", "adjustment", "stock count".
---

# Inventory & Warehouse Domain Rules

## 1. Vocabulary (use these words in code, DB and UI)

| Term | Meaning |
|---|---|
| **Box** | Physical carton identified by one unique code/QR label. Holds `qty_received` units of one product. A box can be split (child box) only via an explicit admin/warehouse action that writes ledger entries. |
| **In stock (on hand)** | Units physically in a warehouse, not reserved, not sold. `qty_remaining` = on-hand units still owned by us. |
| **Reserved** | Units promised to a customer order or a mechanic job but still physically in the warehouse. Not sold. Still in stock physically, not available to promise. |
| **Available** | `qty_remaining - qty_reserved`. What a new reservation may take. |
| **Sold** | Units on an issued invoice. **Cannot exist without an invoice.** |
| **Returned** | Sold units coming back: goods physically received back → return-to-stock ledger entry (if sellable) or damaged. The invoice is adjusted by a credit note, never edited. |
| **In transit** | Units moved out of a source warehouse and not yet received at destination. Not available at either warehouse. |
| **GRN** | Goods Received Note - record of what physically arrived against a supplier, with box quantities. |
| **Adjustment** | Admin-only correction with mandatory reason; writes ledger entries. |

## 2. Invariants (assert them in tests)

1. For every box: `qty_received = qty_remaining + qty_sold + qty_in_transit + qty_damaged + qty_returned_waiting` (choose the final formula once, document it in CLAUDE.md, and test it).
2. `qty_remaining >= qty_reserved >= 0` and `qty_sold >= 0`.
3. A unit is in exactly one state at a time (in stock / reserved / in transit / sold / damaged). Sum across states never exceeds `qty_received`.
4. `sold` transitions happen only from an issued invoice line (customer dispatch invoice, or mechanic consumption invoice after accounts approval). Mechanic *consumption* without an invoice is **RESERVED → USED (pending billing)**, not sold.
5. Unused reserved parts go back to available (reserve released) and the ledger records `release`.
6. Mechanic role can never call adjustment, transfer, receipt or delete. Mechanic actions are requests: reserve, mark-used (billing request), return-unused.
7. Every state change writes exactly one ledger row, in the same transaction.

## 3. Mechanic flow (box-level)

```
Warehouse issues? No - mechanic takes parts:
  reserve   : available -> reserved        (reservation type 'job', mechanic_id, qty)
  used      : reserved  -> used_pending    (creates billing_request lines; NO invoice yet)
  unused    : reserved  -> available       (release reservation, ledger 'release')
Billing:
  accounts approves billing_request
  invoice issued (invoice lines reference the used reservations)
  used_pending -> SOLD                     (ledger 'sale' referencing invoice id)
Rejection: accounts rejects -> parts stay reserved or are returned -> release back to available.
Partial: mechanic uses 2 of 3 reserved -> 2 go to billing, 1 released.
```
- A mechanic may reserve only from boxes in warehouses they are allowed to draw from (decide in open questions).
- Reservations expire (configurable, e.g. 7 days) → job returns to `expired`, stock released. Expiry must be a ledger entry too (by system actor).

## 4. Customer order flow

```
Order placed        -> reservation 'order' (reserved)        [stock not yet sold]
Invoice issued at dispatch -> reservation consumed -> SOLD    [ledger 'sale' with invoice id]
Dispatch            -> goods leave warehouse (physical)
Cancelled before invoice -> release reservation (available)
Return after invoice     -> credit note + return-to-stock (ledger 'return_to_stock') or damaged
```
Picking: warehouse picks specific boxes for the order (box-level allocation). If a box has 3 and the order needs 2, reserve 2 from that box; the remaining 1 stays available.

## 5. Multi-warehouse

- Stock belongs to exactly one warehouse at a time. No global "unassigned" stock.
- Transfer = two-step: `transfer_out` (source: available -> in_transit, ledger out) then `transfer_in` at destination (ledger in). Discrepancy at receipt (damaged/missing) is recorded explicitly, not silently adjusted.
- A reservation is pinned to a warehouse (and boxes); fulfilling from another warehouse = cancel/re-reserve, not a silent switch.
- Reports always filterable by warehouse; owner sees consolidated + per warehouse.

## 6. Receiving (GRN)

1. Admin/warehouse chooses supplier + expected items (optional).
2. For each box: product, qty, lot/expiry if relevant, warehouse → create box → ledger `receipt`.
3. Box label is generated **by admin only** (see `barcode-qr-labels` skill). Warehouse's job is to stick/scan labels, not create codes.
4. A box label is printed once; reprint is allowed and logged.

## 7. Edge cases to always handle

- Scanning the same box twice (debounce + idempotency).
- Partial box: reserve more than available → 409 `INSUFFICIENT_STOCK` with the available number.
- Concurrent reservation of the last unit → exactly one succeeds (row lock).
- Return of a non-sellable part (damaged) → goes to damaged, not available; ledger + audit.
- Box empty → status `empty`, still visible in history, never deleted.
- Transfer received with fewer units → discrepancy record, owner notification.
- Mechanic offline scan → queued action submitted later; server may reject if stock no longer available (show conflict clearly).

## 8. Reports the owner expects

In stock / reserved / sold totals; per warehouse; per box; per mechanic (reserved, used, pending billing, returned); pending billing approvals; returns; ageing stock (> N days); stock movements in a date range (from ledger); GST-ready sales summary (from invoices) — hand GST parts to `gst-billing-expert`.
