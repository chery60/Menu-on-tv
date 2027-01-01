---
title: "What may stop a TV, and how to test one that is cut off (MT-23, MT-21)"
author: Chery60
date: 2027-01-01
branch: fix/change-within-10s
cost: { minutes: 752, tokens: 5205794 }
touches:
  - src/features/screen/components/change-in-place.test.ts
  - src/features/screen/components/live-player.tsx
  - src/features/screen/components/screen-stage.tsx
  - src/features/screen/components/use-loop-positions.test.ts
  - src/features/screen/components/use-loop-positions.ts
  - public/sw.js
  - src/features/screen/service-worker.test.ts
  - src/features/screen/ask.ts
  - src/features/screen/components/never-stops.test.ts
  - src/features/screen/daily-reload.ts
---

## Decided
- A TV believes an answer only when it is what it asked for (`ask.ts`, `public/sw.js`), and stops only for `X-MenuOnTV-Screen: removed`. A plain 404 stops nothing: the server that doesn't know a link may be the wrong one.
- The server knows a link was removed from the hashes of removed links in the screens file, kept for a year. Anything new that takes a link away must go through `updateLinks` in `screens/repository.ts`, or that TV plays on for good.
- Every request a TV makes goes through `fetchInTime`, the service worker's too, and never two of one kind at once.
- New content comes up after 4 s at the latest, in the middle of a slide too.

## Tried and ruled out
- A mark on every good answer ("playing"): a new page then refuses an older server's bundles during a deploy. Knowing our answers by their content works with both.
- Trusting the unit tests for hangs. They passed while the service worker's own requests still filled the browser's six connections; only a 3-minute hang on a real page, after a reload in an outage, showed it.

## Watch out
- Some old TV browsers have `fetch` but not `AbortController`. Calling it without a check stops every update there.
- A TV gets a new player only when its page loads again: at 4 am, or when it is switched off and on.
- An older server drops the list of removed links when it saves, so a roll-back forgets them.
- A proxy that holds its connections open after the fault is the honest test. One that drops them hides the problem.
