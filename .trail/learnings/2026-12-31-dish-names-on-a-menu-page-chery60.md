---
title: "Dish names on a menu page: narrow, two lines, then cut"
author: Chery60
date: 2026-12-31
branch: feature/menu-finish
cost: { minutes: 30, tokens: 327444 }
touches:
  - DESIGN.md
  - docs/screen-design.md
  - src/features/screen/components/facts.test.ts
  - src/features/screen/components/parts.test.ts
  - src/features/screen/components/parts.tsx
  - src/features/screen/loop.ts
  - src/features/screen/screen.css
  - src/features/screen/types.ts
  - src/features/screen/name-fit.test.ts
  - src/features/screen/name-fit.ts
---

## Decided
- `name-fit.ts` decides, page by page, how each dish's name fits: narrow before it is cut, a second line where the page has room, cut last. Widths are guessed from the letters, a little wide, because the page is laid out before it can be measured and must be the same on every TV.
- Extra lines (a second line, a wrapped Hindi name, a badge under its name) are given only from room the page has. They never change which page a dish is on.
- A badge that has no room is left off rather than pushing a dish off the page.
## Tried and ruled out
- Counting second lines when pages are made: with both languages on, a 40-dish menu goes from 3 or 4 pages to 8, because a whole category stops fitting a column.
- `break-inside: avoid` on the category alone: a category taller than a column then split a dish in half between columns. The rows avoid breaks now, and the lone long category (`is-running`) doesn't, so its columns come out even.
## Watch out
- Any line a row can grow by must be in `fit.rows`, or the last dish slides off the page on a full one.
- Hindi in a box with `overflow: hidden` needs padding above and below, or the marks are shaved off.
