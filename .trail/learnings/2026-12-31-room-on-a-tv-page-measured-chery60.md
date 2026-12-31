---
title: "Room on a TV page: measured, and steady when a dish sells out"
author: Chery60
date: 2026-12-31
branch: feature/pay-pickup
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
---

## Decided
- The ready-numbers strip takes 2.9 rows on Board, Split, Spotlight and Portrait, and 1.6 where it stands in for the ticker (L-bar, Ticker). Both were measured on the page, not worked out from the CSS.
- A category over several columns never leaves its heading over fewer dishes than the next column has, unless the first column would be too tall (`breakColumns` in `loop.ts`).
- A Hindi name counted at two lines keeps both (`min-height` on `.scr-hi.is-wrap`). Widths are guessed a little wide, so a name can fit on one line for sale and need two beside "Sold out".
- "Call a number" says when no TV with ready numbers is on. It never promises a number "in a few seconds" to a TV that is off.

## Tried and ruled out
- Padding under a clamped Devanagari name: it saves the deepest marks but shows the tops of the third, cut line. A more open line with the extra taken back in the margins does both, at the same height.

## Watch out
- A script that jumps the TV's clock must wait for `data-slide` to match before it measures, or it reads the page before.
- "English, then Hindi" changes language by the clock. Compare two states only while `lang` is the same.
