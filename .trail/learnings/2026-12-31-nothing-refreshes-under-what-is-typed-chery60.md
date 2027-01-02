---
title: "Nothing refreshes under what is typed, and drafts of changes to an order"
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 4, tokens: 0 }
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - src/features/orders/components/kitchen/kitchen.css
  - DESIGN.md
  - docs/prd/mt-115-billing-without-internet.md
  - src/features/orders/components/offline/start.test.ts
  - src/features/orders/components/offline/start.tsx
  - src/features/orders/components/offline/words.ts
  - src/app/studio/orders/new/page.tsx
  - src/features/orders/components/billing/take-payment-flow.test.ts
---

## Decided
- `useFresh` never calls `router.refresh()` while something is typed (`paused`) or a sheet is open (`dialog[open]`). A refresh that fails, or isn't answered with 200, makes Next 16.4 load the whole page again.
- A change to an order is kept in sessionStorage under its own key for each order (`offline/draft.ts` with an `orderId`). `readDraft()` without one never sees it, so it can't turn up as a new order. Signing out clears them all.
- While something is typed, prices and sold out come from `useCounterMenu()`, but only when the snapshot's `savedAt` is later than the page's `asOf`. A device whose storage is full keeps an old copy for good.
- After a refusal staff tap "Show what changed". Without it "Check the new total" could never be answered, as the total wouldn't move.

## Tried and ruled out
- Asking `reachable()` first: it only makes the gap smaller.
- Comparing a lost change with its total in it: after a reload the order may already have the dishes, so the total differs and the page wrongly said something wasn't saved. Compare the dishes only.
- `min-width: min-content` for a name on a kitchen ticket: one long word pushes the ticket off the screen. A starting width that wraps works.

## Watch out
- A refresh already on its way when the first dish is tapped can't be called back. If the line dies then, the page still loads again. The draft brings an order back; a half-filled payment is lost.
