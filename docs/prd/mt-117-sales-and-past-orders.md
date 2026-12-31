# Sales and past orders

Status: approved
Tracker: MT-117, MT-94
Surface: owner app

## What it is
How did we do, was it better than last time, what sells, when are we busy, and how were we paid. Plus the last 30 days of orders, to look one up.

## Who uses it
Owners only. Staff don't see the links; opening the address says "Only an owner can see sales." The download refuses them too.

## Where it is
No new tab. **Sales** (`/studio/sales`) opens from a card on Orders, from Bills and, for an owner, from "Taken today" on Today. **Past orders** (`/studio/orders/past`) opens from Orders.

## Sales
**Day, week or month.** Opens on today. Arrows go back and forward, never past today. A day runs from 4 am to 4 am, a week from Monday, a month by the calendar.

**1. How did we do.** The headline is the money kept, then the sum behind it:
- Dishes sold, less discounts = **billed**. Billed, less money given back = **kept**.
- Number of bills, and the average bill (billed ÷ bills).

**2. Compared with before:** money kept, in rupees and percent, in words: "₹1,200 more than last Friday by this time (18%)."
- A day is compared with the same day last week, a week with the week before, a month with the month before.
- **Unfinished** ones are compared up to the same point: the same time, weekday or date. If the month before is too short, with all of it.
- No percentage when either figure is zero or less. No comparison at all if the earlier period began before the restaurant's first bill: "Not enough days yet to compare."

**3. What sells.** Each dish with how many and how much, most money first, its sizes under it. The first 10, then "Show all". Then the same by category. Both are before discounts, and add up to dishes sold. Combo and happy-hour prices are what the guest was charged, so they are not discounts.

**4. When you're busy.** Billed amount and bills by hour, "by when guests paid". A week or month also lists its days; tapping one opens it. A day with nothing is there with ₹0.

**5. Where it was ordered.** Table QR, reception QR, kiosk and counter, after discounts, adding up to billed. If one bill has orders from two places, each gets its own share.

**6. How you were paid.** Cash, UPI and card after refunds, adding up to kept, the same as Bills.

At the foot: "These are your own numbers, from the payments you and your staff recorded. They are not a tax report."

**Download** gives the period on screen as a CSV: one row per bill and one per refund, with Day (the ordering day, so the rows add up to the page), Paid at (the real date and time the money was taken or given back, `2027-01-01 01:10`), bill number, "Bill" or "Refund", table, order numbers, dishes, dishes total, discount, billed, cash, UPI, card and slip. Amounts are plain numbers, and refunds are below zero, so the cash, UPI and card columns add up to the page.

**States.** Nothing sold: "No sales on Tuesday 29 December." with the arrows still there and no empty charts. Loading: grey blocks. An error: "We couldn't add up your sales. Try again." and never a part of a total.

## Past orders
Today and the 29 days before it, newest first: each day's completed orders and what they came to. Opening a day lists its orders with number, time, where, dishes, total, paid or not paid, and a link to the bill. Cancelled and closed ones are listed with their reason and not added up. Nothing can be changed here. Today links to Orders.

The day's total is called **"Completed orders"**, never sales, and says why it can differ: "Before discounts, and with orders nobody paid for. For money taken, see Sales." It follows the rule Orders uses for today, so a day reads the same tomorrow.

## Design
**Job:** an owner between orders reads one number, one sentence and one name, and knows how it went. **Direction:** the day's sums on a paper bill. The answer comes first in words and one big figure; bars only show the shape of numbers already written out.

**How owners get here,** decided once for sales, and for stock in [MT-116](mt-116-stock-and-recipes.md):
- **Orders:** the two loose cards at the foot ("Bills and takings", "Change the setup") become one card with a hairline row each: Bills, Sales, Past orders, Setup. Four rows take about the room the two cards took. Staff see only Bills. With ordering turned off after it was used, the owner still gets the first three, so old figures stay in reach.
- **Bills:** one owner-only line under the day's figures, "See sales for this day".
- **Today:** "Taken today" opens Sales for an owner and Bills for staff. Nothing is added to Today.
- **Stock:** one quiet link beside the title on Menu, once ordering is on, and the card on Today only when something is low.

**The address** is `?by=day|week|month&on=YYYY-MM-DD`, any day inside the period. The arrows, the day rows and the download all use it. Changing Day to Week keeps the date you were on. Past orders uses `?on=`.

### Sales
**Reuses** `card`, `heading`, `kicker`, `quiet`, `textLink`, `rupees` and the owner frame, with Orders lit in the tabs. No chilli button: nothing here has to be done.

**On a phone,** in this order:
1. **Period bar.** Day, Week, Month as three framed cells, the current one in ink. Under them an arrow, the period's name and an arrow: "Today" over "Friday 1 January". Every cell is 48px high. On today the forward arrow is still there, greyed and not a link, so nothing shifts.
2. **How did we do.** "Kept" in small mono, then the figure in Archivo, the biggest thing on the page. Under it the comparison as a sentence, then "42 bills, ₹439 on average." (to the rupee). Then the sum as a bill reads: Dishes sold, Discounts, Billed, Given back, Kept, always all five, with the rule above Billed and Kept. Under it, when it applies, "2 bills reached us later."
3. **What sells.** A sentence naming the top dish, then the rows. A row is the name and its money on one line, the bar, then how many. Sizes sit under it in smaller text with their own count and money. "Show all 34 dishes" is a full-width outlined button. By category follows with the same rows.
4. **When you're busy.** A sentence ("Busiest from 1 to 2 pm: ₹4,200 from 12 bills."), then a row for each hour from the first sale to the last, quiet hours between them included. **A week** has seven rows, each a link. **A month** is a calendar, Monday first: seven cells across fill the card edge to edge, so each is at least 44px on a 360px phone. A cell has the date, the amount ("18.4k", "1.2L"; in full on a computer) and a paper-2 fill as tall as the day was good. An owner reads weekends straight down it, and it is a third the length of 31 rows.
5. **Where it was ordered,** the same rows, with each place's share. **How you were paid:** three plain figures with no bars, one under the other, because one can be below zero and a month's figure doesn't fit a third of a phone. A single day links to its bills.
6. **The note and Download,** one outlined button.

**On a computer,** the period bar is one line. The figure and the sum sit side by side. Below, two columns: what sells on the left; busy, places and payments on the right.

**The one new piece, a bar row** (`bar-rows.tsx`): text, a figure, and a 6px square bar on one baseline. The list itself is the chart, so a screen reader and an eye get the same words and there is no tooltip and no second table. Bars are ink. Only the one the sentence above names is chilli, and the sentence says it too, so colour is never alone. A bar is never shorter than 2px when there was a sale, and ₹0 has none. No chart library, no legend, no axis.

**States**
- **Nothing sold:** "No sales on Tuesday 29 December." The bar stays, and there are no empty lists. Today, before the first bill: "No sales yet today." with "See yesterday" and "Take an order" as text links; a new week or month offers "See last week" or "See last month".
- **Only money given back:** not empty. The figure is −₹120 in ink, never red, then the sum and how it was given back. What sells, busy and places are left out.
- **A day's row shows billed and its page shows kept,** so a row with money given back says so: "₹0, ₹100 given back".
- **Loading:** the period bar at once, grey blocks under it. **Error:** the sentence and "Try again", in the frame with the tabs.
- **Long and Hindi names** wrap; the figure keeps its column. **Staff:** the one sentence and a link to Orders.

### Past orders
**Days:** one card, a row each: "Thursday 31 December", "38 completed, 2 not made", the total and an arrow. The list ends at the oldest day with an order, so a new restaurant doesn't get 29 empty rows. A closed day in between is a quiet row that says "No orders" and leads nowhere. "Today" leads to Orders. The words "Completed orders" and why it differs sit once, above the list.

**A day:** the total, then its orders, newest first. Number in Archivo, place, time and "paid", a line for each dish, and the total. A paid order's whole row opens its bill, as a row on Bills does; an unpaid one says "Not paid". Cancelled and closed ones come after, under "Not made", with the reason in place of a total. Arrows go to the day before and after, as on Sales. No guest's name or note.

## Data it touches
- **Reads** `bills` and `bill_payments` (ADR-015), and `orders` for past orders. Changes nothing.
- **New bills carry more:** each line's dish and category, with the category's name then, and for each order where it came from, when it was placed and its share of the bill. When it was placed isn’t shown yet: it is kept because it is gone once the order is deleted. Both the live counter and a sale sent after a cut do this. Older bills stay as they are.

## Rules and edge cases
- **Older bills:** their dishes count by name. Their category and place go in one row, "Not recorded", with "Bills made before this update don't say." If exactly one dish has that name, they join it; if not, they get their own row.
- **Renamed or deleted dishes** keep one row, under the latest name on a bill. A dish moved to another category counts in the one it was in when sold.
- **Refunds** count on the day the money went back, whichever day the bill is from. A day can end below zero: "−₹120". A refund doesn't say which dish, so dishes stay as billed, and the page says so.
- **Late sales:** a payment taken without internet counts on the day it was taken, so a past day can go up. That day says "2 bills reached us later." Sales still on a device aren't counted.
- **Test orders** are in nothing. **Orders marked paid before there were bills** are in Past orders and not in Sales.
- **About the guest:** nothing. No name or note in either page or the file. The discount's reason stays on the bill, because staff may have typed a name.
- **The file is safe to open:** any text that starts with `=`, `+`, `-`, `@`, a tab or a new line opens as text and never runs. Hindi names read correctly in Excel.

## Not in this version
The accountant's monthly file and anything about GST (MT-112: waiting for the founder's accountant). Reports by staff member or shift (MT-118). Profit (MT-116 shows what a dish costs). Whether a promo sold more (MT-39). Picking any two dates. Dishes that sold nothing. Emailed reports.

## Slices
1. **Platform:** new bills carry dish, category and place. `bill.ts`, `settle.ts`, `billing.ts` and what the counter without internet needs. First, because a bill can't be filled in later.
2. **Platform:** the sums, the comparison and the reads. `src/features/orders/sales-report.ts`, `sales-report-contract.ts` (types, landed first so Design can start) and the repository's reads.
3. **Platform:** the CSV, `src/app/studio/sales/file/route.ts`, and past orders, `past-orders.ts`.
4. **Design:** both pages, `src/app/studio/sales/page.tsx`, `src/app/studio/orders/past/page.tsx` and `src/features/orders/components/sales/`, and the links in `orders/page.tsx`, `bills/page.tsx` and `right-now-card.tsx`.

## How we'll know it works
1. For a day, a week and a month: dishes sold − discounts = billed, billed − given back = kept, and cash + UPI + card = kept. The week's kept equals its seven days on Bills, to the rupee.
2. Dishes and categories each add up to dishes sold. Hours, days and places each add up to billed.
3. A ₹500 bill with 10% off shows ₹500 of dishes, ₹50 of discounts and ₹450 billed.
4. Pay ₹300 on Monday and give back ₹100 on Tuesday: Monday stays ₹300, Tuesday shows −₹100, and the week ₹200.
5. On a Wednesday at 3 pm, this week is compared with last week up to Wednesday 3 pm. A ₹900 bill from last Wednesday at 6 pm isn't in it.
6. On 31 March, the month is compared with all of February. In a restaurant's first week there is no comparison and no percentage.
7. A table's bill with a QR order for ₹200 and a counter order for ₹100 shows ₹200 under Table QR and ₹100 under Counter.
8. A bill from before slice 1 counts in every total and shows under "Not recorded" for category and place. The bill itself hasn't changed.
9. Rename a dish between two sales: one row, both sales, the new name.
10. A bill paid at 1 am on Friday is in Thursday. One taken without internet yesterday and sent today is in yesterday, which says so.
11. A day with no sales says so. In its week it shows ₹0.
12. A month whose orders have been deleted still shows every figure.
13. A paid test order can't exist, and an unpaid one is in no total on either page or in the file.
14. The file's cash, UPI and card columns add up to the page's. A dish called `=1+1` and a table called `@Home` open as text, "मसाला चाय" reads correctly, and there is no guest name, note or discount reason in it.
15. Staff can't open Sales, Past orders or the file, even by address. Another restaurant's owner sees only their own.
16. Past orders shows 30 days. Yesterday's total equals what Orders showed at closing. A cancelled order is listed and not added.
17. Neither page nor the file is called a tax report, GST report or invoice.
18. On a phone at 375px, an owner goes from Today to "what sold most last week" in four taps or fewer, with nothing cut off or scrolling sideways.
