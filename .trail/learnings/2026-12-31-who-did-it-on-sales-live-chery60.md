---
title: "Who did it on sales, live and without internet (MT-118)"
author: Chery60
date: 2026-12-31
branch: feature/roles
cost: { minutes: 492, tokens: 3873632 }
touches:
  - src/features/orders/done-by.ts
  - src/features/orders/who.ts
  - src/features/orders/offline-sales.ts
  - src/features/orders/offline/sales.ts
  - src/features/orders/offline/sending.ts
  - src/features/orders/orders-file.ts
  - src/features/orders/orders-postgres.ts
---

## Decided
- Who did it is a copy of the person's id and name on the record (`DoneBy`). It is loaded beside a bill or an order row, never inside, and only when asked with `bills.who`, so a slip, a guest's page or a TV can't carry it by accident.
- A sale made without internet carries user ids beside the sale, not in it: the device compares sales field by field to know a repeat, and a repeat must stay the same sale. The server takes the name from its own list of people and never from the device.
- A person the server doesn't know costs the sale nothing: it is saved as not recorded.
- Storage keeps fields it doesn't know (`storedOrderSchema`), and everything that leaves is cut by the strict schemas.
- A 403 for someone's job has the code `not-allowed`. Without it the device took it for another restaurant's sale and hid it.

## Tried and ruled out
- Refusing or marking "Needs a look" a sale whose person has left: money that was taken must be recorded.
- Putting a sale without a person under whoever sends it: a cashier's sales would turn into the owner's.
- `UPDATE bill_payments` to make an old row in a test: a trigger refuses it. Insert one without the column (`putBill`).

## Watch out
- `put` in `offline/sales.ts` lists its fields. A new one that isn't added there is lost at the next save.
- `keepOnlyMenu` and `keepWithoutRights` must both clear `personId`, or the next sale goes under the last person.
- Once `POST /api/studio/offline` asks by kind of sale, `not-allowed` must stop only that kind: today it stops the whole queue.
- `src/app/permissions.test.ts` knows a page that turns someone away in place by its sentence. A new page like that needs its words added there.
