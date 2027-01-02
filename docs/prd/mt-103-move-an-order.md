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
- **A table whose orders are all served** has no order card left to open, so its row under "Tables to pay" says "All served" with "Move to another table" beside it. Guests often change tables after eating and order again, and the bill follows them.
- **One order or all of them.** If the table has more than one unpaid order, staff choose: "Only order 14" or "All 3 orders at Table 4, ₹840". Served ones that aren't paid come along.
- **If the new table has something to pay,** it says "Table 5 already has ₹300 to pay. It will be one bill." before the move.
- **After:** "Order 14 is now at Table 5." No undo button; move it back the same way.
- **The bill:** the orders join the new table's group on Orders, with its total, and the bill carries the new table's name.
- **The kitchen display:** the ticket says Table 5, with "Was Table 4" under it until it's served. It keeps its place in the queue, and nothing rings.
- **A paper ticket** already printed still says Table 4. "Print the ticket again" on the display prints Table 5. Nothing prints by itself.
- **The guest's page** says "Table 5" within a few seconds, and "You're at Table 5 now. To order more, scan the code on that table." The card on Table 4 still orders for Table 4.

## Design
**Job:** say where they sit now, in five taps, without stopping service. **Direction:** no new page. The order's own sheet asks one more thing, and the button says exactly what will happen.

**In the order's sheet on Orders** (`order-sheet` in `live-orders.tsx`), "Move to another table" is an outlined button between "Add or take off dishes" and "Cancel this order". It turns the sheet into the picker, the way Cancel does:
1. **Which orders,** only when the table has more than one unpaid: two framed rows, "All 3 orders at Table 4, ₹840", picked already because guests moving is the usual reason, and "Only order 14, ₹280".
2. **Which table:** a grid, three across at 360px, cells at least 56px high, in the setup's order. The table's name, and under it "₹300 to pay" when it has something. The table they are at isn't in it. The picked one is ink. A long name wraps inside its cell. Many tables scroll inside the sheet.
3. **At the foot, always in view:** the one chilli button. It reads "Pick a table" and does nothing until one is picked, then "Move 3 orders to Table 5". When that table owes money, the line above it says "Table 5 already has ₹300 to pay. It will be one bill." There is no second "are you sure": the button said it, and moving back is the same five taps. "Keep it at Table 4" is a text link.

Taps from Orders: the order, Move, the table, the button. Four, or five for only one of several.

- **From a served table's row** the same picker opens with the table's name on top, and "What moves?" lists every order too, three across, since staff came from the table and not from one of them. Three taps: the link, the table, the button. A table with food still to come has no link on its row: its orders have cards, which move it already, and the row stays one tap to the payment.
- **After:** the sheet closes, and "3 orders are now at Table 5." sits above the lists, where a saved order says so today. A screen reader hears it, and the keyboard goes there.
- **Someone was quicker:** the reason stays in the sheet, which shows the order where it is now, and staff pick again. No "Show what changed" button: that is for a total someone is about to take, and nothing is typed here.
- **A paid order** has no button. A plain line says "Paid, so it stays at Table 4. If they moved, tell the kitchen where to take it." An order waiting to be sent from this device has none either.

**Kitchen display:** "Table 5" takes Table 4's place at the same size, with "Was Table 4" on its own line under it, in ink and semibold, readable from where the cook stands. No colour and no flash: it is a fact for whoever carries the plate.

**Guest's page:** the place line changes to "Table 5" and the sentence under it says the rest, in a hairline box that stays. It is a polite announcement, with no sound: the sound means food is ready. "Order something else" goes away there: it would order for the table they left.

**On a computer** the sheet is the same, with five tables across.

## Data it touches
The order's table, and the table it was first placed at, for "Was Table 4". Moving it back clears that. Its number, prices, time and where it was ordered stay, so reports (MT-117) and stock (MT-116) don't change.

## Rules and edge cases
- **"Cancel waiting orders" at a table leaves out orders that were moved away from it.** It stops fake orders from that table's code, and staff know about an order they moved.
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
14. A table whose orders are all served and unpaid moves from its row under "Tables to pay", and what the guests order next at the new table is on the same bill. A paid one has no link.
15. On a phone at 375px, moving a table's orders takes five taps or fewer from Orders.
