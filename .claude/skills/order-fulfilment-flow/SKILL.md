---
name: order-fulfilment-flow
description: Use when designing or implementing the mechanic parts flow, customer order flow, billing approval, invoices, returns or dispatch. Covers state machines, who can trigger each transition, ledger effects, and edge cases like double-booking, partial returns and rejected billing requests. Triggers on "order", "fulfilment", "dispatch", "billing request", "approve", "return", "state machine", "workflow", "reservation".
---

# Order, Billing & Fulfilment Flows

## 1. Golden invariants

- **SOLD <=> an issued invoice line exists.** Never set sold as a side effect of dispatch or usage alone.
- Every transition below writes exactly one ledger row; the state change and ledger insert share one transaction.
- Only listed roles may trigger a transition; everything else returns 403.
- A transition that fails its guard (wrong state, insufficient quantity) returns 409 and changes nothing.

## 2. Mechanic parts flow

States of a `job_part` (one row per mechanic + job + box allocation):

```
requested? (no)   -- reserve by mechanic -->  RESERVED
RESERVED          -- mechanic marks used -->  USED_PENDING_BILLING   (creates billing_request line)
RESERVED          -- mechanic returns  -->    RELEASED (back to available, ledger 'release')
RESERVED          -- expires (cron/system) -> RELEASED
USED_PENDING_BILLING -- accounts approves -> INVOICED: invoice issued -> SOLD (ledger 'sale')
USED_PENDING_BILLING -- accounts rejects  -> RETURNED_TO_STOCK (if part returned) or REJECTED (disputed)
USED_PENDING_BILLING -- partial approval  -> split lines
```

| Transition | Actor | Ledger | Notes |
|---|---|---|---|
| Reserve | Mechanic | `reserve` (qty_reserved +n) | Cannot exceed available; mechanic never edits qty directly |
| Mark used | Mechanic | none yet (still reserved) | Creates `billing_requests` row in `submitted` |
| Return unused | Mechanic | `release` (qty_reserved -n) | Available again in the same warehouse/box |
| Approve billing | Accounts / admin | none | Guard: billing_request status = submitted |
| Issue invoice | Accounts | `sale` (qty_reserved -n, qty_sold +n, ref invoice) | Invoice lines reference the used reservations |
| Reject billing | Accounts | `release` if returned to stock | Reason mandatory |

Rules:
- A mechanic can reserve parts for **their own assigned job** only.
- Mechanic portal has no "adjust stock", "transfer", "delete" action anywhere.
- Billing request total is computed from the job's used parts; admin/accounts may edit line quantities before approval only with audit trail (decide in open questions).
- Invoice goes to the customer/job party (whoever is billed - confirm in open questions).

## 3. Customer order flow

```
DRAFT -> CONFIRMED (reservation 'order' created per box allocation; ledger 'reserve')
CONFIRMED -> PICKED (warehouse picks boxes; no stock state change)
PICKED -> INVOICED (invoice issued; ledger 'sale' ref invoice; reservations consumed; state SOLD)
PICKED -> CANCELLED (all reservations released, ledger 'release')
CONFIRMED -> CANCELLED (reservations released)
INVOICED -> RETURNED (credit note issued; ledger 'return_to_stock' or 'damage')
```

| Transition | Actor | Stock effect |
|---|---|---|
| Confirm order | Sales / admin | Reserve from chosen boxes in one warehouse (or fulfill from multiple warehouses with separate reservations) |
| Pick / pack | Warehouse | Marks picked; no qty change |
| Dispatch + invoice | Accounts / admin | Invoice issued → SOLD. **Dispatch and invoice should be one workflow**, or dispatch is blocked until invoice exists |
| Cancel | Sales / admin (not after INVOICED) | Release reservations |
| Return | Accounts / admin | Credit note + return-to-stock ledger; goods go to sellable or damaged |

- An order line must be fully allocated to specific boxes before it can be invoiced (box-level traceability).
- Partial dispatch: support invoice per dispatch (partial invoice referencing the order) or forbid until full allocation - decide in open questions.

## 4. Authorization matrix (summary)

| Action | Owner/Admin | Warehouse | Sales | Accounts | Mechanic | Customer |
|---|---|---|---|---|---|---|
| Receive stock / GRN | ✔ | ✔ | - | - | - | - |
| Generate box labels | ✔ | - | - | - | - | - |
| Adjustment / write-off | ✔ | - | - | - | - | - |
| Warehouse transfer | ✔ | ✔ | - | - | - | - |
| Reserve parts (job) | - | - | - | - | ✔ (own job) | - |
| Mark used / billing request | - | - | - | - | ✔ | - |
| Approve billing / issue invoice | ✔ | - | - | ✔ | - | - |
| Create customer order | ✔ | - | ✔ | - | - | - |
| Dispatch | ✔ | ✔ | - | - | - | - |
| View own orders/invoices | ✔ | - | ✔ | ✔ | - | ✔ (own) |

Adjust the table only with the user's approval; it lives in code as a single permission map tested by unit tests.

## 5. Edge cases (explicit tests required)

1. **Double-booking:** two reservations for the last unit concurrently → one succeeds, one gets 409 `INSUFFICIENT_STOCK`.
2. **Partial box:** box has 5, reserve 3 → available 2; another order reserves 2; third gets 409.
3. **Partial return:** mechanic reserved 3, used 2, returned 1 → invoice for 2, stock available back to original box.
4. **Return after invoice:** full return → credit note + stock back; damaged return → damaged bucket, not available.
5. **Invoice issuance race:** approving the same billing request twice → second call is a no-op/409, invoice series never duplicates.
6. **Cancel after invoice attempt:** not allowed; must use credit note.
7. **Offline mechanic scan:** queued reserve syncs after another mechanic took the last unit → server rejects, app shows conflict and suggests another box.
8. **Transfer in transit:** stock not available at source or destination until received.
9. **Expired reservation:** cron releases stock with ledger entry; late "used" action for expired job → 409 with clear message.
10. **Invoice void:** allowed only if not dispatched (decide), or via credit note; always reverse ledger, never delete.

## 6. Workflow implementation notes (Medusa v2)

- Implement each transition as a Medusa workflow (steps + compensating rollback) or a domain service method wrapped in one DB transaction; do not scatter logic in route handlers.
- Route handler: auth → role check → Zod validate → workflow.run → map errors to HTTP codes.
- Emit domain events (`stock.reserved`, `billing.submitted`, `invoice.issued`, `stock.sold`) for notifications and reports, but never rely on events for state correctness.
- Consider Medusa's own order/reservation modules only where they fit; box-level tracking and the billing-approval gate are custom (see CLAUDE.md split).
