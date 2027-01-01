---
title: "The counter lock holds in the whole browser, not one tab"
author: Chery60
date: 2027-01-01
branch: design/roles
cost: { minutes: 1, tokens: 0 }
touches:
  - docs/prd/mt-118-staff-roles-and-shifts.md
  - src/features/accounts/components/counter-lock.tsx
  - src/features/accounts/components/locked.ts
  - src/features/accounts/components/who-sells.tsx
  - src/features/orders/offline/forget.ts
  - src/features/orders/offline/snapshot.ts
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - src/features/accounts/components/lock-in-every-tab.test.ts
---

## Decided
The note of a lock (`menuontv.counter.locked`, `LOCKED_KEY` in `orders/offline/forget.ts`) is in localStorage, read by `accounts/components/locked.ts`. In a cut or while our server fails, the server can't hear of a lock, so a new tab or the app opened again was open as the last person with sessionStorage.

A tab that hears another tab lock changes only its own memory, and doesn't tell the server (`mustTell`). It never unlocks by what another tab does.

## Tried and ruled out
Locking by the cookie `mt_counter_locked`: it stays on purpose after a name is picked in a cut, so that person would be locked out by a reload.

Every locked tab saying goodbye to the server: a tab in the background finds out late that the internet is back, and puts out whoever typed a PIN in the front one.

## Watch out
Two `LockDialog`s in one document take turns on top for ever, because each watches for dialogs that open. A test with two tabs in one page has to stub `MutationObserver`.

The note has to go where the browser stops being a counter: `keepOnlyMenu`, `forgetSnapshot`, and a fresh snapshot without `counter`.
