---
title: "Names on sales from a shared counter: only our own record confirms them"
author: Chery60
date: 2027-01-01
branch: fix/confirmed-names
cost: { minutes: 59, tokens: 120560 }
touches:
  - docs/architecture.md
  - src/app/api/studio/offline/counter.test.ts
  - src/app/studio/actions.test.ts
  - src/app/studio/restaurant/actions.ts
  - src/features/counter/book.test.ts
  - src/features/counter/book.ts
  - src/features/counter/client.ts
  - src/features/counter/contract.ts
  - src/features/counter/who-is-in.ts
  - src/features/orders/components/billing/still-owed.ts
---

## Decided
- At the shared counter only our own note of who was in confirms a name on a payment or a cancelled order, also when that person sends it. `sentBy` is the sign for "not confirmed"; `noted` is who our record names instead.
- So every path that sends, asks for the menu or lets someone in calls `tellCut` first, and stops when it gets no answer. A payment taken while others are being sent is told before it goes.
- An order is noted by the hash of its secret, never by its `id` on the device: that is the secret.
- Notes count for a week. When the 500 payments are full, only those older than a day make room.
## Tried and ruled out
- Taking the sender as proof at a counter: a changed tablet waits until the other person types their PIN.
- Pushing out the oldest note when it is full: a made-up pile would then free a payment to be noted again under the next one in.
- Requiring a note for cancellations without telling them: every honest one would read "not confirmed".
## Watch out
- A tablet that holds its report back until someone else types their PIN still gets that name. We accept it.
- Tests of PINs take seconds under load: never run Chrome and a server beside them.
