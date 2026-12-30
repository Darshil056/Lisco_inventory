---
name: backend-api-standards
description: Use when designing or writing backend code - API routes, Medusa workflows, services, validation, authentication, role-based access control (RBAC), error handling, or security hardening. Covers Node.js/TypeScript, REST conventions, Zod validation, RBAC for owner/admin/warehouse/sales/accounts/mechanic/customer, idempotency and OWASP basics. Triggers on "API", "endpoint", "route", "workflow", "auth", "permission", "role", "middleware", "validation".
---

# Backend & API Standards

## 1. Golden rules enforced in the backend (never trust the client)

1. **SOLD only when an invoice exists.** No endpoint may set a stock item to `sold` without an invoice id. Model it so the state transition and invoice insert happen in one transaction.
2. **Mechanic can never edit inventory.** Mechanic routes may only create *requests* (reserve, consume-request, return). Every mechanic-facing route goes through an explicit role guard; there is no generic "update stock" endpoint reachable by that role.
3. **Barcode/QR generation is admin-only.** Label generation endpoints require owner/admin role and are logged.
4. **Every stock movement writes a ledger entry** in the same DB transaction. No direct `UPDATE stock SET qty = ...` anywhere - go through the domain service.
5. **Never delete records.** Cancel = status change + reverse ledger entry. No `DELETE` endpoints for stock, invoices, reservations, or ledger rows.

## 2. Roles

| Role | Can |
|---|---|
| `owner` / `admin` | Everything, including label generation, adjustments, approvals, user management |
| `accounts` | View invoices, confirm billing requests, create/void invoices (void = credit note + reversal) |
| `warehouse` | Receive stock (GRN), put-away, transfers, pick/pack, issue against approved reservation, returns to stock |
| `sales` | Create customer orders (reservation), view stock availability |
| `mechanic` | View assigned jobs, reserve parts, request consumption, return unused parts - **no inventory edits** |
| `customer` | View own orders/invoices only |

Authorisation is checked **server-side on every request**, by role + resource ownership (IDOR). Hide UI buttons as well, but never rely on that.

## 3. API conventions

- REST, JSON, `/api/v1/...` or Medusa custom routes under `/store` and `/admin` with clear prefixes.
- Resource names plural; actions that are not CRUD are explicit verbs: `POST /reservations/:id/confirm`, `POST /invoices/:id/void`, `POST /boxes/:id/labels`.
- Status codes: 200/201, 400 validation, 401 unauthenticated, 403 forbidden role, 404 not found (also for objects you are not allowed to see), 409 conflict (insufficient stock, duplicate scan, state mismatch), 422 business-rule violation, 429 rate limit, 500 generic.
- Error envelope: `{ "error": { "code": "INSUFFICIENT_STOCK", "message": "Human readable", "details": {...}, "requestId": "..." } }`. Never leak stack traces or SQL.
- Lists: cursor or page pagination (`limit` max 100), `q`, typed filters, stable sort. Return `{ items, nextCursor }`.
- Every mutation accepts an `Idempotency-Key` header (or `requestId` in the body); store and return the first result on retry. Critical for scan actions on flaky mobile networks.
- Dates ISO-8601 UTC; money as integer paise or `numeric(14,2)` strings - never floats.

## 4. Validation

- Validate at the boundary with Zod (or the framework's schema) - body, query, params. Reject unknown fields (`.strict()`) to stop mass assignment.
- Validate business rules in the service/workflow layer, not only in the route: box quantity vs available, state transitions, warehouse permissions.
- Parse and normalise codes (trim, uppercase) before lookup; reject malformed codes with 400.

## 5. Transactions & concurrency

- Any mutation touching stock: open a transaction, lock the affected stock rows (see `postgres-inventory-ledger` skill), re-check availability inside the lock, write ledger, commit.
- Never do read → check → write across separate queries outside a transaction (double-booking).
- External calls (email, PDF service) happen after commit or via outbox; a failed email must not roll back stock.

## 6. Security (OWASP basics)

- Parameterised queries / ORM only. No string-built SQL.
- Session or JWT verified on the server; short-lived access tokens, httpOnly cookies, CSRF protection for cookie-based flows.
- Passwords hashed with argon2/bcrypt; no secrets in code or logs; secrets via env vars documented in `.env.example` (names only).
- Rate-limit auth and scan endpoints; lock account after repeated failures.
- Audit every privileged action (who, what, before/after, IP, requestId) into an append-only table.
- Security headers: CSP, HSTS, `X-Content-Type-Options`, frame-ancestors.
- File uploads (if any): allowlist types, size limit, store outside webroot, random names.
- Run the `security-review` skill / security-reviewer agent on every diff before merge.

## 7. Code structure

- Route handler = thin: auth → validate → call workflow/service → map result to response.
- One module per domain area: `inventory`, `boxes`, `orders`, `billing`, `invoices`, `warehouses`, `reports`.
- Shared types between web and API in one package or generated from the Zod schemas.
- Structured logging with requestId; no `console.log` of PII or tokens.
- Unit-test the workflow logic with a real test database; e2e-test the HTTP boundary with Playwright or supertest.
