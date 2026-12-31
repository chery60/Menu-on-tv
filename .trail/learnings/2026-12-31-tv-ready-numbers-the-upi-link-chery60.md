---
title: "TV ready numbers, the UPI link and testing a live stream"
author: Chery60
date: 2026-12-31
branch: feature/pay-pickup
touches:
  - docs/architecture.md
  - src/features/orders/components/billing/payment-sheet.tsx
  - src/features/orders/components/billing/upi-codes.test.ts
  - src/features/orders/components/billing/upi-settings.tsx
  - src/features/orders/components/billing/upi-to-scan.tsx
  - src/features/orders/components/guest/guest.css
  - src/features/orders/components/guest/pay-by-upi.test.ts
  - src/features/orders/components/guest/pay-by-upi.tsx
  - src/features/orders/components/guest/status-page.tsx
  - src/features/pickup/pickup.test.ts
---

## Decided
- Ready numbers are a second event (`pickup`) on the TV's stream, outside the bundle's version. The bundle only says whether to keep room for them.
- The message carries the server's `now`. The TV turns times into its own clock when it hears them, so a TV with a wrong clock still takes numbers down on time.
- How long an order took is `queuedAt` to its last dish's `doneAt`. `readyAt` starts again when a collected order is taken back.
- One builder (`upiLink`) makes every UPI link: guest page, counter, slip and offline. It sorts the orders itself, because callers pass them in different orders.
- A QR code on a slip is drawn in whole dots, or it prints blurred.

## Tried and ruled out
- Chrome's "offline" network setting to test a TV without internet: a stream that is already open keeps getting messages. Kill the server instead.
- A fixed 40 ms wait for the reads behind a stream in tests: too short on a busy machine. Wait for the value.
- Typed numbers in a table of their own: the `screens` document is read at every check anyway.

## Watch out
- `sharedRead` goes by `Date.now()`. A test with a frozen clock keeps getting the first answer.
- An optional field on `OrderingSetup` or `GuestOrder` can break QA's lists of exact fields (`verify-privacy.test.ts`).
