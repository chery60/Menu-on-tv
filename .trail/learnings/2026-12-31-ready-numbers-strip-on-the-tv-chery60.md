---
title: "Ready numbers strip on the TV: rows, turns and promo cards"
author: Chery60
date: 2026-12-31
branch: feature/pay-pickup
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
---

## Decided
- The strip (MT-40) has one height whether or not a number is up, so the menu never moves. Its rows come out of `menuFrame` through `READY_STRIP_ROWS`; `mainSlides` and the stage must both be told.
- A new number is in every group only when that round ends inside its 10-second highlight; otherwise all take equal turns. That is what keeps "15 at once, all seen in 20 seconds" true.
- `keepTimes` keeps a number's first time when a reconnect lands a little off, so the highlight never restarts.
## Tried and ruled out
- Ink digits on paper with a rule above: it read as one more line of the menu. The strip is inverted instead.
- Taking the strip's height from Portrait's promo card: the price fell off the card. The menu gives all of it.
- `.scr-ready span { display: block }`: it reaches into the ticker, which plays inside the strip.
## Watch out
- A TV shows the wait only with five or more orders in the kitchen. Seed that, or the line looks broken.
- Promo cards are fullest with two names, a struck-out price and a countdown together. Check that one on L-bar and Portrait.
- With calories on, measure the menu against the top of `.scr-facts-footer`, not the bottom of the zone.
