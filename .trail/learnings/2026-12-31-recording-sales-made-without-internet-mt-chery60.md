---
title: "Recording sales made without internet (MT-115, server side)"
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 10, tokens: 0 }
touches:
  - src/app/studio/restaurant/page.tsx
  - src/app/studio/restaurant/restaurant-forms.tsx
  - src/features/menu/components/item-row.tsx
  - src/features/orders/components/counter/counter-order.test.ts
  - src/features/orders/components/counter/counter-order.tsx
  - src/features/orders/components/counter/dish-picker.tsx
  - src/features/orders/components/counter/order-panel.tsx
  - src/features/orders/components/guest/guest.css
  - src/features/orders/components/guest/order-copy.test.ts
  - src/features/orders/components/guest/order-copy.ts
---

## Decided
- `recordSale` in `src/features/orders/offline-sales.ts` records an order or a payment once: the order's secret and the payment's key identify it, the slip reference (KTP-2) is only for people.
- An order that arrives served from an earlier ordering day gets `endedAt` = now, not when it was sold, so `payableSince` keeps it under what is still to pay.
- Only `tick` makes an order `closed`; a person makes `cancelled`. So an offline payment taken before `endedAt` may undo `closed`, and must move it to completed or placed: closed and paid would make `refundPaise` say a refund is owed.
## Tried and ruled out
- Checking Vite's browser build for `browser-external`: the bundled code spells it `browser_external`, so the check passed with `node:crypto` in it.
- Checking the discount permission before `settle`: a payment sent again after the permission was taken away must still get its bill back.
## Watch out
- `getOrdersRepository()` gives a new object on each call: spy on its prototype.
- `next build` with its own NEXT_DIST_DIR adds two lines to tsconfig.json. Restore them.
