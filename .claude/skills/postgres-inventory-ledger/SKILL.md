---
name: postgres-inventory-ledger
description: Use when designing database tables, writing PostgreSQL migrations, queries, transactions or locking for stock, boxes, reservations, invoices, warehouses, or audit trails. Covers append-only stock ledger, row locking to prevent double-booking, idempotency, migrations, indexes and reporting views. Triggers on "database", "schema", "table", "migration", "SQL", "transaction", "lock", "ledger", "audit", "report query".
---

# PostgreSQL Schema, Transactions & Stock Ledger

Target: PostgreSQL 15+ (Medusa v2 uses Postgres). Money: `numeric(14,2)` or integer
paise - never `float`. Timestamps: `timestamptz`. IDs: UUIDv7 or bigserial; human
codes separate (`BOX-2026-000123`, `INV/26-27/0001`).

## 1. Core model (adapt names to Medusa conventions, keep the shapes)

```
warehouses(id, code unique, name, state_code, gstin, is_active)
products   -- Medusa product/variant for catalogue items; custom_parts(id, sku, name, hsn, uom, gst_rate, is_serialised)
boxes(id, box_code unique, product_id, warehouse_id, lot_no, mfg_date, exp_date,
      qty_received, qty_remaining, qty_reserved, qty_sold, status, parent_box_id, received_by, created_at)
stock_ledger(id, occurred_at, warehouse_id, box_id, product_id, movement_type,
             qty_delta, qty_before, qty_after, state_after, ref_type, ref_id,
             actor_id, reason, idempotency_key unique, created_at)
reservations(id, ref_type['order'|'job'|'billing_request'], ref_id, box_id, qty,
             status['active'|'consumed'|'released'|'expired'], reserved_by, expires_at)
invoices(id, invoice_no unique, series, fy, customer_id, place_of_supply, seller_state_code,
         taxable_value, cgst, sgst, igst, grand_total, status['draft'|'issued'|'void'],
         issued_at, irn, irn_status, created_by)
invoice_lines(id, invoice_id, product_id, hsn, description, qty, rate, discount, taxable_value, gst_rate, cgst, sgst, igst, line_total, ref_reservation_id)
billing_requests(id, job_id, mechanic_id, status['submitted'|'approved'|'rejected'|'invoiced'], decided_by, decided_at, note)
stock_transfers(id, from_warehouse_id, to_warehouse_id, status['draft'|'in_transit'|'received'|'cancelled'], ...)
stock_transfer_lines(id, transfer_id, box_id, qty, qty_received)
audit_log(id, actor_id, action, entity_type, entity_id, before jsonb, after jsonb, ip, request_id, at)
```

**Never delete** from `boxes`, `stock_ledger`, `invoices`, `invoice_lines`, `audit_log`. Use
status + reverse rows.

## 2. Stock ledger rules

- Append-only. `REVOKE UPDATE, DELETE` on the table from the app role (or a trigger).
- One row per stock mutation. `qty_delta` sign convention: `+` into stock, `-` out.
- `movement_type` is a Postgres enum or check-constrained text:
  `receipt`, `transfer_out`, `transfer_in`, `reserve`, `release`, `consume`, `sale`, `return_to_stock`,
  `adjustment`, `damage`, `reversal`.
- Every ledger row carries `ref_type` + `ref_id` (e.g. `invoice`, `<uuid>`) so the owner can trace "why did stock change".
- Reverse, don't edit: a cancelled invoice produces a `reversal` row (positive qty back to stock if goods returned) linked to a credit note.
- `qty_before` / `qty_after` are stored for the affected bucket and must match the previous row; add a reconciliation query that asserts chain integrity per box.
- Buckets on `boxes` (`qty_remaining`, `qty_reserved`, `qty_sold`) are a cache. They must only change inside the same transaction as the ledger insert. `CHECK (qty_remaining >= 0 AND qty_reserved >= 0 AND qty_sold >= 0)`.

## 3. Transactions & locking (prevents double-booking)

```sql
BEGIN;
SELECT qty_remaining, qty_reserved FROM boxes WHERE id = $1 FOR UPDATE;
-- re-check availability in app after lock:
--   available = qty_remaining - qty_reserved
UPDATE boxes SET qty_reserved = qty_reserved + $2 WHERE id = $1;
INSERT INTO stock_ledger (...) VALUES (...);
COMMIT;
```

- `FOR UPDATE` on the `boxes` row (or `FOR UPDATE SKIP LOCKED` when auto-allocating across boxes).
- Alternative: a single conditional `UPDATE ... WHERE qty_remaining - qty_reserved >= $2 RETURNING ...`; if 0 rows → insufficient stock. Either way, check availability **inside** the lock.
- Deadlock avoidance: always lock boxes in ascending `box_id` order when touching several.
- Idempotency: unique index on `stock_ledger.idempotency_key`; on conflict, return the existing result.
- Isolation: `READ COMMITTED` is enough with row locks; use `SERIALIZABLE` only for multi-row invariants and retry on serialization failure.
- Keep transactions short; no network calls inside.

## 4. Migrations

- Use the project's migration tool (Medusa migrations / Drizzle / Prisma / node-pg-migrate - decided in architecture, not mixed).
- Every migration is forward-only and reviewed; expand → backfill → contract for renames/drops.
- Add constraints and indexes in the same PR as the feature. `NOT NULL` + `CHECK` + FK; partial unique indexes for "one active reservation per box+ref".
- For big tables, `CREATE INDEX CONCURRENTLY` outside a transaction (note: migration runners that wrap in a transaction need a flag).
- Seed data lives in scripts, not migrations. Never edit an applied migration.

## 5. Indexes you will need

- `stock_ledger (box_id, occurred_at)`, `(product_id, occurred_at)`, `(ref_type, ref_id)`, unique `(idempotency_key)`.
- `reservations (box_id) WHERE status = 'active'`, `(ref_type, ref_id)`.
- `boxes (warehouse_id, product_id)`, unique `(box_code)`.
- `invoices (fy, series, invoice_no)` unique, `(customer_id, issued_at)`.
- Partial indexes for queues: `billing_requests (status, created_at) WHERE status = 'submitted'`.

## 6. Reporting

- Build views for the questions the owner actually asks: stock per warehouse, per product, per box; reserved per mechanic; sold per period; pending approvals; returns; ageing stock (days since receipt).
- Reports read from ledger + current bucket tables; never compute from invoices alone, because reservations and transfers are not invoices.
- A nightly reconciliation job asserts `sum(ledger deltas) == bucket totals` per box and alerts on mismatch.

## 7. Audit trail

- Trigger or service-level append to `audit_log` for every privileged action: adjustments, label generation, invoice issue/void, role changes, approvals.
- Record actor, before/after JSON, request id. Audit log is append-only; retention per company policy.
