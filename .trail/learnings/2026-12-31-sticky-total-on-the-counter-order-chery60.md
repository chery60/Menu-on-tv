---
title: "Sticky total on the counter order, and a note that survives a page change"
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 1, tokens: 0 }
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - src/features/orders/offline/hooks.test.ts
  - src/features/orders/offline/sending.ts
  - src/features/orders/verify-offline-kitchen.test.ts
  - DESIGN.md
  - src/features/orders/components/counter/counter-order.tsx
  - src/features/orders/components/counter/order-panel.tsx
  - src/features/orders/components/billing/take-payment-flow.test.ts
  - src/features/orders/components/billing/take-payment.tsx
---

## Decided
- The counter's panel and the phone's sheet share one sticky foot (`sheetFooter`). The panel measures its own top, because a title, a warning or a banner above it moves it down and a fixed `100dvh` height hides the foot below the window.
- "Order 14 saved" lives in a small module store (`saved-order.ts`), in memory, for 20 seconds from when it is said, not from when it is seen: a timer in the page dies when staff leave, and the note would wait for them. It survives the move to Orders and is gone on a reload.
- Clearing an order makes a new secret. If a try may have reached the kitchen, it asks first.

## Tried and ruled out
- `scrollIntoView({ block: 'nearest' })` for a dish just added: a line behind a sticky foot counts as visible, and the page can move too. `showLine` scrolls only the panel.
- `?saved=<order>` in the address: taking it off so a reload stays quiet also drops the prop, and the next 6-second refresh removes the message.

## Watch out
- `isOver` includes served orders. A table that ate first and pays after is served and unpaid, so "Pay the staff" must not use it.
- Chrome cuts a `select`'s text without `scrollWidth` showing it. Look at a picture at 375 px.
