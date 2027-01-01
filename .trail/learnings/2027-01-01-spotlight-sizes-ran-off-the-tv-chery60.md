---
title: "Spotlight: sizes ran off the TV, and how to see it"
author: Chery60
date: 2027-01-01
branch: feature/calories-tv
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - docs/prd/mt-26-promo-studio.md
---

## Decided
- A dish with sizes on Spotlight sets each size's name over its price at 10cqmin, and sizes wrap to a second row. Three sizes under two long names, calories and ready numbers drop to 6.8cqmin so they share one row.
- "Goes well with" sits inside the first pair's row, so the title leaves with the last pair.
- Wherever one price of a sized dish shows alone, the size's name goes next to it (docs/prd/mt-26-promo-studio.md, slices 5 and 6).

## Tried and ruled out
- Sizes side by side at the single price's 15cqmin: the second price left the screen, and "Full ₹320" read as "Full ₹3".

## Watch out
- The sample menu has no sized dish on Spotlight, so the page looks right until you add one. Try sizes, five-digit prices and 16-letter size names on every layout.
- jsdom can't measure. Count the digits still on the screen in a real browser.
- "English, then Hindi" picks its language by the clock, so a check that visits each slide once may only see one pass.
