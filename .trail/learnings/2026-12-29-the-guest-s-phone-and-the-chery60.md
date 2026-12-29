---
title: "The guest's phone and the kiosk (MT-107)"
author: Chery60
date: 2026-12-29
branch: feature/ordering
cost: { minutes: 8, tokens: 0 }
touches:
  - src/app/studio/orders/actions.test.ts
  - src/app/studio/tvs/page.tsx
  - src/features/orders/orders-file.ts
  - src/features/orders/orders-postgres.ts
  - src/features/orders/orders-repository.test.ts
  - src/features/orders/orders-repository.ts
  - src/features/orders/studio.ts
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - docs/prd/mt-107-ordering-end-to-end.md
---

## Decided
- The phone and the kiosk share `useOrdering`. The phone passes `keep` to save the visit; the kiosk leaves it out, so nothing is ever stored, and a new React `key` clears the last guest.
- The kiosk reuses `guest.css` in rem and only raises the root font size. 22px is the least that keeps every stepper at 64px.
- Each order registers `/order-sw.js` with its own page as the scope, and unregisters it when the order is over.

## Tried and ruled out
- Closing the dialog in an effect cleanup: React Strict Mode closes every sheet as it opens.
- One `/o/` scope for all orders: a tap on the notification can't know which order to open.

## Watch out
- A menu that changes while a guest is choosing (paused, takeaway off, table removed) must say why wherever their buttons disappear.
- Ordering pauses itself 2 minutes after the last kitchen display asks for its board. When testing, keep asking `/api/kitchen/<token>/board`.
- "Dish ran out" marks the dish sold out for the day, so a second test run can't add it.
