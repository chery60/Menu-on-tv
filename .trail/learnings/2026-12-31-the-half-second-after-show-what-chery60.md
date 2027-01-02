---
title: "The half second after Show what changed guards the button, not a spot (MT-115)"
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 1, tokens: 0 }
touches:
  - DESIGN.md
  - src/features/orders/components/billing/payment-sheet.tsx
  - src/features/orders/components/billing/take-payment-flow.test.ts
  - src/features/orders/components/counter/counter-order.test.ts
  - src/features/orders/components/counter/counter-order.tsx
  - src/features/orders/components/studio/show-changes.tsx
  - src/features/orders/components/studio/use-run.ts
  - ".serena/.gitignore"
  - ".serena/project.yml"
---

## Decided
For half a second after "Show what changed" goes, `send()` in the payment and in the counter order does nothing (`isLateTap` in `studio/show-changes.tsx`), by finger or key. It starts when that button goes, not when the news comes: with a dish added meanwhile it goes without news, and the button below moves up all the same.

## Tried and ruled out
Dropping only taps on the exact area of the old button: Record can be a few pixels lower, and a tap 8 px down took the money. This replaces what the earlier learning about a late tap says.

## Watch out
A script that taps Send or Save within half a second of the new total is ignored. QA's `changed` waits there.
