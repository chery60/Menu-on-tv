---
title: A refresh that breaks off halfway (MT-115)
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 1, tokens: 0 }
touches:
  - docs/architecture.md
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - src/app/fonts.ts
  - src/app/global-error.tsx
  - src/app/layout.tsx
  - src/features/orders/offline/after-failure.test.ts
  - src/features/orders/offline/after-failure.ts
---

## Decided
- One error boundary, `src/app/global-error.tsx`, for the whole app. No layout of ours is worth keeping when a page breaks, and a torn answer can break the root layout too, which `error.tsx` never catches.
- Down line: an owner page goes to the page for a cut, every time. Line up: one automatic load in five minutes, then the message. The time is noted in `sessionStorage` before the load.
- The boundary imports `after-failure.ts` and `page-cache.ts` directly, not `offline/index.ts`: it loads on guests' pages too (about 4 KB more there).

## Tried and ruled out
- Keeping the live page standing. React has already taken the page away when the boundary gets the error, with what was typed on it, and `retry` only asks for the page again.
- Logging the error ourselves. Next already writes what a boundary of ours caught to the console, so it would be there twice.
- Telling a network error by its message: Safari words it differently.

## Watch out
- What happens depends on how much arrived. Before the first row (up to about 35% on Orders) Next catches it and loads the page. After it, `TypeError: network error` is thrown while rendering. Near the end nothing may be missing, and the page stands.
- A page load (not a refresh) that breaks off early leaves the header without its scripts. No boundary runs there; reloading opens the page for a cut.
- `framenavigated` in Puppeteer also counts Next's `replaceState`, so one load shows as two.
