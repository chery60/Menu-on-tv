---
title: "Sales report and past orders: which day counts"
author: Chery60
date: 2026-12-31
branch: feature/sales-stock
cost: { minutes: 320, tokens: 2635700 }
touches:
  - src/features/orders/past-orders.test.ts
  - src/features/orders/sales-file.ts
  - src/features/orders/sales-report.test.ts
  - DESIGN.md
  - src/app/studio/bills/page.tsx
  - src/app/studio/orders/page.tsx
  - src/app/studio/orders/past/page.tsx
  - src/app/studio/sales/page.tsx
  - src/features/orders/components/sales/bar-rows.tsx
  - src/features/orders/components/sales/month-days.tsx
---

## Decided
- Sales add up bills and payments, never orders. A bill counts on its own `businessDay`, a payment or refund on its own, so a refund never changes an earlier day.
- Past orders and today's total on Orders share `countsOn` in `day.ts`: the day an order ended, or the day it was sold when it was taken without internet.
- Bills and payments of a range are read in one SQL statement, so a payment taken meanwhile is in both or neither.

## Tried and ruled out
- A new index: `bills_day`, `bill_payments_day` and `orders_finished` already serve a month at 300 bills a day (about 0.25 s on a local Postgres 14).

## Watch out
- An order the clock closes ends when it was due to close, not when someone next looks, so it can belong to yesterday while no write has saved it. Read `open()` too.
- A slip can be only on a bill's order, not on the bill. The CSV reads slips from the oldest bill it names, because a refund can be for a bill from before the range.
- `tap(..., { type: 'refunded' })` and other checks weeks ahead outlive the test owner's session; call the reader, not the route.
