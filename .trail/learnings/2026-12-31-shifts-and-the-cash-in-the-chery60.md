---
title: "Shifts and the cash in the drawer: how the server side fits together"
author: Chery60
date: 2026-12-31
branch: feature/shifts
cost: { minutes: 491, tokens: 3873632 }
touches:
  - src/features/shifts/run.ts
  - src/features/shifts/shifts.test.ts
  - src/features/shifts/studio.ts
  - ".env.example"
  - netlify/database/migrations/20270101150000_create_shifts.sql
  - src/app/permissions.test.ts
  - src/app/studio/bills/shifts/actions.ts
  - src/features/accounts/permissions.test.ts
  - src/features/accounts/permissions.ts
  - src/features/orders/orders-file.ts
---

## Decided
- A shift is a row in `shifts` plus rows in `shift_entries` (in, out, count, end). Both are only ever added to. `run.ts` decides, `shift.ts` is pure, `studio.ts` loads pages, `store.ts` picks file or Postgres.
- A shift's cash is everything after its start, up to and including its last count (`Span`), read from bills and refunds. The clock is read inside the lock. Cash between a count and the next start belongs to no shift: the next page says cash came in.
- What a count came to is frozen in its row, because orders go after 30 days and a sale made without internet can arrive later with its own time. Later cash is worked out again and told beside it (`latePaise`).
- Expected cash leaves the server only for a counted shift, for owners too.
- Selling never reads or locks anything of shifts. Shifts share stock's two turns (`src/lib/side-lanes.ts`), so orders keep their six connections of ten.
## Tried and ruled out
- Working out the expected cash when a page is opened: it would change after the count and could reach a page before it.
- Filtering payments by ordering day alone: a shift can pass 4 am. The day only narrows the read, with two days to spare on each side.
## Watch out
- The day filter is right only while a payment's `business_day` comes from its own `at`.
- `src/features/shifts/two-servers.test.ts` is skipped unless STOCK_TEST_PG names a Postgres server. PGlite has one connection and can't show a race.
- New shift pages must be listed in `src/app/permissions.test.ts`, where `shifts.see-all` is left out until a page or action asks for it.
