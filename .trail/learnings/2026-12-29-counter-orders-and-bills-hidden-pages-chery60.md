---
title: "Counter orders and bills: hidden pages, money in one step"
author: Chery60
date: 2026-12-29
branch: feature/counter-billing
cost: { minutes: 48, tokens: 1269824 }
touches:
  - docs/architecture.md
  - docs/prd/mt-107-rush-hour.md
  - docs/prd/mt-111-counter-and-bills.md
  - docs/roadmap-pos.md
  - src/app/studio/orders/page.tsx
  - src/features/menu/components/sheet.tsx
  - src/features/orders/components/billing/take-payment.test.ts
  - src/features/orders/components/billing/take-payment.tsx
  - src/features/orders/components/counter/counter-order.tsx
  - src/features/orders/components/guest/cart.ts
---

## Decided
- Every way of paying, the kitchen display's "Mark paid" too, goes through one `settle` in the orders repository: bill, payments and paid orders in one transaction, under the restaurant's lock. `applyMove` can't touch money. Bills and payments are only ever added to; a refund is a row of its own (ADR-012).
- Combo savings are put into the lines' own prices, so every total and refund still adds up from the lines.

## Tried and ruled out
- Opening the payment sheet from page state after "Send and take payment". It needs the table's other rounds, so the counter goes to `/studio/orders?pay=<order>` instead.

## Watch out
- Cache Components hides a page you leave instead of removing it. A modal dialog left open there blocks every tap on the next page, and typed state is still there on return. `Sheet` now closes itself when its page is left; clear a form before `router.push`.
- Vitest only picks up `src/**/*.test.ts`. A `.test.tsx` file is silently never run: use `createElement`.
- PGlite has one connection, so it can't show a race. Check locks against a real Postgres with two pools.
