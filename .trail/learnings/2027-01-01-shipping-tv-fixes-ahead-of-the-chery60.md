---
title: "Shipping TV fixes ahead of the next version, and proving them on the live site"
author: Chery60
date: 2027-01-01
branch: next/all
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
---

## Decided
- Live TV fixes went out on their own (`hotfix/live-4`, #65), ahead of billing, stock and roles, which wait for sign-in codes by email or SMS (MT-14).
- When `next/all` is joined with `main`, keep its own menu columns and `word-fit`, and leave `menu-fit.tsx` out. The gate and QA must run again on the joined commit.

## Tried and ruled out
- Checking an unknown TV link with a short made-up token: it gets a plain 404 and proves nothing. Use a random 43-character token and look for `X-MenuOnTV-Screen: unknown`.
- Checking layouts with names that don't exist (`l-bar`, `full-board`): the sample TV falls back to Split without saying so. The ids are board, split, spotlight, lbar, ticker and portrait.
- Making a test café with a PIN inside vitest: the setup file uses a cheap PIN hash, so the real app refuses it. Call `vi.unmock('node:crypto')` first.
- Tests that read the real clock: the gate failed once because it ran during a 4 to 6 pm happy hour.

## Watch out
- A busy Mac makes browser tests time out. Run heavy jobs one at a time.
- A proof must fail without the fix. Run it against the version before.
- Check every language setting, theme and layout, and the whole round, not one page.
- Ask what happens when our own server fails, not only when the internet does. Our own page refresh can load an error page.
- Netlify's free plan adds its badge to every page, TV pages included, in the bottom right corner.
