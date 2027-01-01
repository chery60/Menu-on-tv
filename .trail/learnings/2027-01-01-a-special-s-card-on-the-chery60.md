---
title: "A special's card on the TV, and Orders while ordering is off"
author: Chery60
date: 2027-01-01
branch: feature/pay-pickup
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
---

## Decided
- On Split and L-bar a special's picture takes the room its words leave (`.scr-promo-side:has(.scr-plate)`), up to `--plate`. Words, price and "Ends in" are never squeezed.
- With ordering off, Orders keeps today's orders, finished ones too: Undo and the bill disappear with the last order otherwise. The server takes the payment either way.

## Tried and ruled out
- A fixed smaller picture for each length of name: some pair of lengths still pushed "Ends in" off the card.
- Showing orders only until the last is finished: the sheet with "Open or print the bill" closed by itself.

## Watch out
- `.scr-plate-lg` on a side card is its own container: inside it `cqmin` means the picture, and `--scr-hair` is worked out where it is used. Set sizes there in `em` (1em is 10cqmin of the screen).
- Measure a card with the countdown showing, both names on, with and without the ready strip. Checking only the price misses what falls off under it.
