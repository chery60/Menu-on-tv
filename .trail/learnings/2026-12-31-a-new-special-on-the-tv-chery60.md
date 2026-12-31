---
title: "A new special on the TV: show it when the TV hears, don't plan the moment"
author: Chery60
date: 2026-12-31
branch: fix/special-now
cost: { minutes: 44, tokens: 137341 }
touches:
  - tsconfig.json
  - src/features/screen/loop.ts
  - "src/app/api/s/[token]/events/route.ts"
  - src/features/screen/components/live-player.tsx
  - src/features/screen/components/screen-stage.tsx
  - src/features/screen/components/special-now.test.ts
  - src/features/screen/loop.test.ts
  - DESIGN.md
  - docs/prd/mt-29-fssai-display.md
  - docs/screen-design.md
---

## Decided
- `specialShowing` (loop.ts) starts when the TV hears of the pick and ends on a side-zone beat. If the loop would show the special again right then, both are one showing. `sideLoopStart` stays, because it is what brings a shop's TVs back in step after it.
- Only `LivePlayer` starts a showing. It remembers the newest `specialSetAt` it has heard of and whether it is catching up after a start or a cut.

## Tried and ruled out
- Working out the moment in advance (`sideLoopStart` with a 3 s lead) and swapping at the next slide: a TV that heard late waited a whole pass (39.6 s), and 15 s promos took up to 18 s.
- Comparing with the special in the playing bundle: sold out and then back in stock looks like a new pick.
- Keying the main zone by slide name: on Full board two equal menu pages can follow each other when a promo ends, and the second one's progress bar never starts.

## Watch out
- The stage must call `onBoundary` at the side zone's own beats during a showing, or Remove and sold out wait for it to end.
- A first showing can last any number of milliseconds. Proof of play (MT-31) counts whole seconds only.
- Fake-clock tests with an instant server hide clock bugs: give the answer some delay.
