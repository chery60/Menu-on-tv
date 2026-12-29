---
title: Walking the kitchen display and Orders page in headless Chrome
author: Chery60
date: 2026-12-29
branch: feature/ordering
cost: { minutes: 7, tokens: 0 }
touches:
  - src/features/orders/components/guest/arrival.tsx
  - src/features/orders/components/guest/guest-app.tsx
  - src/features/orders/components/guest/guest.css
  - src/features/orders/components/guest/use-ordering.ts
  - src/features/orders/components/kiosk/kiosk.css
  - tsconfig.json
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - src/features/orders/verify-clock.test.ts
  - src/features/orders/verify-cooking.test.ts
---

## Decided
- "Use this device" sends the test order before it makes the device, because the server may sign the browser out in that call.
- What a browser remembers (its display's link, cards printed) is keyed by restaurant id: one phone can sign in to two restaurants.
- Refunds, payment and cancelling open the order and ask; handing over is one tap because it can be undone.

## Tried and ruled out
- Checking the "Sound is off" prompt with Chrome's default headless flags: audio starts unlocked. Launch with `--autoplay-policy=document-user-activation-required`.

## Watch out
- Playwright's `tap` can land on the fixed phone tab bar. Scroll the target to the middle first.
- After editing a client component, a running `next dev` can serve old HTML and report a hydration mismatch. Restart it before believing one.
- During a route change the page can hold two `main` elements, one hidden.
