---
title: "What a TV page can hold: calories, long categories and long names"
author: Chery60
date: 2026-12-31
branch: feature/menu-finish
cost: { minutes: 30, tokens: 92439 }
touches:
  - DESIGN.md
  - docs/screen-design.md
  - src/features/screen/components/facts.test.ts
  - src/features/screen/components/screen-stage.tsx
  - src/features/screen/fssai-pages.test.ts
  - src/features/screen/loop.test.ts
  - src/features/screen/loop.ts
  - src/features/screen/screen.css
  - src/app/studio/menu/page.tsx
  - src/app/studio/restaurant/restaurant-forms.tsx
---

## Decided
- The calorie and allergen line runs under the whole row, name and stacked prices both, and adds half a row to whichever is taller (`itemRows`). The footer counts as 1.5 rows, 2 on Portrait: measured with all nine allergens on one page.
- A category longer than its page is split evenly over pages in `paginateMenu`, with its heading on each. Before, its last dishes ran off the bottom.
- "Try it" on phones: a focused field is scrolled to sit under where the TV will be once pinned, not where it is now.

## Tried and ruled out
- Reading the pinned TV's current rectangle to place the field: before it is pinned that is the wrong place, and the page scrolled thousands of pixels away.
- A sheet that leaves focus where `showModal` puts it: that is Close.

## Watch out
- `isLost()` in `use-goes-on.ts` must count the sheet's title as unused focus, or "Show what changed" stops taking the keyboard.
- Check a TV change with one ten-dish category, not only the sample menu: its categories are too short to overflow.
