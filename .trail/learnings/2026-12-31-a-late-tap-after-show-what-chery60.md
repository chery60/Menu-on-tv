---
title: "A late tap after Show what changed, and walking a cut in the browser (MT-115)"
author: Chery60
date: 2026-12-31
branch: feature/offline-counter
cost: { minutes: 1, tokens: 0 }
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - DESIGN.md
  - src/features/orders/components/billing/take-payment-flow.test.ts
  - src/features/orders/components/counter/counter-order.test.ts
  - src/features/orders/components/studio/show-changes.tsx
---

## Decided
For half a second after the news, `ShowChanges` drops a tap only where "Show what changed" stood. With an order fewer on the page, "Record" lands exactly there, on a computer and on a phone.

## Tried and ruled out
Ignoring every tap on Record and Save for that half second: QA's "changed" check then failed, because its own quick tap on Save, somewhere else, was dropped too.

## Watch out
- `focusOn` gives an element tabindex -1, which takes a button out of the Tab order. Focus a button directly.
- `element.click()` has no position, so it passes the guard as a key press does. A test of a late tap must send clientX and clientY.
- Chrome sends a POST again by itself when its reply is dropped once. To lose an answer for good, use `/lose?n=9`.
- `QA_WORK` needs a folder of its own. Sharing one with another test café overwrites both sets of data.
