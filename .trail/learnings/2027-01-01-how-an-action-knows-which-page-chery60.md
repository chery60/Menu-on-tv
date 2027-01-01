---
title: "How an action knows which page it came from, and what a TV link says when it stops"
author: Chery60
date: 2027-01-01
branch: check/next-with-tv-and-demos
cost: { minutes: 840, tokens: 5906985 }
touches:
  - docs/architecture.md
  - docs/platform-plan.md
  - src/features/screen/components/change-in-place.test.ts
  - src/features/screen/components/live-player.tsx
  - src/features/screen/components/one-change.test.ts
  - src/app/permissions.test.ts
  - src/app/studio/actions.ts
  - src/app/studio/demos/actions.test.ts
  - src/app/studio/guard.ts
  - src/components/owner/demo-here.test.ts
---

## Decided
- A page a rep opens keeps its demo in the address (`DemoHere`), and `actionGate` in `guard.ts` compares the Referer with the demo open now. One check covers every action, and no form carries an id (MT-35).
- A TV stops for good only on "removed". "Unknown" shows the card after 5 minutes and keeps asking, so the wrong data on a server never kills a shop's TVs.
- Whatever takes a TV's link away goes through `updateLinks` in the screens repository, or its TVs are never told.

## Tried and ruled out
- The demo id in a layout: a layout isn't drawn again when the page changes, so it keeps the old demo.
- `history.replaceState` with the state that is there: Next.js then doesn't take the address over, and its next refresh drops the change. Pass null.

## Watch out
- A check on "at the next slide" must hear its change less than 4 seconds before that slide, or the 4 second limit passes it too.
- Tests that act as a rep must send a `referer` with `?demo=<id>`.
