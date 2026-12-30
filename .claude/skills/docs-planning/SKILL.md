---
name: docs-planning
description: Use when writing requirements, workflow documentation, architecture diagrams, decision records (ADRs) or breaking work into tasks. Produces simple-English requirement docs, Mermaid diagrams (flow, sequence, ER, state), task breakdowns with acceptance criteria, and open-question lists. Triggers on "requirements", "spec", "documentation", "diagram", "architecture", "plan", "tasks", "breakdown", "ADR", "glossary".
---

# Requirements, Architecture Docs & Task Breakdown

Audience: the business owner and a small dev team. Write in **simple English** - short
sentences, active voice, no jargon without a glossary entry. Every doc states its status
and date. Do **not** start implementation from a doc that has unresolved blocking
questions - list them explicitly.

## 1. Requirement doc template (`docs/requirements/<feature>.md`)

```markdown
# <Feature name>
Status: draft | approved by owner (date)
Who uses it: <roles>
Problem: one paragraph - what is painful today.
Goal: one sentence - what success looks like.
Out of scope: bullet list.
Rules / invariants: numbered (link to golden rules when relevant).
Flow: numbered steps (actor -> action -> result -> stock effect).
Screens: list with purpose (link wireframe if any).
Acceptance criteria: Given / When / Then, testable.
Open questions: numbered, each with owner and current assumption.
```

- One feature per doc. Keep it under 2 pages.
- Every stock-touching step names its ledger effect.
- Write acceptance criteria that can become Playwright/unit tests verbatim.

## 2. Mermaid diagrams (use these, no image tools needed)

- **Flowchart** for process: `flowchart TD; A[Scan box] --> B{Available >= qty?}`
- **Sequence** for API/approval flows: mechanic → API → DB → accounts.
- **State machine** for order/part states: `stateDiagram-v2`.
- **ER** for schema: `erDiagram` with cardinalities.
- Rules: max ~15 nodes per diagram, label arrows with verbs, one diagram per concern, no styling that hides meaning. Split big diagrams rather than shrink fonts.

## 3. Decision records (`docs/adr/NNN-title.md`)

```markdown
# NNN - <decision>
Date: YYYY-MM-DD   Status: proposed | accepted | superseded by NNN
Context: what forces the decision.
Options: 1) ... 2) ... (pros/cons, 2-3 lines each)
Decision: one paragraph.
Consequences: what becomes easier/harder; follow-up tasks.
```
Record Medusa-vs-custom choices, DB tooling, auth approach, label format, invoice source.

## 4. Task breakdown (`docs/tasks/<milestone>.md`)

- Vertical slices that deliver something demo-able ("Receive box + print label + scan it"), not "create all tables".
- Each task: ID, goal, depends on, roles affected, files/areas, acceptance criteria, test to add, estimated size (S/M/L).
- Definition of Done: code + tests + types/lint clean + docs updated + acceptance criteria demonstrated + no golden rule violated.
- Sequence: foundation (schema + ledger + auth/RBAC) → inventory/boxes/labels → mechanic flow → billing/invoice → customer orders → reports → polish.
- Mark parallelisable tasks (different agents/files) and never let two tasks edit the same migration or shared schema concurrently.

## 5. Open questions discipline

- Keep one list in CLAUDE.md. Each item: question, why it matters, current default assumption, who decides.
- If a question blocks design, stop and ask; do not silently pick a business rule (GST source, billing approver, warehouse count, box rules, AMC/warranty scope, order source, offline mechanic app).

## 6. Glossary (`docs/glossary.md`)

Box, GRN, reservation, on-hand, available, reserved, sold, in transit, billing request,
credit note, HSN, GSTIN, place of supply, CGST/SGST/IGST, AMC, IRN. One or two lines each.
