---
title: Happy-hour and combo prices in the dish list (MT-111)
author: Chery60
date: 2027-01-01
branch: feature/deal-prices
cost: { minutes: 437, tokens: 3252777 }
touches:
  - DESIGN.md
  - docs/prd/mt-111-counter-and-bills.md
  - src/features/orders/components/counter/dish-picker.tsx
  - src/features/orders/components/counter/order-desk.tsx
  - src/features/orders/components/guest/cart.ts
  - src/features/orders/components/guest/dish-panel.tsx
  - src/features/orders/components/guest/dish-row.tsx
  - src/features/orders/components/guest/guest.css
  - src/features/orders/components/guest/parts.tsx
  - src/features/orders/components/guest/use-ordering.test.ts
---

## Decided
- The list asks `listPrice` and `combosWith` (`src/features/orders/list-prices.ts`), which only call `applyDeals`. A combo is named only when `applyDeals` with all the deals gives that combo, so one that loses to a happy hour isn't promised.
- A deal carries `until` ("6 pm") only for a happy hour. A combo can end on another day, and then the time alone would be wrong.
- "₹59 with Samosa", the menu's own name without "a": "a Idli" reads wrong.
- When a poll makes the same basket dearer, `useOrdering` says "Prices changed" and the button names the new total.

## Tried and ruled out
- A timer on the phone for the end of a happy hour. The phone's clock can be wrong, and the menu is asked for every 30 seconds anyway.

## Watch out
- At the counter the page isn't refreshed while an order is typed. The price goes back through this device's snapshot (`useLatest`), which needs a snapshot newer than the page.
