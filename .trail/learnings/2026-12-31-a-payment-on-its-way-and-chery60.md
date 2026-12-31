---
title: "A payment on its way, and what must never hold up sending"
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 8, tokens: 0 }
touches:
  - tsconfig.json
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - src/features/orders/offline/hooks.test.ts
  - src/features/orders/offline/hooks.ts
  - src/features/orders/offline/page-cache.ts
---

## Decided
- A live payment is noted under `menuontv.paying.<key>` before the action goes out (`noted.ts`). A Web Lock with the same name is held while the page waits; the browser frees it with the page, so a note without its lock is a lost payment and becomes a sale with `tried: true`.
- The keeper never awaits `keepPage`. Registering the worker can hang behind its own update request after a dead line, and sales then waited until a reload.
- The last text and its result are remembered in `keptFrom` and `entriesFrom`; sending reads the sales once for each one that goes.
## Tried and ruled out
- Waiting for the note's lock instead of `ifAvailable`: a payment still being answered in another tab would block sending.
- A reference at the moment of noting: every live payment would use one up.
## Watch out
- A test proxy that "hangs" must drop the hung connections when the line is back. Otherwise Chrome's six connections stay full and everything looks broken.
- `orKeep` still throws while there is internet, but the payment is then sent by the device itself. Don't tell staff to take it again.
