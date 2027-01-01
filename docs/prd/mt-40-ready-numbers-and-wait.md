# Ready numbers and wait times

Status: approved
Tracker: MT-40 with MT-41
Surface: TV, guest's phone, owner app (TVs, Orders)

## What it is
The TV shows which takeaway orders are ready, by number. The guest's page says about how long their order will take, from how long orders really took in the last two hours. When we don't know, we say so.

## Who uses it
Guests waiting at the counter. Staff, who stop shouting numbers. The owner chooses which TVs show them.

## What it does
**Ready numbers on the TV**
- **A strip of its own, "Ready for pickup",** on every layout. The menu is laid out in the space that is left, so the strip never covers a price or a dish, and it stays up while promos play.
- **The menu doesn't jump.** The space is kept while the strip is on for that TV. With nothing ready it says "Your number shows here when it's ready." On L-bar and Ticker it takes the place of the moving line of offers while a number is up.
- **Newest first,** and a new number stands out for 10 seconds. No sound. If they don't all fit, they take turns, and each one shows at least once every 20 seconds (25 in a rush, when more numbers keep coming).
- **A number goes** when the order is collected, or 15 minutes after it was ready. The TV does this by its own clock, so an old number never stays up in an internet cut.
- **Which orders:** takeaway only. Food for a table is carried there.

**Call a number, for orders taken at the till**
- On Orders, "Call a number": a keypad, up to four digits, then "Show on TV". The numbers showing now are listed under it, each with "Collected".
- It works for a restaurant that doesn't take orders with us at all, once a TV has the strip on.

**How long it will take**
- **The guest's page:** "About 8 minutes" from when the kitchen gets the order until it's ready, counting down. Past that time it says "Taking a little longer than usual." It never shows a made-up number.
- **Where it comes from:** the average time from reaching the kitchen to Ready of the last 20 orders that became ready in the last two hours. With fewer than five, the page says "We can't say how long yet." and nothing else changes.
- **The TV,** in the same strip, only when it's busy (five or more orders with the kitchen): "New orders take about 12 minutes."

**The switches,** for owners: "Show ready numbers" on each TV, off until the owner turns it on, since the menu gets a little less room; Orders setup offers it for each TV. "Tell guests how long it takes", one for the restaurant, on.

## Design
Design writes this part.

## Data it touches
A switch on each TV and one with the ordering settings. Typed numbers: the number and when it was called, deleted within an hour. The wait is worked out from times orders already have; nothing new is kept.

## Rules and edge cases
- **An order sold without internet isn't shown.** Its guest has a paper that says KTP-1 and never heard the number it was given later, so staff call it. Staff can still type a number for it.
- **Numbers only.** The TV is never sent a name, a dish, a table or an order's id. The keypad takes digits only, at most four, so nobody can put a phone number on the TV.
- **Its own live message to the TV,** outside the menu's version: a ready number doesn't reload the menu or wait for the next slide. A TV still running last night's player ignores it.
- **The kitchen takes an order back** (Undo): its number goes. Ready again, it's new again, with its own 15 minutes.
- **The same number twice** (a till number and one of ours): it shows once, until both are collected. The first number for our orders can be set on Orders setup, so the two don't meet.
- **Not counted in the average:** test orders, orders sold without internet, and any that took more than 90 minutes, since somebody forgot to tap Ready.
- **Never on the TV:** test orders, paid or unpaid state, or a wait older than 5 minutes when the TV has lost its internet.
- **Not shown as a wait:** an order waiting for payment. The kitchen hasn't got it.
- **Without internet at the counter,** "Call a number" says "The TV can't get this until the internet is back." It isn't kept for later: the guest will have gone.
- **Fifty** typed numbers at most at once.

## Not in this version
Numbers for eat-in orders that guests collect themselves (staff can call them on the keypad). A wait before ordering, or for each dish. Numbers from another till's software (MT-38). Reading numbers out.

## Slices
1. **Platform:** the live message, typed numbers and their storage, the switches and actions, the average and its place on the guest's order. New `src/features/pickup/`; `src/app/api/s/[token]/events/route.ts`, `src/features/screens/` (schema, repository), `src/features/screen/live-stream.ts` and `live-player.tsx`, `src/features/orders/guest-view.ts` and `settings.ts`. The types land first.
2. **Design:** the strip and the space it takes: `screen-stage.tsx`, `parts.tsx`, `screen.css`, `loop.ts`. After MT-29's slice 4 and the promo work, which own the same files.
3. **Design:** the keypad and switches in the owner app, and the wait in `components/guest/order-copy.ts` and `status-page.tsx`. After MT-93's slice 2, which also changes the guest's page.

## How we'll know it works
1. Turn the strip on for a TV and mark a takeaway order Ready: its number is on that TV within 10 seconds, during a menu page and during a promo. A TV with it off shows nothing.
2. On all six layouts, in both themes, in English and Hindi, with calories on and with a menu of 60 dishes: every dish and price is still shown on some page, and none is under the strip.
3. A number appearing or going doesn't move a dish on the menu or change the page being shown.
4. Tap Collected: it goes within 10 seconds. Leave another for 15 minutes with the TV's internet off: it goes by itself.
5. Undo a Ready order: its number goes. Mark it ready again: it comes back.
6. An order for a table, a test order and an unpaid Pay first order never show.
7. Fifteen numbers at once: watch for 20 seconds and see each of them. When more keep coming, 25 seconds.
8. Call 57 on the keypad from a phone: it's on the TV within 10 seconds, also with ordering off. Letters and a fifth digit can't be typed or sent.
9. What the TV receives holds numbers, times and one wait, and no name, dish, table or order id.
10. Seed 20 orders averaging 12 minutes in the last two hours: a new order's page says 10 to 14 minutes. Four minutes later it says about 4 less.
11. Seed four orders: the page says it can't say yet, and the TV shows no wait. Seed 20 from yesterday: the same.
12. Past the time, the page says it is taking longer than usual. Once Ready, there is no wait on it.
13. With 4 orders in the kitchen the TV shows no wait. With 5 it does.
14. Turn off "Tell guests how long it takes": neither the page nor the TV shows a wait.
15. Staff can call numbers and mark them collected. They can't change either switch, even by calling the action. Another restaurant's TV never shows ours.
