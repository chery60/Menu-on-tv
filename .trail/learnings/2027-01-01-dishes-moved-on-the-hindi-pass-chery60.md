---
title: Dishes moved on the Hindi pass when one had no Hindi name
author: Chery60
date: 2027-01-01
branch: feature/promo-size-look
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
---

## Decided
- On "English, then Hindi", a dish with no Hindi name keeps its English name and English line heights on the Hindi pass. In screen.css the rules for Hindi lines skip `.is-long`, because only English names go narrow.
- A size's name stands next to every lone price of a dish with sizes, also when the headline has the word (HQ, 1 January 2027).

## Tried and ruled out
- Checking a row's height only for menus where every dish has a Hindi name. It passed 42,336 kinds of row and still missed this one.

## Watch out
- A check of row heights needs four languages of row: English, both names, the Hindi pass, and the Hindi pass with no Hindi name.
- Devanagari lines take 1.4em and English ones 1.12em. A name that wraps in the wrong one is 11 px too tall on a 1080p TV.
