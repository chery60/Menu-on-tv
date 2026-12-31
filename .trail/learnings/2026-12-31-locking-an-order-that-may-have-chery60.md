---
title: "Locking an order that may have been sent, on the counter's screens (MT-115)"
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 5, tokens: 0 }
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - DESIGN.md
  - docs/prd/mt-115-billing-without-internet.md
  - src/features/orders/components/counter/counter-order.test.ts
  - src/features/orders/components/counter/counter-order.tsx
  - src/features/orders/components/counter/order-desk.tsx
  - src/features/orders/components/counter/order-panel.tsx
  - src/features/orders/components/counter/typed-before.ts
  - src/features/orders/components/counter/use-order-draft.ts
---

## Decided
- `maybeSent` lives in `use-order-draft.ts` (from the draft), not in the address: `#order-sent` is gone. `change` does nothing while it is true.
- A locked order is text, not disabled fields. The reason sits by the total, and once above the dishes on a phone, where the sheet may be closed.
- An answer without `notPlaced` or `exists` locks a new order. A change to an order has no such flag, so only no answer at all locks it, and any answer unlocks it.
- What was typed for an order we have with other dishes is kept in memory (`typed-before.ts`) and shown on that order's page too, as opening it remounts the counter.
## Tried and ruled out
- Making the whole panel `inert`: a screen reader can't read the order, and "Clear this order" stops working.
## Watch out
- A kept order refused as `other-dishes` must never ask for the kitchen to be told or offer a payment (`isOnOther` in `words.ts`): the first dishes would be made twice.
- The page isn't refreshed while an order is locked. A refresh could show a saved change twice, in the order and in the basket.
