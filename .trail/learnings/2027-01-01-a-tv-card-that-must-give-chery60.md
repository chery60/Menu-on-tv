---
title: "A TV card that must give way needs measuring, and only when it changes (MT-28)"
author: Chery60
date: 2027-01-01
branch: fix/card-price
cost: { minutes: 790, tokens: 5506660 }
touches:
  - docs/screen-design.md
  - src/features/screen/components/parts.tsx
  - src/features/screen/components/promo-line.test.ts
  - src/features/screen/components/promo-line.tsx
  - src/features/screen/screen.css
  - src/features/plays/whole-tv.test.ts
  - src/features/screen/promo-end-any.test.ts
  - src/features/orders/verify-deal-prices.test.ts
  - docs/prd/mt-36-owner-funnel.md
  - src/features/funnel/components/funnel-view.tsx
---

## Decided
- On a special's card the price never gives way. The description loses rows first, then goes, then the picture shrinks (HQ, 1 January 2027). If that isn't enough the card takes `is-tight`, then `is-bare` (no picture); a QR code always stays. `promo-line.tsx` measures the card; CSS alone can't put the description before the picture.
- It measures on mount, when the card's text changes (MutationObserver) and when its size changes (ResizeObserver).

## Tried and ruled out
- Measuring on every render: the stage draws again all day, and the countdown appears without the card being drawn, so it was both wasteful and late.

## Watch out
- jsdom has no layout and `getComputedStyle` is slow there. Return early when the card's height is 0, or `never-stops.test.ts` times out.
- Combine what one promo can carry: a happy hour has hours, an old price and "Ends in" together, and a festival has two names with sizes. Measured one at a time they all fitted.
- Test cards that can occur: a typed headline has at most 30 letters and no Hindi, and a QR promo has no price.
