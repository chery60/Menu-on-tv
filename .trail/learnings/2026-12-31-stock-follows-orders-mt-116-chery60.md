---
title: Stock follows orders (MT-116)
author: Chery60
date: 2026-12-31
branch: feature/sales-stock
cost: { minutes: 365, tokens: 2449575 }
touches:
  - src/app/studio/page.tsx
  - tsconfig.json
  - DESIGN.md
  - src/app/studio/menu/page.tsx
  - "src/app/studio/stock/[ingredientId]/page.tsx"
  - src/app/studio/stock/add/page.tsx
  - "src/app/studio/stock/dish/[itemId]/page.tsx"
  - src/app/studio/stock/page.tsx
  - src/features/menu/components/menu-editor.tsx
  - src/features/stock/components/low-stock-today.tsx
---

## Decided
- Stock is worked out by comparing portions made with portions taken (`compareOrders`), never by counting taps. Put-backs copy the time and amounts of what they return, so a new recipe or a later count can't change them.
- It runs in Next's `after()`, once the reply is out (`stockFollows`), and again when Stock opens (1 day back), before a recipe is saved, and hourly (3 days back). Orders are read after stock's lock is taken, or an old copy could take a dish back again.
- A paid order the clock ends is completed, not closed, so shops without a kitchen display owe no refunds (D10).
## Tried and ruled out
- Writing stock in the order's own transaction: a stock fault or a held lock would stop a sale.
## Watch out
- Anything that changes an order needs a `stockFollows` line, and `follow.ts` must not import `server-only` or `next/server`: the hourly function runs it outside Next.
- `after()` throws outside a request, so tests that check stock must mock it and run its tasks (see `stock.test.ts`).
- The counter, kiosk and offline component tests time out when the machine is busy; run them alone before blaming a change.
