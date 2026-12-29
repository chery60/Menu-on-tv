---
title: Owners signed out when a browser became a display or a kiosk
author: Chery60
date: 2026-12-29
branch: fix/stay-signed-in
touches:
  - DESIGN.md
  - docs/decisions.md
  - docs/prd/mt-107-ordering-end-to-end.md
  - "src/app/api/pairing/[code]/route.ts"
  - src/app/studio/orders/actions.test.ts
  - src/app/studio/orders/actions.ts
  - src/features/accounts/session.ts
  - src/features/orders/components/studio/devices.tsx
  - src/features/orders/components/studio/this-device.ts
  - src/features/orders/components/studio/use-this-device.tsx
---

## Decided
- The owner chooses each time a kitchen display or a kiosk is opened on their device: stay signed in, or sign out (D6). Without a choice the server still signs a kiosk out.
- A pairing keeps the hash of the session that entered the code. The browser that collects the link with that same session stays signed in; any other is signed out.

## Tried and ruled out
- Session expiry and the session limit: sessions last 30 days, and each lost session ended in the same second a device was made or paired in that browser.
- Only changing the ticked box's default: a kiosk and a screen paired by code signed out without asking.

## Watch out
- A session is shared by every tab of a browser. Anything that ends it throws the owner out of the tab they work in, a few seconds later if that page refreshes itself.
- This replaces what the ordering learning says about any browser paired by code being signed out.
- Test cafés fill up at 12 devices, and the page then shows an error instead of opening the display.
