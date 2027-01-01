# Counter orders, bills and payments

Status: built, waiting for the founder's review (D7)
Tracker: MT-111, MT-103, MT-113, and MT-112 without tax
Surface: owner app, guest's phone, kiosk, kitchen display

## What it is
Staff take an order from a guest who walks up, send it to the same kitchen, and take the money for one order or a whole table. Each payment makes a numbered bill, and the day adds up by cash, UPI and card.

## Who uses it
Owners and staff, on a phone, tablet or computer at the counter.

## Taking an order (`/studio/orders/new`)
- Dishes by category with a search box, one tap to add. A dish with sizes asks which. The order sits beside the dishes on a wide screen and one tap away on a phone: quantity, a note for the kitchen, remove.
- Takeaway (with an optional name) or a table. "Send to kitchen" clears the page for the next guest and shows the number. "Send and take payment" goes on to the money.
- Staff are never refused by a guest limit: not when ordering is paused, a table is paused, the kitchen is full, or no kitchen display is on. The last two show a warning. Sold-out, hidden and off-hours dishes are still refused.
- With Pay first on, a counter order also waits for its payment.
- **Add to an order:** from any order that isn't finished or paid. New dishes join the kitchen's queue from now, and a Ready order goes back to being made. Dishes nobody has started can be taken off. The guest's page follows. If someone else changed the order meanwhile, nothing is saved and staff see it as it is now.

## Combo and happy-hour prices
While such a promo is on the TV, the same price is charged on the phone, the kiosk and the counter. The saving is put into the dishes' own prices, so every total, refund and bill adds up from its lines. Happy hours count first. A combo then counts only if it's cheaper than its dishes at the prices they have by then, and the combo that saves the most goes first. So nobody pays more than the prices on the list. The price is fixed when the order is placed. If a combo dish runs out, the others keep their price. If staff take one off, only the combos it breaks end. Their other dishes cost what they would have cost alone when the order was placed: the happy-hour price if one was on, and otherwise the menu price.
- **The list shows the deal too, not only the basket.** While a happy hour is on, its dish shows the happy-hour price with the menu price struck through, and "until 6 pm", on the guest's phone, the kiosk and the counter. At the end it goes back by itself, without a reload. What's charged is still worked out on the server, and a basket filled before the end asks first, as now. A combo that can be ordered today is named on its dishes: "₹59 with a samosa".

  **Design.** One job: someone who walked in for the offer on the TV finds it in the list at a glance.
  - **A happy hour:** the new price stands where the price always is, at the same size. The menu price follows it, struck through and quieter, then "until 6 pm" in the same outlined tag the TV uses for its hours. Nothing is chilli: that stays with "See your order". A dish with sizes shows it beside the size it is for.
  - **Where:** the dish's row, today's special, the dish's sheet with its sizes and the amount on "Add to order", the kiosk's first slip, and the counter's tiles and sizes. The first slip has room for one price, so it shows the lowest a guest can pay now with its size before it: "Half ₹60" (the same rule as the TV's, MT-26). "From ₹60" counts the happy-hour price, and goes when the size on offer under it is that price already.
  - **A combo:** one quiet line under the price, on each of its dishes: "₹59 with Samosa", or "Half: ₹99 with Coke" when it is for one size. The other dish is written as the menu has it, without "a": "a Idli" and "a French fries" read wrong. Only where the basket would charge it: when a happy hour saves more, the combo isn't named.
  - **Sold out:** the promo is off the TV, so the menu price is back beside "Sold out".
  - **The end:** the list follows the server, as for sold out: within half a minute on the phone and the kiosk. If that raises the total of a basket, the sheet says "Prices changed while you were choosing" and the button names the new total. It still does after another dish is added, or after a reload.
  - **At the counter** staff are told too, above the total and before they send the order or take the money: "The price changed. 1 × Masala chai went from ₹20 to ₹35." Several dishes at once: "Prices changed. The total went from ₹80 to ₹140." It goes up or down, stays until the order is sent, and asks for no extra tap. Without internet the price when the order is made counts, as before.
  - **Long and Hindi names** wrap. The price, the old price and the tag go to a second line before anything is cut, at 360px and on the counter's half-width tiles. A screen reader hears "₹20 instead of ₹35 until 6 pm".

## Taking payment
- For one order, or for a table's unpaid orders together, served ones included. A served order can be paid for until 4 am, and for at least 6 hours. A table shows its rounds in one group with one total.
- Cash, UPI or card, or a mix. For cash, typing what the guest gave shows the change. The parts must add up to the total.
- **Discount:** a percentage or an amount, with a reason. Owners, and staff if the owner allows it. It shows on the bill.
- **If anything changed** since staff saw the total, nothing is taken and they see the new amount.
- Paying makes the bill: its number, the dishes and prices as they were, the discount and the payments. Its orders are marked paid in the same step, or none of it happens.
- "Mark paid" on a kitchen display also asks how, and makes a bill.
- **"Amount to pay"** can be shown and printed before payment. It has no number and says it isn't a bill.
- Test orders are never billed.

## Refunds
When a dish runs out or an order is cancelled after it was paid, the refund due shows until staff record how they gave it back. With a discount, the refund is what the guest really paid for that dish. A refund is a record of its own beside the bill and lowers the day's takings. Only signed-in staff can record one, never a kitchen display's link.

## Bills (`/studio/bills`)
Today's takings: cash, UPI, card, refunds and what's left. Then the day's bills, newest first, and other days. Opening one shows it and prints it on a receipt roll or A4 from the browser. The owner can add an address, a phone number and a last line.

## Data it touches
- `bills` and `bill_payments`, two tables nothing can update or delete from. A payment and a refund both carry a key, so sending one twice records it once.
- Orders gain what was paid for them and their bill. Orders placed before this read as they are; ones already marked paid stay paid, without a bill.
- The restaurant's bill details and the staff discount switch are in the ordering settings.

## Not in this version
GST details and tax invoices (MT-112, waiting for the accountant); our own printer support (MT-114); billing without internet (MT-115); UPI links and payments that confirm themselves (MT-93, MT-97); paying part now and part later; splitting a table's bill between guests; moving an order to another table (MT-103); counting the drawer (MT-118).

## How we'll know it works
1. A three-dish order with a note takes under 20 seconds on a tablet, and shows on the kitchen display with its own number.
2. Paused, full, or with no display on, the counter can still send, with a warning.
3. Adding a dish to a Ready order brings it back to the kitchen, not marked late, and it is Ready again when that dish is done.
4. A combo on the TV costs the same on the phone, the kiosk and the counter, and its lines add up to its total.
5. ₹500 can be paid ₹200 cash and ₹300 UPI. ₹200 and ₹200 is refused.
6. Three rounds at a table make one bill that adds up to them, including one served an hour ago.
7. Two devices taking the same table's money at the same moment make one bill. 20 bills at once get 20 numbers.
8. A dish that runs out, or a new round, between seeing the total and paying: nothing is taken, and the new total shows.
9. A payment sent again after a lost reply is recorded once.
10. Takings by cash, UPI and card, less refunds, equal the day's bills less refunds.
11. The database refuses to change or delete a bill or a payment.
12. A bill holds no guest name and no note, and opens after its orders are gone. Another restaurant can't open it.
13. Staff can't give a discount unless allowed, even by calling the action.
