# Billing without internet

Status: approved (D9)
Tracker: MT-115
Surface: owner app, printed slips, kitchen display

## What it is
When the internet drops, the counter keeps taking orders and money on the device in your hand. When it is back, each sale is sent by itself, once. How it is built: [ADR-014](../architecture.md).

## Who uses it
Owners and staff at the counter, on a device that has opened an owner page with internet before. One that hasn't got the menu says so.

## What it does
**The moment the internet goes.**

| Where staff are | What they see |
| --- | --- |
| Taking an order | "No internet" and **Carry on without internet**. The dishes, notes and table come along, even after a reload. Once an order may have been sent, it can't be changed until it is answered or kept. |
| An order was sent and got no answer | It is kept as it was sent. "The kitchen may already have it. Check before you tell them." |
| Taking a payment | **Carry on without internet**, with the same orders ready to pay. |
| A payment is being recorded | "Recording. Keep this page open." Nothing in the sheet leads away, and closing or reloading the page asks first. |
| A payment was sent and got no answer | It is kept as it was sent. In a cut: "Don't take it again. It will be recorded once." With internet the page stays: "Paid, slip KTP-2. We got no answer, so it's saved on this device and sent by itself. Don't take it again." |
| Adding dishes to an order already sent | They stay on the page to save later. For food now, take a new order for the same table. |
| Any other owner page | A "No internet" banner that opens the page for a cut. A page that is opened or reloaded and gets no answer in 10 seconds goes there by itself. After a tap on a tab, the banner is the way there. |

**The page for a cut** says this at the top, with the time its menu and orders are from:
- **Works:** new orders, takeaway or for a table, at the right price for the hour; payment for them and for unpaid orders from before the cut; one bill for a whole table; cash, UPI, card or a mix; discounts for those allowed; printing the amount to pay, the bill and the kitchen ticket.
- **Doesn't work:** orders from guests' phones and the kiosk, refunds, changing an order already saved or sent, sold out and price changes, and anything that came in after the time shown.

"Saved on this device" shows only once it is. The page warns not to clear the browser's data before everything is sent.

**Telling the kitchen.** Each saved order asks for one of two taps: **Print the kitchen ticket**, on this device's printer, or **I've told the kitchen**. A ticket sent to a receipt printer counts as told. After the browser's own print window, staff tap "I've told the kitchen". Until then the order stays marked. **Cancel the order** is there for a mistake, while it is unpaid and we haven't tried to send it: it is sent as cancelled, so there is a trace. A Pay first order from before the cut asks once it is paid, as the kitchen hasn't had it.

**The slip.** Every order and payment gets a reference: three letters for the device, picked at random, and a number, like KTP-2. Numbers never start again. The ticket shows the order's reference where its number goes. The bill shows the payment's, as "Paid, slip KTP-2", with its orders, dishes, discount, total and ways of paying, and ends: "Made without internet. The bill number comes later. Keep this slip to find it."

## What happens when the internet is back
- Sales are sent by themselves from any owner page, orders before payments. Staff see "Sending 3 sales", then "3 sales sent". The page never moves under someone taking an order: they finish, and it goes at once.
- **As it was sold.** Prices and dishes stay as sold, even if a dish has sold out since. If a dish's name or price differs from the menu when the sale reaches us, or its deal wasn't on when it was sold, Orders and Bills say so, and they say when a sale reached us if that was over 2 hours later or on another day. An order that closed by itself, before or after it was paid in the cut, still takes the payment. Orders and payments count on the day they were made, up to 7 days back (an older one counts on the day 7 days ago), so an earlier day's total can go up.
- **The number comes now.** Orders, Bills and the kitchen display show the reference beside the real number: "Order 47, KTP-1".
- **The kitchen.** An order it already has on its display stays as it is there, unless staff told the kitchen and nobody has started it: then it arrives as served, so it isn't cooked twice. Told orders arrive as served. The rest ring as new, unless they are over 2 hours old: those arrive as served, and staff are told which, to check the guest got the food. An unpaid order stays under what is to pay. A Pay first order paid in the cut follows the same rule, not the first one, and its 2 hours count from the payment.
- **Signed out meanwhile?** "Sign in to send 3 sales." Anyone from the restaurant can.
- **Signing out with unsent sales** warns first, wherever this browser can be signed out. The sales stay on the device.
- **Another restaurant's sales** on the same device are never sent or shown. It says only how many wait, and to sign in to that restaurant.

## Needs a look
What we can't record waits here, with what was taken, when and how. Every owner page on that device points to it. A fault on our side doesn't land here: it is tried again by itself.

| Case | What it says | What staff can do |
| --- | --- | --- |
| Already paid | "Order 12 is already paid, bill 31. This device also took ₹340 by UPI." | Open the bill. Give the money back if the guest paid twice. Take any rounds still unpaid in Orders. |
| Amount changed | "Order 12 is now ₹280. You took ₹340." | Take the payment in Orders at the new amount, and settle the difference with the guest. |
| Cancelled | "Order 12 was cancelled. You took ₹340." | Give the money back, or enter a new order if they ate. |
| Discount not allowed | Staff: "You can't give a discount." Owner: "Staff gave 10% off." If an owner gave it: "An owner gave 10% off." | Staff: an owner signs in here, or allows staff discounts, then **Try again**. Owner: **Allow this discount**, which sends it again. If an owner gave it: an owner signs in here, then **Try again**. |
| We have the order with other dishes | "Order 13 was already sent with other dishes. Change it in Orders.", and the dishes this device has | Open Orders and add what is missing to that order. Never tell the kitchen about this one, and never try it again: the first dishes would be made twice. |
| A payment whose order an owner sorted out | "Its order was sorted out here, so this payment can't be recorded by itself." | To count the money, tell the kitchen the food is already made, then enter the order in Orders and record the payment there. Give it back if the guest didn't get the food. There is no **Try again**: it can't work. |
| Anything else | "We couldn't record this", and why | **Try again** |

When a payment for a refused order waits here, the order's card says so: "Already taken for it: ₹120 by cash, slip KTP-3. It waits here too, so don't take it again." When we have the order with other dishes, its payment goes by itself.

Each one also has **It's sorted out**, which asks a second time and says the payment won't be in the takings. Nothing else removes it. Only an owner can tap it, because money was taken; staff see "Ask an owner". The founder can change that. On an order with a payment waiting behind it, the question says so first: "A payment of ₹120, slip KTP-3, waits for it and can't be recorded without it."

## Not in this version
A kitchen display that hears the counter without internet; seeing another device's unsent sales, so takings are short until it sends; changing the dishes of a saved order (cancel it and take a new one); splitting a table's bill. No GST rule: how bills made in a cut must be numbered is question 3 for the accountant ([roadmap](../roadmap-pos.md)).

## Design
**Direction:** the counter staff know, with the parts that need the internet taken away. Nobody learns a second till in a rush, so it reuses the dish picker, the order's panel, the payment sheet, "Tables to pay" and the slips.

At a glance the owner can tell:

| Question | Where |
| --- | --- |
| Is there internet? | The owner bar's own row turns into "No internet." and **Carry on without internet**. It is the same height, so nothing moves under a finger. On the page for a cut it is always at the top right. |
| What still works? | "What works without internet", under the lists. Open until the first sale, closed after. |
| How many wait? | One line under the title: "3 sales saved on this device, waiting for the internet. Don't clear this browser's data." |
| Which orders hasn't the kitchen heard of? | "Tell the kitchen": a card each, with the reference as large as an order's number. |
| What needs a look? | A card each: what happened, what was taken, and the one step that helps. In a cut it is below "Tell the kitchen", because food can't wait; with internet it is above. |

**After a save** the page's title makes way for what was saved, with one chilli button: the next thing to do. That is "I've told the kitchen", then "Take payment" for takeaway, or "New order" for a table, since a table goes on ordering. An order or payment that may have reached us says so in a marked box above the buttons.

**Paid here, not recorded yet.** On live Orders such an order says "Paid here, KTP-2", also while its discount waits for an owner, and nothing there takes its payment again. Its dishes can't change either, or the payment would come back with the wrong amount: the sheet says so, and to take a new order for more food. Only an order we have with other dishes can still be changed, because its card sends staff there. "Tables to pay" doesn't count a table that is all paid here. Its table goes on paying for the rest. When everything is paid here the table is plain text, not a button.

**"Sent" is only said when we know it.** If a sale is gone from the device for any other reason: "We can't find KTP-2 here now.", and where to look or to sign in.

**The keyboard and a screen reader go along.** A new view starts at its heading. When a card is dealt with, its list's heading is next, or the page's when the list went too, and it is said that it went. An order cancelled in "Saved here", or right after it was kept, keeps the place. A sale that goes by itself moves nobody.

**An order that may have been sent** reads as text: its table or name, dishes and notes, with the dish picker faded. One line above the total says why. The chilli button is **Send again**, or **Save the order** in a cut. If a dish in it isn't on the device's menu any more, a cut can't save it: the page says it has to wait for the internet. "Clear this order" always asks first. If we have it with other dishes, the basket is emptied and what was typed stays in view, also on that order's own page, until it is saved or staff say nothing is missing. A change to an order we have is locked the same way, until we answer.

**Nothing refreshes under what is typed.** A refresh that fails loads the whole page again, so the live pages don't look for news by themselves while a dish, a name or a table is typed or a sheet is open. Prices and sold out come from the menu this device keeps fresh. After a refused order, change or payment, **Show what changed** is the chilli button and the one for the old amount steps back, as it would be refused again. It brings the page up to date with what was typed still on it. Then the button goes, and it says what is true now, and still why it was refused: "Table 7 has another order, 13. This is the new total, ₹405. It was ₹375." If it can't load, it says so and the button stays. A new order says it by itself once this device has the newer menu. Dishes added to an order, or marked to take off, are kept in the tab for that order alone, for 30 minutes, or until we answer when they may have been sent. They go once they are saved, cleared or this browser is signed out.

**Layout.** At 375px: one column, and after a save the buttons are in view without scrolling, also on a phone 667px tall. On a computer: the kitchen and what needs a look on the left, money on the right.

**States.**
- *Not saved* (storage full or blocked): the order and the payment stay as typed, and the message under the button begins "This order isn't saved."
- *Full before a payment with internet starts* (accepted by HQ, 2026-12-31): there is no room even to note that payment. If its answer is then lost and someone closes the page, past "Recording. Keep this page open." and the browser's own question, this device forgets it. When we have the payment, it is in Bills. When we don't, the order is offered again and the guest could be asked twice. It takes a browser filled to the last byte, so there is no warning ahead of it. If a shop ever meets it, keep a little room aside for the note.
- *No menu on this device:* it says so, and to open Orders once with internet. Nothing pretends to work.
- *Sent:* "Paid. Slip KTP-2 is now bill 11."
- *Cancelled:* "Order KTP-1 is cancelled. Tell the kitchen to stop."
- *Can't be read:* shown under "Needs a look" with its slip's reference when we can find it.
- *Long names, notes and Hindi* wrap. A guest's note is in a box, on the card and on the paper.

**On Orders and Bills** what the owner should notice is one plain line under the sale: "A price or a name differs from your menu now. Arrived 31 Dec, 9:10 am." An order cancelled on the device also says whether the kitchen had been told. It is never on the guest's paper.

## Data it touches
- **On the device:** the menu, promos, tables, bill details and unpaid orders without guests' names, removed on signing out (a guest's note only for a Pay first order the kitchen hasn't had); and each unsent sale until it is sent or sorted out. A takeaway name goes with its sale.
- **On the server:** the reference on orders and bills. Bills and payments still can't be changed or deleted.

## Slices
1. **Platform, server:** the types first, so the others can start. Then both `/api/studio/offline` routes, order and bill schemas, `settle.ts`, both stores, and the reference in what Orders, Bills and the kitchen display read.
2. **Platform, device:** `public/counter-sw.js` and its headers, what the device keeps, sending, and the hooks the pages use, in `src/features/orders/offline/`.
3. **Design:** `src/app/studio/offline/`, `components/offline/`, `owner-frame.tsx`, the Bills page, the sign-out warnings, the words in `print/slip.ts`, and the small hooks in `counter-order.tsx`, `take-payment.tsx`, `live-orders.tsx` and the kitchen's `ticket.tsx`.
4. **QA:** checks from this PRD, in files of their own.

## How we'll know it works
"Off" means the device's internet is off.
1. **A 30-minute cut:** take a takeaway and two rounds for a table, print a ticket, take one payment for the table in cash and UPI, and print the bill. Back on: each order, bill and payment is there once with its reference, and the day adds up.
2. Go off with four dishes and a note in the order: they are all there to send, also after a reload. Go off with a payment open: the same orders are ready to pay.
3. The page says what works, what doesn't and how old its menu is. A device without the menu says so.
4. A happy hour that starts during the cut is charged from its start.
5. The same sale sent twice, and from two tabs at once, makes one order and one bill.
6. Lose the reply after the server saved an order, then a payment: each is kept, sent again, and there once.
7. Two devices sell while off: no two bills share a number, and each device's slips have its own letters.
8. Reload, and open a new tab, while off: the page opens with every unsent sale.
9. An order from before the cut, paid in it, makes one bill for that order. With Pay first on, the page asks about the kitchen: told, the order arrives as served; not told, it rings. Paid or sent after the time an unpaid order closes, it is still recorded.
10. A table paid on two devices makes one bill. The second payment is under "Needs a look" with the first bill's number.
11. If the kitchen ran out of a dish, or the order was cancelled, after it was paid in the cut, "Needs a look" shows what was taken and what the order is now.
12. Staff without permission see no discount. If it is taken away during the cut, the payment waits until an owner signs in and taps Allow this discount.
13. A sale at 3:55 am, sent at 4:10, counts in the day before. An evening payment sent the next morning is recorded on the evening's day.
14. An order the kitchen wasn't told about rings as new when sent within minutes. Sent over 2 hours later it doesn't ring, and staff are told which it was. An order told in the cut never rings.
15. With the printer off, the order stays marked as not told.
16. A dish sold out, hidden or repriced after the sale: it is recorded at the price the guest paid.
17. Signing out with unsent sales warns, from the menu bar and when opening a kiosk. Signed in to another restaurant, none are sent or shown. Back in the first, they go.
18. If the session ends during the cut, the page asks to sign in, then sends.
19. With the device's clock 3 hours wrong, prices are right for the hour, and the sale has the right time and day.
20. "It's sorted out" asks twice, and staff can't tap it. A reload or a new day never removes a sale.
21. An unpaid order cancelled on the device arrives as cancelled and never rings.
22. A dish sold in a cut at another price, or under another name, is marked for the owner in Orders and Bills, also once it is served and paid. A sale sent the next morning says when it arrived.
23. An owner does check 1 on a phone with nobody explaining it.
