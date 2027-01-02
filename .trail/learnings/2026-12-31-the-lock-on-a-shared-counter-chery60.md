---
title: The lock on a shared counter (MT-118)
author: Chery60
date: 2026-12-31
branch: design/roles
cost: { minutes: 482, tokens: 3492536 }
touches:
  - src/features/accounts/components/counter-lock.test.ts
  - src/features/accounts/components/who-here.test.ts
  - DESIGN.md
  - docs/prd/mt-118-staff-roles-and-shifts.md
  - src/app/studio/restaurant/restaurant-forms.tsx
  - src/features/accounts/components/counter-lock.tsx
  - src/features/accounts/components/pick-pin.tsx
  - src/features/accounts/components/set-up-counter.tsx
  - src/features/accounts/components/who-here.tsx
  - src/features/shifts/components/count-cash.tsx
---

## Decided
- The lock is a modal dialog over the page, and whether it is on is kept in a module (`locked.ts`), not in the page. The page stays mounted, so a half-taken order survives.
- For another person the page is read again (`router.refresh()` in a transition) before the lock goes. For the same person nothing is read.
- The server must also say nobody is in (`here: null`), because a reload forgets the module.

## Tried and ruled out
- Keeping "locked" in the lock component's own state: Back shows an earlier page from Next's cache with its own lock, which was open.
- Going to the page for a cut on a device that can't sell without internet: it is a browser error page. There only the person who was in can go on.

## Watch out
- Next hides a page someone leaves instead of removing it, so `document.querySelector('dialog')` finds the hidden page's too. Use `checkVisibility()` in a browser walk.
- Measuring what a sticky bar covers needs `prefers-reduced-motion: reduce`, or smooth scrolling is still moving.
- `next dev` has no service worker, so a cut can only be walked in a build.
