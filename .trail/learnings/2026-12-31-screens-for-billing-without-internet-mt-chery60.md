---
title: Screens for billing without internet (MT-115 slice 3)
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 4, tokens: 0 }
touches:
  - src/features/orders/components/offline/start.tsx
  - src/features/orders/components/offline/order-here.tsx
  - src/features/orders/components/offline/to-pay.tsx
  - src/components/owner/owner-frame.tsx
---

## Decided
- In a cut the owner header's own row turns into "No internet" and "Carry on without internet", at the same height, so nothing moves under a finger. No Orders links are offered in a cut: they lead nowhere.
- After a save, the saved order replaces the page's title and has one chilli button for the next step. With the title left in, "I've told the kitchen" was below the fold at 375x667.
- Places on /studio/offline travel behind `#`, and leaving a page in a cut uses `location.assign` or a plain link, never the router.
- An owner allows a discount from staff with "Allow this discount" (it calls `trySaleAgain`); staff keep "Try again".

## Tried and ruled out
- Holding on to a payment by `tab.id`: ids change when the sale turns out to be on the server or is sent, and an open sheet closed. Hold `order.secret ?? order.orderId`.

## Watch out
- `useEffect(() => window.scrollTo(...))` crashes on leaving the page in new Chrome: scrollTo returns a promise, which React takes for the clean-up. Use braces.
- `orKeep` asks for the internet before it keeps anything, so component tests must stub `fetch`.
- After "Cancel the order" the saved notice stays open: everything it says has to be asked of a cancelled sale too.
- To lose a reply in `cut-proxy.mjs`, lose several: Chrome sends the same request again by itself on a dropped connection.
