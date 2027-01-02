# Ordering, end to end

Status: approved (D5, the founder's free hand; HQ approved)
Tracker: MT-107 (with MT-89, MT-90, MT-91, MT-92, MT-100, MT-101, MT-102, and new MT-108 to MT-110)
Surface: guest's phone, kitchen display, kiosk, owner app

## What it is
A guest orders from a QR code or a kiosk, the right kitchen display shows the cook what to make next, and the guest is told when it's ready. This page amends the MT-89 to MT-92 PRDs and wins where they differ; what it doesn't mention (limits, money, privacy, logs, retention) stands as written there.

## The journey
1. **Scan.** A table's QR opens the menu with that table set. The reception QR asks "Take away" or "Eat here"; "Eat here" then asks which table. The guest can change either until they order.
2. **Order.** Menu, cart, one "Place order" button, then "Order 42" on a live status page.
3. **Kitchen.** The order is on the right kitchen display within 5 seconds, with a chime, in its place in the cooking order. The cook taps Start, then Done.
4. **Ready.** When the last dish is done, the guest's page rings, fills with "Ready" and, if they asked, a notification reaches their locked phone. Takeaway says to collect at the counter; a table says it's on its way.
5. **Finish.** Staff tap Collected or Served. A Ready order nobody closes completes itself after 45 minutes.

**Kiosk:** a tablet by the counter, for takeaway. Same menu, large targets. After ordering it shows the number and a QR to follow the order on a phone, then resets itself. It also resets after 60 seconds untouched, after asking "Still there?".

## Order model
- **Where from, how served, which table** are three separate facts: source (table, reception, kiosk), service (eat in, takeaway), and an optional table. Reception gets table ids and names, never their links.
- **Each line has its own state:** waiting, cooking, done, or not available. The order's state follows from its lines: Placed until the first Start, Being made until the last Done, then Ready. Two stations finishing at once is safe.
- **Undo.** The kitchen can bring a Ready order back, or undo a Done, because gloves mis-tap.
- **"We're out of this"** on one dish drops it from the order and its total, marks it sold out on every menu, and tells the guest. If nothing is left, the order is cancelled.
- **Waiting for payment:** only with Pay first on. Such an order isn't in the queue until marked paid, and closes after 15 minutes.
- **Undo never makes an order cancellable again.** Once anything was started, the guest can't cancel, even if the kitchen takes the start back.
- **A refund owed stays on the Orders page** until staff mark it refunded, or for 30 days, when every order is deleted. A paid order that nobody marked made or cancelled is completed after 6 hours and is owed nothing: a shop without a kitchen display never taps Start or Done (D10). If the guest really got nothing, staff cancel it, or bring it back and cancel it, and the refund shows.
- **An order counts in the ordering day it ends in,** for takings and lists. With Pay first, its place in the queue counts from when it was paid.
- **Request limits** replace MT-90's 60 orders a minute per link and MT-89's menu ceiling: orders by source as below, and 3,000 menu reads a minute per address, unchanged ones included.
- Caps count orders nobody has started: 10 a table, 40 reception, 40 a kiosk, 60 a restaurant.

## Stations and displays
- Every restaurant starts with one station, "Kitchen", that gets everything. An owner can add stations (Grill, Drinks) and pick which menu categories each cooks. A category with no station goes to the first.
- A kitchen display shows one station, several, or all. If a station has no display on right now, its dishes appear on every display that is, marked with the station's name, so nothing goes unseen.
- **Paid and refunded** carry the amount staff saw. If the order changed since, nothing is marked and staff see the new amount.
- **Late** means needing attention now: a waiting ticket is late once it should already have been finished, and a cooking one once it has cooked longer than its time. Starting a late ticket clears the mark until then.
- **One chime per new order.** The 30-second repeat in MT-91 went with the accept step: a waiting order is on the display, and a late one stands out.
- **Stopping a flood of fake orders.** Staff pause the table or reception it comes from and cancel everything from it that nobody has started, in one confirmed tap; paid orders stay. A source can also place only so many orders in 10 minutes, cancelled ones included: 20 for a table, 60 for reception and for each kiosk.
- If no kitchen display has been on for 2 minutes, ordering pauses itself and the guest is sent to the counter.

## What to cook next (MT-108)
A pure function of the orders and the time, so every display agrees.
1. Tickets already started stay where they are, first.
2. The rest go by **start-by time**: the order's target finish (its slowest dish) minus this station's own time. A chai in an order with a biryani starts later, so both reach the guest hot. A ticket held this way can be passed by later orders until its start time; that is the point. A one-station order's start-by is when it was placed, so the base is first come, first served.
3. **Quick tickets** (under 8 minutes) may pass slow ones, by at most 5 minutes. **Same-dish tickets** may move up behind the dish on now, by at most 4. Both limits are fixed, so no order can be passed over for long.
4. If **the rest of an order is ready**, its last ticket moves up by 5 minutes.
5. Every ticket that moved says why in a few words ("Same as the dosa on now", "Rest of the order is ready", "Start at 1:05 to finish together").
6. The display also totals each dish still to make ("Masala dosa 5"), and offers to start identical dishes together.

Cooking times: the owner can set one per category; otherwise 8 minutes. Learned times come later.

## Setting it up (MT-110)
The owner chooses whether a device stays signed in, each time they open a kitchen display or a kiosk on it (D6). Signing out covers every tab of that browser, so the page says so before they choose. A screen connected by its code is signed out, unless it is the same browser that entered the code.

One page, `/studio/orders`. "How many tables do you have?" and one button makes the tables, their QR codes and the kitchen station, and turns ordering on. Then a short checklist: print the cards, open a kitchen display (on this device, or pair another with the same `/pair` code as a TV), send a test order. Stations, kiosk, Pay first and the rest are optional and further down. Staff see the live orders; only owners change the setup.

## Not in this version
Sold out ending at 04:00 (it ends at midnight, on TVs too, so a dish that ran out at 23:55 is back at 00:00); billing, GST invoices, UPI and card payments, inventory, reports, staff shifts; editing an order after it's placed; combo and happy-hour prices in the cart (so a TV can show a deal the cart doesn't charge until MT-111: the owner is told on the Orders page while such a promo is on); ready numbers on the TV (MT-40); learned cooking times; wait-time promises; Hindi interface text (Hindi dish names do show).

## Slices
1. **Platform:** order rules, cooking order, storage (orders table), settings, places, devices, every route and action below.
2. **Design:** the guest's menu, cart and status page. 3. **Design:** the kitchen display. 4. **Design:** the kiosk. 5. **Design:** `/studio/orders`, the cards and the tab.
6. **Platform:** web push. 7. **QA:** checks from this page.

## How we'll know it works
1. A new owner goes from ordering off to a first test order on a kitchen display in under 3 minutes, on a phone.
2. A table QR opens straight into the menu with the table's name. The reception QR asks takeaway or eat in, then the table; the reply never holds a table's link.
3. An order shows on the kitchen display within 5 seconds, with the table or "Takeaway", every note, and a chime.
4. With Grill and Drinks on two displays, each shows only its dishes. The order is Ready only when both are done, whichever finishes last, even at the same moment.
5. Turn the Drinks display off: within 2 minutes its dishes show on the Grill display. Turn both off: guests see that ordering is paused.
6. The cooking order: first come, first served for one station; the chai waits for the biryani; an old order is never passed by a new one by more than 5 minutes; a started ticket never moves.
7. Done on the last dish: the guest's page changes within 5 seconds and rings if sound is on. Undo brings the order back, and the guest's page follows.
8. "We're out of this" lowers the total, marks the dish sold out on every menu, and the guest's page says so.
9. 20 orders at once get 20 numbers, on Postgres and on the JSON file. A double tap makes one order. A price sent by the phone is ignored. Hidden, sold-out and off-hours dishes are refused.
10. The kiosk completes a takeaway order by touch, shows the number and a QR, and resets with nothing left from the last guest.
11. A kitchen or kiosk link from another restaurant, a removed device, or a made-up link does nothing. Staff can't change the setup, even by calling the action.
12. Works by touch and by mouse; the guest pages at 375 px; every target at least 44 px, and 64 px on the kitchen display and kiosk.
