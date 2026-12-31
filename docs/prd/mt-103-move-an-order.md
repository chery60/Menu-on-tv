# Move an order to another table

Status: approved
Tracker: MT-103 (the rest of it; a table's rounds and its one bill are in [MT-111](mt-111-counter-and-bills.md))
Surface: owner app, guest's phone, kitchen display

## What it is
Guests change tables, or an order was sent to the wrong one. Staff move it, and the food, the bill and the guest's page all follow.

## Who uses it
Owners and staff, signed in. Not a guest, and not a kitchen display.

## What it does
- **Where:** open an order on Orders, "Move to another table". Pick from the restaurant's tables. One that has something to pay says so: "Table 5, ₹300 to pay".
- **One order or all of them.** If the table has more than one unpaid order, staff choose: "Only order 14" or "All 3 orders at Table 4, ₹840". Served ones that aren't paid come along.
- **If the new table has something to pay,** it says "Table 5 already has ₹300 to pay. It will be one bill." before the move.
- **After:** "Order 14 is now at Table 5." No undo button; move it back the same way.
- **The bill:** the orders join the new table's group on Orders, with its total, and the bill carries the new table's name.
- **The kitchen display:** the ticket says Table 5, with "Was Table 4" under it until it's served. It keeps its place in the queue, and nothing rings.
- **A paper ticket** already printed still says Table 4. "Print the ticket again" on the display prints Table 5. Nothing prints by itself.
- **The guest's page** says "Table 5" within a few seconds, and "You're at Table 5 now. To order more, scan the code on that table." The card on Table 4 still orders for Table 4.

## Design
Design writes this part.

## Data it touches
The order's table, and the table it was first placed at, for "Was Table 4". Moving it back clears that. Its number, prices, time and where it was ordered stay, so reports (MT-117) and stock (MT-116) don't change.

## Rules and edge cases
- **Only unpaid orders at a table.** Not takeaway, cancelled, closed or test orders. A paid one says "Order 14 is paid, so it stays at Table 4. Tell the kitchen where to take it." When all of a table's orders move, its paid ones stay.
- **Someone was quicker.** If an order was paid, cancelled or moved meanwhile, nothing moves, and staff see it as it is now. All the chosen orders move, or none.
- **A payment sheet open for either table** can't take the wrong amount: nothing is taken and the new total shows.
- **Without internet,** the button isn't there. An order whose payment waits on this device can't be moved. A payment taken without internet for orders that were moved meanwhile is still recorded, on one bill: the money was taken.
- **Paused tables** can be picked: staff decide. A removed table can't be, but an order left on one can be moved off it.

## Not in this version
Moving a paid order, a takeaway order to a table, or one dish of an order. Joining or splitting tables. "Finish table" from the old card: paying already clears a table, and food that is ready counts as served after 45 minutes.

## Slices
1. **Platform:** the move, its action and what the pages read. `src/features/orders/move-table.ts`, `setup-contract.ts`, `contract.ts`, `settle.ts` and `src/app/studio/orders/actions.ts`. After MT-117's slice 1, which also changes `settle.ts`.
2. **Design:** the picker in `components/studio/`, opened from `live-orders.tsx`; the ticket in `components/kitchen/ticket.tsx`; the guest's `status-page.tsx`.

## How we'll know it works
1. Move order 14 from Table 4 to Table 5: within 10 seconds the guest's page, the kitchen display and Orders all say Table 5, and the display says "Was Table 4".
2. Three rounds at Table 4, one served: "All 3 orders" moves them together. Their one bill says Table 5 and adds up to them.
3. "Only order 14" leaves the other two at Table 4 with their own total.
4. Table 5 already owes ₹300: staff are told first, and then there is one group with both.
5. A paid order can't be moved, even by calling the action. Neither can a takeaway, cancelled, closed or test order.
6. With Table 4's payment sheet open on one phone for all its orders, move one of them on another: the payment takes nothing and the new total shows. The same for Table 5's sheet.
7. Two people move the same order to different tables at once: it ends at one table, and everyone sees the same one.
8. A move doesn't change the order's number, total, dishes, place in the kitchen's queue or where Sales says it was ordered.
9. A new order from Table 4's card, after the move, is at Table 4.
10. Print the ticket again: it says Table 5.
11. Without internet there is no way to move an order. A payment taken in a cut for two orders, one moved meanwhile, makes one bill when the internet is back.
12. Move it back to Table 4: "Was Table 4" is gone.
13. A kitchen display's link, a guest, and another restaurant's staff can't move it.
14. On a phone at 375px, moving a table's orders takes five taps or fewer from Orders.
