---
title: An order sent again with other dishes is refused (MT-115)
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 8, tokens: 0 }
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - src/app/api/studio/offline/route.test.ts
  - src/features/orders/offline-contract.ts
  - src/features/orders/offline-sales.ts
  - src/features/orders/offline/index.ts
  - src/features/orders/offline/selling.test.ts
  - src/features/orders/offline/selling.ts
  - src/features/orders/offline/draft.ts
  - src/features/orders/offline/hooks.test.ts
---

## Decided
Every placed order keeps `placedAs` (`same-order.ts`): a hash of its secret and what was ordered (dish, size, note, summed quantity). The live counter and the offline route compare a repeat with it and refuse other dishes, naming the order. The secret is in the hash so a short note can't be guessed from it after notes are cleared.
On the device `sendDraft` notes that the order may have been sent before the action goes out. Only `notPlaced` in the answer takes that back.
## Tried and ruled out
Comparing with the order's own lines: deals split them, staff and the kitchen change them and notes are cleared after 23 hours, so an honest repeat would be refused and hold its payment.
Refusing guests' phones and the kiosk too: they look for the earlier order first and show it, and a refusal would hide it.
## Watch out
Check after `place()` too, not only after `bySecret`: two tries can arrive together, and `place()` gives back the first.
An error from the action doesn't mean "not placed": a fault can come after the save.
