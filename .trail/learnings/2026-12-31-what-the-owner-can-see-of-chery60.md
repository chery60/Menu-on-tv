---
title: "What the owner can see of an offline sale, and what a signed-out browser keeps (MT-115)"
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 1, tokens: 0 }
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - src/features/orders/offline/forget.ts
  - src/features/screens/components/pair-screen.forget.test.ts
  - src/features/orders/offline/draft.ts
  - src/features/orders/offline/fixtures.ts
  - src/features/orders/offline/hooks.test.ts
  - src/features/orders/offline/hooks.ts
  - src/features/orders/offline/index.ts
  - src/features/orders/offline/sales.test.ts
---

## Decided
- The server decides about a discount staff gave: the device sends `discountByStaff` beside the sale, never inside it. Inside, saving the same payment twice would look like another payment. A replay of one already recorded still gets its bill.
- "Was the deal on" goes by the promo's schedule at the time of the sale plus a minute before, not by `promoStatus`, which also asks what is sold out or hidden now.
- A bill gets its price notice in `settle()` from its orders, whoever takes the payment, so an order from a cut that is paid on the live page is marked too.
- The mark for "this browser was signed out" is compared by value, not by time: devices put their clock hours back when the internet returns.
- After a 401 the snapshot loses its etag, or the same person signing in again would get a 304 and keep the emptied copy.

## Tried and ruled out
- The mark in memory with `performance.now()`: another tab doesn't see it.
- `offline.told` on every offline order: it goes stale when staff tell the kitchen later, so only a cancelled one has it.

## Watch out
- A new field on a kept sale goes in `keptSchema` and in `put` in `offline/sales.ts`, or it is lost on the next change.
- The pairing screen imports `offline/forget`, which must stay free of zod and the menu's schemas: it runs on cheap TVs.
- Dish names in tests must be the menu's own, or `pricesDiffer` is true.
