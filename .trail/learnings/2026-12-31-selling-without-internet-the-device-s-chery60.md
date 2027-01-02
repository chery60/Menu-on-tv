---
title: "Selling without internet, the device's side (MT-115)"
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 1, tokens: 0 }
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - docs/architecture.md
  - docs/prd/mt-115-billing-without-internet.md
  - src/features/orders/offline/hooks.test.ts
  - src/features/orders/offline/sending.ts
  - src/features/orders/verify-offline-kitchen.test.ts
  - DESIGN.md
  - src/features/orders/components/counter/counter-order.tsx
  - src/features/orders/components/counter/order-panel.tsx
---

## Decided
- Each sale has its own localStorage key and a short Web Lock (`menuontv.counter`) guards every change; a second lock (`menuontv.counter.send`) lets one tab send. Never hold the first while waiting for the network.
- A sale is marked `tried` before its first POST: from then on it can't be cancelled, as it may have arrived.
- A sent order stays until a newer snapshot is here, so it is listed once under what is still to pay.
- Waits go by `performance.now()`: devices put a wrong clock right just when the internet returns, and `Date.now()` could stop sending for hours.
- The page fills the worker's cache, not the worker: page last, then drop files no longer named.
## Tried and ruled out
- `navigator.onLine` alone: a Wi-Fi without internet says it is online.
- Asking for the snapshot before looking for internet: on a line that hangs, the page said "looking" for over 20 seconds.
- The browser's offline switch to test a cut: it doesn't cover the service worker. Use a proxy that drops or hangs.
## Watch out
- `experimental.useOffline` keeps actions pending in a cut and would break `orKeep`.
- After `saveSale` or `orKeep`, make a new secret; go to the page with `window.location.assign`, as the router needs the internet.
- Chrome sends a POST again by itself when a kept-open connection drops, so every live action needs a secret or a key.
