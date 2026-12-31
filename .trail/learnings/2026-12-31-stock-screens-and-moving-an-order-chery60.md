---
title: Stock screens and moving an order to another table
author: Chery60
date: 2026-12-31
branch: feature/sales-stock
cost: { minutes: 30, tokens: 295239 }
touches:
  - src/app/studio/page.tsx
  - tsconfig.json
  - src/features/stock/components/did-you-mean.tsx
  - DESIGN.md
  - src/features/stock/components/pick-dishes.tsx
  - src/features/stock/components/recipe-draft.test.ts
  - src/features/stock/components/recipe-draft.ts
  - src/features/stock/components/recipe-form.tsx
  - src/features/orders/components/studio/live-orders.test.ts
  - src/features/orders/components/studio/live-orders.tsx
---

## Decided
- A weight is typed as a number beside a two-way unit switch (`amount-box.tsx`). Recipes start on g or ml, counts on kg or litre. Over 5 kg or 5 litres in one dish, Save waits for "Did you mean 120 ml in one?".
- Moving an order lives in the order's sheet. A refused move refreshes the page under the sheet and keeps "Only order 14", but the table has to be picked again.
- The guest's "Order something else" goes away after a move, because that link orders for the table they left.

## Tried and ruled out
- Holding Undo back while the low stock card's page refreshes: a quick tap was lost.
- Giving the picker `key={order.tableId}`: it also reset "Only order 14" to every order at the new table.
- Checking what staff are sent with the page's HTML after tapping a link: that HTML is still the first page's. Ask for each page with the staff cookie, and with the owner's as a control.

## Watch out
- A dev server that was running before a field was added to the order schema keeps its old store and drops the field when it saves. Restart it.
- The bar that sticks at the foot hides a box reached with Tab unless it has a scroll margin (`stock-page.tsx`).
- `git commit -- <folder>` leaves out new files. `git add` them first.
