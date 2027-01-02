---
title: Telling an order kept on the device from the same order on the server (MT-115)
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 5, tokens: 0 }
touches:
  - src/app/studio/setup/page.tsx
  - src/components/owner/owner-frame.tsx
  - src/features/orders/components/billing/bill.css
  - src/features/orders/components/billing/print.tsx
  - src/features/orders/components/billing/receipt.tsx
  - src/features/orders/components/billing/take-payment-flow.test.ts
  - src/features/orders/components/billing/take-payment.test.ts
  - src/features/orders/components/billing/take-payment.tsx
  - src/features/orders/components/counter/counter-order.test.ts
  - src/features/orders/components/counter/counter-order.tsx
---

## Decided
- Each unpaid order in the offline snapshot has `secretHash`. The device notes the same hash when it keeps an order (`saveSale`) and `tabsHere` matches on it, or on our id once the order is sent. The server's row wins; it gets the kept sale's secret and reference.
- A payment names a matched order by its secret, never by our id: that way the kept order goes first, so a Pay first order can't be marked served before the kitchen hears of it.
- A matched order is never "waiting for payment" in the list: its own sale already asks about the kitchen, or its ticket would print twice.

## Tried and ruled out
- Holding back a new snapshot while such an order waits: it left the list of unpaid orders old, and didn't help an order kept after the snapshot came.

## Watch out
- `put` in `offline/sales.ts` lists its fields: a new one on a kept sale is lost at the first change unless it is added there.
- `crypto.subtle` runs outside Vitest's fake timers: mock `digest` in tests that move the clock.
- Someone may have the payment sheet open while the order gets its number, so ids in the request can be a secret.
