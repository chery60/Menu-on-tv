---
title: "Dish rows are counted from measured heights, and the TV is told where columns start"
author: Chery60
date: 2026-12-31
branch: feature/menu-finish
cost: { minutes: 211, tokens: 1869862 }
touches:
  - DESIGN.md
  - docs/screen-design.md
  - src/features/screen/components/parts.tsx
  - src/features/screen/loop.test.ts
  - src/features/screen/loop.ts
  - src/features/screen/name-fit.test.ts
  - src/features/screen/name-fit.ts
  - src/features/screen/screen.css
  - src/features/screen/components/facts.test.ts
  - src/features/screen/components/parts.test.ts
---

## Decided
- `itemRows` in `src/features/screen/loop.ts` must match what the TV draws. Measured at 1080p in rows of 5.2cqmin: one line 1.0, Hindi pair 1.82 (counted 1.9), each extra size 0.88, second name line 0.71, second Hindi line 0.88, facts line 0.5.
- A column really has 0.73 of a row more than `menuFrame` says on the fullest page (Split, nine allergen marks in the key). `SPARE_ROWS` in `name-fit.ts` is 0.7 for that reason.
- `planColumns` says where each column starts, and the CSS breaks there with `column-fill: auto`.
## Tried and ruled out
- Leaving it to CSS column balancing. With rows that mustn't split, the browser's own height can be too short, and the last dish goes to a column off the screen while the page looks half empty.
- 1.2 spare rows for English and Hindi. It leaned on the 1.9 count being generous, which stops being true once dishes have sizes.
## Watch out
- Menus with one kind of dish don't find these faults. Mix sizes, badges, Hindi, long names and nine allergens in one category.
- `/s/<token>` pages take their CSS from `public/player`: run `npm run player` before measuring.
