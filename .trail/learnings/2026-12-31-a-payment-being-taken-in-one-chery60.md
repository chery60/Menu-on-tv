---
title: "A payment being taken in one tab, seen by every other (MT-115)"
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 1, tokens: 0 }
touches:
  - src/features/orders/components/billing/tabs-to-pay.tsx
  - src/features/orders/components/offline/needs-look.tsx
  - src/features/orders/components/offline/start.tsx
  - src/features/orders/components/offline/to-pay.tsx
  - src/features/orders/components/offline/use-paid-here.ts
  - src/features/orders/components/offline/words.test.ts
  - src/features/orders/components/offline/words.ts
  - src/features/orders/components/studio/live-orders.tsx
  - src/features/orders/offline/fixtures.ts
  - src/features/orders/offline/index.ts
---

## Decided
- A noted payment (`menuontv.paying.<key>`) is in `useSales().paying`, never in `all` or `waiting`: those are sent, and a note belongs to the page that waits. `unsentCount` counts it, so signing out warns.
- In the maps of slips its value is `BEING_PAID`, which is never empty: many places only ask whether there is a slip.
- A note that is recorded gets `recordedAt` instead of going, and `forgetSent` removes it. A note that only goes was refused. Without that another tab can't tell the two apart, and its older orders would offer the payment again.
- A slip is released by orders read after the payment left (`readAt >= leftAt`), both by the server's clock: the answer to a sale carries `x-server-time`.
- The sheet that records leaves out its own note by its key, not by its orders.
## Tried and ruled out
- Releasing a slip when any newer list of orders arrives: one read before the payment was sent can arrive after it.
- Holding on to every note that goes until newer orders: a refused payment has to be offered at once.
## Watch out
- `catchUp` joins one that is already going, also one from an earlier test in the same file: await it once before the test starts.
- `recordedAt` is by `counterNow()`, as a Server Action's answer carries no time.
