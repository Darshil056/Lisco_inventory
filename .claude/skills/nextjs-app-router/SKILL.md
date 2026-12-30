---
name: nextjs-app-router
description: Use when building the Next.js + React + TypeScript frontends (admin/owner, warehouse, sales, accounts, mechanic, customer portals). Covers App Router conventions, server vs client components, route groups per portal, data fetching, forms and server actions, auth boundaries, strict TypeScript, environment variables, PWA/offline for the mechanic portal and project structure. Triggers on "Next.js", "React", "App Router", "page.tsx", "server component", "client component", "TypeScript", "frontend", "portal", "PWA".
---

# Next.js (App Router) + React + TypeScript Standards

Verify the installed Next.js / React versions when the project is scaffolded and follow
the official docs for that version (MedusaDocs/Context7 or docs retrieval endpoint).
Performance rules live in the `react-best-practices` skill - load it when writing components.

## 1. Structure

```
apps/web/  (or web/)
  src/app/
    (auth)/login/
    (admin)/admin/...        # owner/admin portal
    (warehouse)/warehouse/...
    (sales)/sales/...
    (accounts)/accounts/...
    (mechanic)/m/...         # mobile-first, PWA
    (customer)/c/...         # limited view
    api/...                  # only thin BFF routes if needed
  src/components/ui/         # shadcn/ui generated components
  src/components/<feature>/  # feature components
  src/lib/                   # api client, auth helpers, zod schemas, formatting
  src/hooks/
```

- One Next.js app with **route groups per portal** and a shared design system. Split into separate
  apps only if the mechanic PWA or deploy cadence demands it (decide in architecture).
- Each portal has its own layout + navigation + role guard.
- Server code (DB, secrets) never imported into client components. `import 'server-only'` in server modules.

## 2. Server vs Client components

- Default to Server Components. Add `"use client"` only for interactivity (state, effects, event handlers, browser APIs, camera/scanner).
- Push `"use client"` to leaf components; pass serialisable props only.
- Client data fetching: React Query (TanStack Query) against the backend API for portals that are mostly interactive (warehouse scan, mechanic). Server Components fetch for read-heavy pages; don't mix both for the same data without a reason.
- Never put secrets or service-role keys in `NEXT_PUBLIC_*`.

## 3. TypeScript

- `strict: true`, `noUncheckedIndexedAccess: true`, no `any` (use `unknown` + Zod parse).
- Shared API types from Zod schemas in a shared package (`packages/shared` or `src/lib/schemas`).
- Discriminated unions for state machines (`type BoxState = { status: 'in_stock'; ... } | ...`).
- Money as integer paise; format with `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`.
- Dates UTC ISO in transport, display in `Asia/Kolkata`; use a date library already in the project (date-fns / dayjs), not hand-rolled math.

## 4. Forms & actions

- React Hook Form + Zod resolver; schema shared with backend where possible.
- Server Actions for authenticated mutations from Server Components forms; Route Handlers for public/webhook/API endpoints. Validate again on the server.
- After a mutation: `revalidatePath`/`revalidateTag` or React Query invalidation; show optimistic state only where safe (never optimistic for stock quantities that can be rejected).
- Every form: pending state, field-level errors, form-level error, success toast, no lost input.

## 5. Auth & route protection

- Auth session checked in layout/server component **and** on every API call. Middleware is a first-pass redirect only, not the security boundary.
- Role comes from the verified session, never from a URL param or localStorage.
- Mechanic route group: block entirely if role != mechanic. Customer group: scope every query by customer id.
- Logout clears session everywhere; idle timeout for shared warehouse devices.

## 6. Environment & config

- `.env.example` lists variable names only (e.g. `DATABASE_URL`, `MEDUSA_BACKEND_URL`, `NEXT_PUBLIC_API_URL`, `AUTH_SECRET`). Never commit real values.
- Validate env at startup with Zod; fail fast with a readable message.
- `NEXT_PUBLIC_*` only for values safe to expose.

## 7. Mechanic PWA & offline

- Installable PWA (manifest + service worker via next-pwa/Serwist or hand-written) with app-shell caching; cache last jobs/parts reads.
- Queue mutations in IndexedDB with client-generated UUIDs → sent as `Idempotency-Key` on reconnect.
- Show clear offline/queued/conflict UI. Do not pretend a queued action succeeded on the server.
- Camera access requires HTTPS; provide manual code entry fallback.

## 8. Quality gates

- `tsc --noEmit`, ESLint, Prettier clean before a task is called done.
- Unit tests for hooks/utils/state machines (Vitest + Testing Library); Playwright e2e for each portal's critical path (login → scan → reserve → billing → invoice → sold).
- Accessibility: run axe (Playwright) on key pages; keyboard-only pass on forms and dialogs.
- Bundle: dynamic-import heavy pieces (scanner library, PDF viewer, charts).
