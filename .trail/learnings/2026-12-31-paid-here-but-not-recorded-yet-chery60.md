---
title: "Paid here but not recorded yet, and a sheet that holds while it saves (MT-115)"
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 9, tokens: 0 }
touches:
  - DESIGN.md
  - docs/prd/mt-115-billing-without-internet.md
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - src/features/orders/offline/hooks.test.ts
  - src/features/orders/offline/hooks.ts
  - src/features/orders/offline/page-cache.ts
---

## Decided
- `paidHere(all)` in `components/offline/words.ts` is the one answer to "was this order paid on this device?". It counts waiting payments and one refused only for its discount, and follows an order we have with other dishes to our own id. Everything on live Orders that offers a payment asks it.
- Orders paid here go into `leftOutIds` when the rest of their table pays. Without that the server refuses the payment, as it takes them for a round staff haven't seen.
- A payment that throws without an answer is saved with `saveSale(sale, { tried: true })` at once and shown as "Paid, slip KTP-2". It has the same key, so it counts once.
- `Sheet` opens itself again when a browser closes it while `held`. A page closes it with `closeSheet`, which marks it as meant.
## Tried and ruled out
- A `beforeunload` listener in an effect while `pending`: it also asks when we move to the page for a cut ourselves. It is added and removed around the action instead.
- Filtering paid orders in the `useState` for `?pay=`: `useSales()` is empty on the server and at hydration.
- Moving focus from each button's own handler: the card is often gone before the handler ends. `useGoesOn` watches the lists instead, and only after a tap.
## Watch out
- Chrome lets a page refuse only the first Esc or Back. The next one closes a modal dialog whatever `cancel` says.
- A sale that is no longer listed isn't always sent: an owner sorted it out, another tab signed out, or the data was cleared.
