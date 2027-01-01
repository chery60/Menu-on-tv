---
title: "One permission table, and the test that finds every action, page and route"
author: Chery60
date: 2026-12-31
branch: feature/roles
cost: { minutes: 91, tokens: 728198 }
touches:
  - docs/prd/mt-25-quick-actions.md
  - src/features/stock/components/did-you-mean.tsx
  - DESIGN.md
  - src/features/stock/components/pick-dishes.tsx
  - src/features/stock/components/recipe-draft.test.ts
  - src/features/stock/components/recipe-draft.ts
  - src/features/stock/components/recipe-form.tsx
  - "src/app/api/kitchen/[token]/moves/route.ts"
  - "src/app/studio/bills/[billId]/page.tsx"
  - "src/app/studio/stock/[ingredientId]/page.tsx"
---

## Decided
- `src/features/accounts/permissions.ts` is the only place that says who may do what (MT-118, ADR-017). A gate names a permission, never a role. `MOVE_NEEDS` and `EDIT_NEEDS` are typed by move and edit type, so a new type doesn't compile until it has a line.
- A new action, page or route fails `src/app/permissions.test.ts` until it is listed there, under its permission or under why it asks none.
- Cancelling a paid order is asked under the store's lock: whether it is paid can change after the gate.

## Tried and ruled out
- A test that only compares names with a list: it passes for something listed and unguarded. So each one is also run, with its line refused (nothing may be saved) and as the only line allowed.

## Watch out
- `git commit -- <path>` reads `[token]` as a pattern and leaves the file out without a word. Use `git --literal-pathspecs commit`.
- The test runs what it lists. An action that reads its input before it asks needs valid input in `SENT`, `EDITS` or `MOVES`.
- `verify-old-build.test.ts` compares the guest's page with a saved old build: a new field there needs a line in the test, never a new file.
