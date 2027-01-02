# Rush hour: many orders at once

Status: built, waiting for the founder's review (D7)
Tracker: MT-107 (its rush part; amends the caps in [Ordering, end to end](mt-107-ordering-end-to-end.md))
Surface: guest's phone, kiosk, kitchen display, owner app

## What it is
When a full restaurant orders in the same minute, every order is taken once, gets its own number and reaches the kitchen in a fair order. When the kitchen can't take more, guests are told before they choose, and ordering opens again by itself.

## What we promise
1. **Nothing is lost and nothing is doubled.** Each order carries a key made on the guest's phone. However often it is sent, it is one order.
2. **Every order gets its own number,** given one at a time per restaurant, whatever server it lands on.
3. **One busy restaurant never slows another.** Each has its own line.
4. **Nobody waits on a spinner without an answer.** An order that can't be saved within a few seconds is answered "busy", and the phone sends the same order again by itself, up to three times, a little apart so they don't all come back together.
5. **The kitchen isn't buried.** The owner sets how many orders may wait before guests are asked to hold on. Orders already placed are never dropped for it.

## What it does
- **Owner:** "Most orders waiting at once", 5 to 200, 60 to start with, in the setup under how guests order. The Orders page shows how full the kitchen is from half way ("34 of 60 waiting"), and says when guests are being held.
- **Guest, busy:** from 5 orders waiting, the menu says about how many are ahead, before they order. Counts are rounded, and no time is promised (MT-41).
- **Guest, full:** the menu stays open to read and the cart is kept. "Lots of orders are waiting right now. You can order here again in a few minutes, or ask at the counter." The page opens again by itself.
- **Counter:** staff are never refused by these limits (MT-111).
- Limits per table, reception and kiosk stay as they are: they stop one source from filling the kitchen.

## How it holds (for Platform)
- One line of writes per restaurant in each server, at most 100 deep, and at most 6 restaurants writing at once, so reads always have a database connection. Across servers, the lock per restaurant (ADR-010) keeps the numbers unique.
- Everything a new order needs to know is read in one query under the lock.
- A write waits at most 4 seconds for a lock, then answers 503 with `Retry-After`.
- The clean-up that ran after every order runs at most once a minute per server. The hourly one stays.
- Guests' live pages share what they read about their restaurant for a second, instead of each reading it.

## Not in this version
Promised times; holding orders and letting them in by turns; a pub/sub channel in place of streams that ask every 3 seconds (ADR-004); splitting accounts and menus out of their documents (ADR-008), which is what limits us at hundreds of restaurants.

## How we'll know it works
1. 60 guests ordering at the same moment get 60 different numbers, on one server and on four, and the slowest waits about a second. (Measured on this Mac with a database 3 ms away: 1.1 seconds on one server, 0.7 on four. Before: 3.3 and 1.5.)
2. Ten restaurants with 40 orders each in one second: every order is saved, and the slowest waits under 3 seconds on one server. (Measured: 0.5 seconds. Before: 15.)
3. The same order sent 10 times at once is one order.
4. With the limit at 10, the 11th guest is told before choosing, keeps the cart, and can order once the kitchen starts one. The counter can still send.
5. When the database holds a lock too long, the guest's phone gets "busy", tries again and the order is placed once.
6. Reads keep working while orders queue.

`node src/verify/rush-hour.mjs` runs the first check against a local server.
