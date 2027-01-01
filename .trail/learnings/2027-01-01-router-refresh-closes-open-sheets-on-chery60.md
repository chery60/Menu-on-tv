---
title: "router.refresh() closes open sheets on a rep's pages"
author: Chery60
date: 2027-01-01
branch: fix/handover-tvs
touches:
  - DESIGN.md
  - src/app/permissions.test.ts
  - src/app/studio/actions.test.ts
  - src/app/studio/actions.ts
  - src/app/studio/demos/actions.test.ts
  - src/features/demos/components/demo-band.tsx
  - src/features/demos/components/hand-over.test.ts
  - src/features/demos/components/hand-over.tsx
  - src/features/demos/connected-tvs.ts
  - src/features/screens/components/studio-forms.tsx
---

## Decided
A page that has to look again by itself (a TV that was just connected, MT-35) calls `lookAgainAction`, a Server Action that refreshes. Its answer is drawn into the page that is there, so open sheets and typed text stay.

## Tried and ruled out
`router.refresh()`: when the address changed after the page opened, the first refresh counts as another page and builds everything anew. `DemoHere` adds `?demo=` to every rep's page, and the connect form takes `?code=` away, so the handover sheet closed and "Connected" was lost.

## Watch out
A client refresh is still used in the price sheet and today's special. Both close anyway when they refresh.
