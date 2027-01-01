---
title: "Roles slice 3, the way out of a shared counter, and joining the morning build (MT-118)"
author: Chery60
date: 2027-01-01
branch: feature/roles
cost: { minutes: 262, tokens: 1738451 }
touches:
  - docs/architecture.md
  - src/app/sign-in/actions.ts
  - src/app/sign-in/page.tsx
  - src/app/studio/counter/access.test.ts
  - src/features/accounts/session.ts
  - src/features/counter/contract.ts
  - src/app/api/studio/offline/counter.test.ts
  - src/app/permissions.test.ts
  - src/features/counter/book.test.ts
  - src/features/orders/keep-setup-fields.test.ts
---

## Decided
- "Stop using this as the counter" is the normal sign-in with a flag (`STOP_HERE_PATH`). Signing in is what stops the counter (`signInHere` in `session.ts`), so there is no second action to guard, and it works while someone is in. Only an owner of that restaurant can; anyone else's new session is ended at once.
- A special's first showing (MT-25) counts as one play (MT-31): `onBoundary` gets the slide that is really up, and the effect also runs when the side zone's own clock ends a slide, so new content doesn't wait.
- To show that a test guards something, put the fault back and watch it fail. Sixteen were put back one at a time; a test by kind of sale lives in `permissions.test.ts`, because in the real table every job that may sell may send both kinds.
## Tried and ruled out
- A made-up shared counter (`{ key: 'zz' }`) as an unknown field in an Orders setup test: this version knows `counters`, so the whole file is refused. Use a real one with something extra in it.
- Looking for a staff name on the bill's page to test who sees it: the page shows none until Design's part is in. Ask what `billFor` gives.
- Twenty wrong PINs on one counter to test one person's locks: the twentieth locks the counter first. Use another counter for each round.
## Watch out
- Two engineers running tests on one Mac time each other out. Share a lock folder and `VITEST_MAX_WORKERS=4`.
- With nobody in at a counter, a bill's page still has its id in the HTML: it is the address that was asked for, in the redirect's `next`.
