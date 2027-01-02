---
title: A payment without room to keep goes from its note
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 1, tokens: 0 }
touches:
  - docs/architecture.md
  - src/features/orders/components/offline/being-paid.test.ts
  - src/features/orders/components/offline/needs-look.tsx
  - src/features/orders/components/offline/start.tsx
  - src/features/orders/components/offline/words.test.ts
  - src/features/orders/components/offline/words.ts
  - src/features/orders/offline/index.ts
  - src/features/orders/offline/noted.ts
  - src/features/orders/offline/sales.ts
  - src/features/orders/offline/sending.ts
---

## Decided
- A noted payment that `keepSale` has no room for is sent from its note (`sendNoted` in `sending.ts`), in the same queue, lock and pauses as kept sales. The note's own lock is held through the POST.
- A refusal has nowhere to be written, so it lives in the tab's memory (`fromNotes` in `sales.ts`) and shows as a kept sale that needs a look. It counts only while the note on disk is exactly the text it was about.
- A recorded note drops its key, discount and payments, so with `recordedAt` it is no longer than the note it replaces and fits a storage without a byte to spare.
## Tried and ruled out
- Hiding the card once the order shows as paid: another payment may have paid it, and then this one is owed back. Only the server can tell, by the key.
- `nextRef()` for its reference: it has to write first. A random number above a million needs no storage.
## Watch out
- Mock a full storage by its total length, not by failing one key: the second hides that the refresh, the recorded note and the reference need room too.
- With no room, a Pay first order that arrives late as served (`servedUntold`) from a note is not shown to anyone.
