# Staff roles and shifts

Status: approved
Tracker: MT-118
Surface: owner app

## What it is
Give each person only what their job needs. Know who gave a discount, who gave money back and who cancelled. At the end of a shift, count the drawer and see if it's right.

**It must not go on the live site until sign-in codes are sent by email or SMS (MT-14).** While codes show on the screen, anyone who knows an owner's number can sign in as the owner, and roles protect nothing. It also needs its own security review before it joins a build ([D10](../decisions.md)), and it is built on [ADR-017](../architecture.md).

## Who uses it
Owners set up people. A manager runs the day, a cashier takes orders and money, the kitchen cooks. Guests never see any of it.

## The roles
Owner, manager, cashier, kitchen, and **staff, which stays exactly as it is today.** Everyone signed in as staff now keeps it until an owner picks another role. New people get one of the first four.

**Every action names the roles that may do it. Anything not in this table is refused,** also when called directly. "Yes" is only for the person's own restaurant.

| What | Owner | Manager | Cashier | Kitchen | Staff (as today) |
| --- | --- | --- | --- | --- | --- |
| **Orders** | | | | | |
| See Orders and Today; start, done, undo, ran out, collected, back to Ready (`moveOrderAction`) | Yes | Yes | Yes | Yes | Yes |
| Pause and resume ordering or one table (`setOrderingModeAction`, `pausePlaceAction`); call a number (MT-40) | Yes | Yes | Yes | Yes | Yes |
| Take an order, add dishes, take off dishes nobody started (`placeCounterOrderAction`, `changeOrderAction`), `/orders/new`; move to another table (MT-103) | Yes | Yes | Yes | No | Yes |
| Cancel an unpaid order (`moveOrderAction`), or all waiting ones at a table (`cancelWaitingAction`) | Yes | Yes | Yes | No | Yes |
| Cancel a paid order, so money is due back (`moveOrderAction`) | Yes | Yes | No | No | Yes |
| **Money** | | | | | |
| Take a payment (`takePaymentAction`; "paid" in `moveOrderAction`); the amount to pay; print a slip (`billSlipAction`) | Yes | Yes | Yes | No | Yes |
| Give a discount | Yes | Yes | If allowed | No | If allowed |
| Give money back ("refunded" in `moveOrderAction`) | Yes | Yes | No | No | Yes |
| Bills and one bill's page | Yes | Yes | Today's, no totals | No | Yes |
| "Taken today" on Today; the day's takings on Bills | Yes | Yes | No | No | Yes |
| Start and end a shift, put cash in, take cash out | Yes | Yes | Yes | No | Yes |
| All shifts, with who gave what | Yes | Yes | Own shift's result | No | Own shift's result |
| Sales, its file, Past orders (MT-117) | Yes | No | No | No | No |
| **Menu, promos, stock** | | | | | |
| Sold out and back (`setSoldOutAction`; `set-sold-out` in `editMenuAction`) | Yes | Yes | Yes | Yes | Yes |
| Every other menu edit, prices, hiding, the special, import, sample, photos (`editMenuAction`, `importMenuAction`, `startFromSampleAction`, `uploadPhotoAction`, `removePhotoAction`, `readMenuPhotoAction`), answering "Add today's special?" (`answerSpecialNudgeAction`), and the Menu page | Yes | Yes | No | No | Yes |
| See Promos | Yes | Yes | No | No | Yes |
| Change promos (`savePromoAction`, `setPromoPausedAction`, `removePromoAction`) | Yes | No | No | No | No |
| Stock: what's left; bought, wasted, counted (MT-116) | Yes | Yes | Yes | Yes | Yes |
| Ingredients, recipes, prices and costs (MT-116) | Yes | No | No | No | No |
| **Without internet** | | | | | |
| The device's saved copy, and sending its sales (`GET` and `POST /api/studio/offline`) | Yes | Yes | Yes | No | Yes |
| Sort out a sale under "Needs a look" | Yes | Yes | No | No | No |
| **Setup, owners only** | | | | | |
| TVs: add, change, connect, new link, disconnect, remove, look, ready numbers (`src/app/studio/actions.ts`, 8 actions) | Yes | No | No | No | No |
| See the TVs page | Yes | Yes | No | No | Yes |
| What each TV played, and its file (MT-31) | Yes | No | No | No | No |
| Orders setup and QR cards: all other actions in `orders/actions.ts` (turn on or off, settings, tables, links, stations, cooking times, devices, test order, bill details, who may discount), the UPI ID (MT-93), wait times (MT-40) | Yes | No | No | No | No |
| Restaurant details, calories on TVs, people, roles, PINs, invites (`restaurant/actions.ts`) | Yes | No | No | No | No |
| See the Restaurant page | Yes | Yes | Yes | Yes | Yes |

- **Nobody takes dishes off a paid order,** whatever their role, as today. It's cancelled, or the kitchen marks a dish as run out.
- **"Ran out" on a paid order stays with the kitchen,** though it makes money due back: only the cook knows. Giving that money back is the manager's, and both say who.
- **Someone refused is not someone signed out.** The offline route tells a device which of the two it is, so a person without the right never costs it a kept order or a sale.
- **The server enforces "Sort out a sale" itself.** Hiding the button isn't enough.
- **"If allowed"** is today's switch, now "Cashiers and staff can give discounts". Off to start.
- - **Removing someone** who had a PIN ends with one sentence, "If they may know someone else's PIN, change it, or stop the counter and set it up again.", and a way to each.
- **A name that needs a doubt** carries it in its own line, in the same quiet type: "Ravi, not confirmed", with "sent by Asha" after it or, when our record names her, "We noted Asha." Someone picked in a cut reads "Ravi, picked without a PIN" instead, since that is the reason, with "We noted Asha." the same way. No colour and no icon: the money is right, only the name is open.
- **Your own PIN** is picked, never made for you: an owner from their own sheet, everyone else from "Your PIN." on the Restaurant page. At the counter it isn't offered.

**An order shows only what this person may do** (`live-orders.tsx`). The kitchen hands over, and has no money to take. A cashier has no "Cancel order" on a paid one. Where money is due back they read who gives it: "The guest is owed ₹45. An owner or a manager gives it back."

**A page someone can't open** says so in one sentence, with a link to Orders. Tabs they can't use aren't shown. Cashier and kitchen get a Stock tab in Menu's place, since they may record stock and can't open Menu.
- **Not by role:** signing in and out, creating a restaurant, guests' pages, kiosks, TVs, dish photos, pairing, our public pages and our own tracker. **A kitchen display** has a link and no person. It keeps what it does today: it can cancel and take a payment, never give money back.

## People, with names
- Each person has a name, up to 30 letters, and a role. An owner can change both. Someone without a name yet shows as they do now, and People asks for it.
- **"Only at the counter":** a name, a role and a PIN, with no mobile number. For a cashier who shares the counter's tablet. They can't sign in anywhere else, and can't be an owner. Anyone who uses a PIN needs a name, because the lock shows names and never a number or an email. People asks for the name first.
- The last owner can't be removed or given a smaller role. A changed role or a removed person counts from their next tap.

## The shared counter
- **An owner sets it up once,** in Orders setup: "Use this device as the counter". It signs the owner out of that browser, so nobody works under the owner's sign-in.
- **An owner can stop it from anywhere.** Orders setup lists each shared counter with when it was set up, when it was last used, and "Stop this counter". Once it's online, nobody can get in there, so a lost tablet is shut out. Before it stops, we say: "Sales it hasn't sent yet stay on it. To record them, an owner or a manager signs in on that tablet and checks each one. If it has no internet now, it can still take orders and payments until it's back online. Those wait for the same check." The bill keeps who said yes.
- **Nobody gets stuck on one device.** The lock has a small "Stop using this as the counter". It asks for an owner's normal sign-in, with a code, not a PIN. Then the browser is an ordinary one again, with that owner signed in, and its unsent sales stay.
- **Another restaurant can't take it over.** While a browser is a counter, a code from a different restaurant is refused there.
- **When someone is removed,** we tell the owner: "If they may know someone else's PIN, change it, or stop the counter and set it up again."
- **"Who's here?"** shows the names. Tap yours, type four digits, and the page you were on is there, with a half-taken order kept. "Switch" is always on the page, and it locks by itself after 15 minutes without a tap.
- **An owner's PIN gives a manager's rights there.** Changing People, TVs, the UPI ID or setup needs a real sign-in on their own phone.
- **PINs:** an owner gets a first one to pass on, shown once. The person picks their own at first use, and can change it from their own sign-in (`pickMyPinAction`): anyone with a name, whatever their role, and only their own. "1234" and four of the same are refused.
- **Forgotten:** an owner makes a new one from People.
- **Wrong ones:** five in a row for one person locks that person's PIN for 5 minutes, then longer each time, up to an hour. Twenty in an hour on one device locks the device for 15 minutes. We count on the server, so clearing the browser doesn't help. Their normal sign-in still works, and People tells the owner: "5 wrong PINs for Ravi at 4:10 pm."
- **On your own phone** you're already you: no PIN.

## A name on everything about money
- Discounts, payments, refunds, cancellations and dishes taken off an order say who did it, on the bill's page and the order, to owners and managers. Each keeps the name as it was that day.
- **Without a person:** "Kitchen display, Main kitchen", "The guest", "Closed by the clock". Anything from before this says "Not recorded".
- Names never go on a printed bill, the guest's page, a TV or our logs.

## A shift, and the cash
One drawer for the restaurant. Every cash payment and refund recorded on any device counts towards it.
- **Start:** type the cash in the drawer. If cash came in since the last shift, it says so.
- **During it:** "Put cash in" and "Take cash out", each with an amount and a reason ("Paid for milk").
- **End:** type what you counted. Only then: "Expected ₹4,320. Counted ₹4,270. ₹50 short." "Count again" once if you mistyped; both counts are kept. When it doesn't match, "Do you know why?" takes an optional note of up to 120 letters, kept beside the count for owners and managers. Then say how much stays in the drawer.
- **Expected** is the start, plus cash taken and put in, less cash given back and taken out.
- **Owners and managers see every shift,** from Bills: the difference, cash by person, UPI and card totals, and each discount, refund and cancellation with its amount and name.
- **Selling never waits for a shift.** A shift can run past 4 am. After 16 hours, Today says it is still open.

## Without internet
- The device keeps names and roles, never PINs or anything made from one: four digits can be guessed in moments.
- Whoever was in when it dropped carries on, and it doesn't lock. To switch, pick a name; the record says "picked without a PIN". You then have only what both of you may do, but no discount. If nobody was in, you have a cashier's rights with no discounts.
- Each sale keeps who made it. It's sent with that name and that person's rights, never the rights of whoever is in later. A discount that person may not give goes to "Needs a look". An order or a payment is never refused for who made it. Sales already waiting from before this have no name and are still sent. So is a sale from someone removed before it arrived: it reads "Not recorded", since the server can't check who they were. A discount an owner or manager allows keeps both names, who gave it and who allowed it.
- **A discount needs more than a name from the device,** because a tampered tablet could name a manager. At a shared counter it counts if our own record shows that person was the last one in there with a PIN when the internet dropped. On someone's own sign-in it counts if the person who made it and the person signed in when it's sent may both give it. Any other goes to "Needs a look", where an owner or manager can allow it. The cash already taken is never lost from view.
- **A yes is an act, never something stored.** "Try again" counts for the sale on screen, while that owner or manager is in. It's never kept on the device, so a reload asks again, and a sale that brings its own "allowed by" is treated as if it had none.
- **A discount without a name is never taken on trust.** It goes to "Needs a look". So does every sale from a browser whose counter was stopped, whether or not the sale says so: the browser stays marked for 7 days after an owner signs in on it, since no older sale is counted. Until then a sale made there without internet needs a yes, the owner's own too. The page says so when a counter is stopped.
- **A name we can't confirm says so.** A payment is never refused for it. At the shared counter only our own record of who was in confirms a name, also when that person is the one in when it's sent. On someone's own sign-in, being the sender confirms it too. Otherwise the bill and the shift say "Ravi, not confirmed" and keep who sent it. If our record names someone else, they say so: "Ravi, not confirmed. We noted Asha." A cancelled order follows the same rule. We keep the notes this needs for a week, so a cut on Saturday night that's sent on Monday still has its names.
- **A shift can end only with internet and nothing waiting on this device.** A cash sale that arrives later from another device is added under the shift, "₹120 cash reached us later"; the count and the difference stay as they were. Cash dated between that count and the next start goes there too, so no cash taken after the first shift started is ever in no shift. Cash from before a restaurant's first shift is only in the day's sales.

## Data it touches
Each person's name, role, PIN (only as a slow, salted hash), wrong tries. The person's id and name on new bills, payments, refunds and orders. Shifts, counts and cash moves: only added to, kept as long as bills. Restaurant data about staff, nothing about guests.

## Not in this version
Payroll, hours worked and attendance. Custom roles. Two drawers, or a count of each note. Several outlets (MT-77). Asking for a PIN on a kitchen display. Managers in Sales. Reports by person.

## Design
**Job:** everybody at the counter is themselves in two taps and four digits, and nobody is made to feel watched. **Direction:** name tags on the wall by the till. When nobody is in, the screen is night with paper tags on it, so a glance from across the counter says "locked". Once someone is in, it is the app as it was, with their name in the corner. It reuses `Sheet`, the hairline cells of "Right now", the stock amount fields and the owner strings. New pieces: the number pad, the name tags and the role cards.

**Who's here?** (`accounts/components/who-here.tsx`)
- **Three steps, no OK button:** "Switch", your name, four digits. The fourth digit sends it.
- **Names** are tags at least 76px high, two across on a phone and in a column beside the pad from 768px, in Archivo with the job under it. They stay in the order people were added, so a hand learns the place. A long or Hindi name wraps and is never cut. Someone without a PIN is there in dim text: "No PIN yet. Ask the owner."
- **The pad** is our own, 1 at the top, with keys of 56px or more that grow with the screen; a real keyboard works too. It fits a 360 by 640 phone and a short tablet on its side without scrolling. On a phone it takes the place of the names, with "Not Ravi?" above it. Four squares fill as digits go in; no digit is shown.
- **What it says,** always on the same line so no key moves: "That PIN didn't work. Try again.", "That PIN didn't work. One more wrong try locks it for a while." Once it is locked, "Locked until 4:15 pm." takes the place of the pad, with "Wait, or ask the owner for a new one." "Forgot it?" says who can help: "Ask the owner. They make a new one under Restaurant, People."
- **First time:** "Pick your own PIN.", then "Type it once more." A refused one says why: "1234 is too easy to guess."
- **It covers everything,** open sheets too, so it is a modal that Esc doesn't close. The page stays as it was under it. If the same person comes back they are where they were. For someone else the page is read again before it shows, so nobody sees another person's totals. It never locks while a payment is being recorded.
- **A half-taken order** is kept in the browser already. The screen says so: "An order is half taken. It's kept." Someone who can't take orders gets "You can't open this", and the order waits for the next person who can.

**Switch** (`switch-cell.tsx`) takes Sign out's place in the top bar on a counter: the person's name over "Switch", one cell, the bar's full height. It is there on every page and stays when the page scrolls. In a cut the bar's "No internet." row keeps it, next to "Keep selling". Then a name is enough: "No internet, so no PIN. The record says you were picked." On a device that can't sell without internet yet, only the person who was in can go on, because the page under the lock was made for them.

**The lock** (`counter-lock.tsx`, `locked.ts`) is a modal over the page, so Esc, Tab, Back and an open sheet don't get past it. The same person finds everything as they left it. For someone else, open sheets close and the page is read again before it shows; until then the pad says "You're in. Opening the page." It never locks by itself while a payment is on its way. It stays until the page belongs to the person who came in, also when Back brings one made for somebody else. Saying goodbye to the server must not set a cookie in a Server Action, because Next would then empty the page under the lock. While nobody is in, the server has to say so too (`here` is null), or a reload would open the page. A lock holds in the whole browser, not in one tab: in a cut our server can't hear of it, so a new tab, or the app closed and opened again, starts at the names too. A tab that was open already locks with it, but another tab never unlocks one, and never undoes a PIN that was typed in another. The note of it goes when this browser stops being the counter. It also comes up as soon as our server says that nobody is in, whatever this device had noted. And the tablet marks its requests as nobody's from the moment it locks or a name is picked (the cookie `mt_counter_locked`), because in a cut our server can't hear of it: the first page after one is never sent as the last person's, and a form in it can't count as theirs before the page's script has started. Only our server takes the mark away, in the answer to a right PIN. It means nothing on a browser that isn't a counter.

**When our server fails and the internet works** (`cut-words.ts`), a device that sells goes on as in a cut, with the same pages and buttons. It says "MenuOnTV is down. Your internet is fine." and "Carry on here", and never blames the internet, or somebody restarts a router that works in the middle of a rush.

**Your own first PIN** (`pick-pin.tsx`) is on the same pad: "Pick four digits only you know.", then "Type it once more." A refusal is a sentence: "1234 is too easy to guess."

**Setting up the counter** (`set-up-counter.tsx`, in Orders setup, "The shared counter.") asks for the owner's name if we don't have one, then their own PIN, so the device never locks with nobody able to open it. Then it says "This signs you out here.", lists who has a PIN, and the chilli button is "Make this the counter".

**The counters in use** (`counters.tsx`) are under it, a row each: "Last used at 1:20 pm" over "Set up at 9:05 am on 3 Jan". After too many wrong PINs the row says when, and until when it is locked. "Stop this counter" asks first, in the words above.

**Stopping it on the device** is a small link at the foot of "Who's here?": "Stop using this as the counter". It leads to sign-in with its own heading and words: an owner signs in, and then this is an ordinary browser. Sales it hasn't sent are counted there, and "Keep it as the counter" leads back. In a cut the link is a sentence: "To stop using this as the counter, wait for the internet."

**The page for a cut** (`who-sells.tsx`, on `/studio/offline`) has the same Switch and the same names. Once the internet is back it asks for a PIN, over the order or payment that is open. With nothing open it goes to the full list of names, because the one on the device has only the people who sell.

**Tabs** someone can't use aren't there. Cashier and kitchen have Today, Orders, Stock and Restaurant: Stock takes Menu's place, since they record stock and can't edit the menu, and is there under the same rule as the link beside Menu's title. Stock's link back to Menu goes too. Four tabs share the phone's bar equally.

**People** (`people-list.tsx`, `add-person.tsx`, in `restaurant/`)
- **A row a person:** name, then "Cashier, at the counter only" or "Manager, 98765 43210". It opens their sheet: name, job, a new PIN, remove. Wrong PINs are a sentence in the row: "5 wrong PINs at 4:10 pm. Locked until 4:15 pm." Someone without a name shows their number and "Add a name".
- **Add someone** is one sheet with three questions: their name, "What will they do?", "How do they get in?". Then one screen with what to pass on. Adding a cashier for the counter is a name, one tap and "Add Ravi with a PIN": the button says how they get in, because that question can be under the foot on a small phone.
- **A job is a card with what the person can do,** never a list of permissions:
  - Manager: "Runs the day: orders, money back and the menu. Can't see Sales or change TVs, promos or people."
  - Cashier: "Takes orders and payments. Can't give money back or change prices."
  - Kitchen: "Cooks orders and marks dishes sold out. Can't take payments."
  - Staff, only for someone who has it: "As before: orders, payments, money back and the menu."
  - Owner, last and plain: "Does everything, like you." Only with their own number or email.
- **"With a PIN at the counter"** comes before "On their own phone", because most new cashiers share the tablet.
- **The first PIN** is shown once, large, with "Tell Ravi now. You won't see it again. Ravi picks a new one the first time." It is never in a WhatsApp or email link.

**A page someone can't open** (`cant-open.tsx`) keeps the tabs and says one sentence, "Only an owner can open Sales.", with "Go to Orders". Under it: "If you need something from it, ask them." It is one page, `/studio/closed`, for every page we have. An owner who came in by PIN reads "You can't open Sales with a PIN." and "Open it on your own phone, where you sign in with your number or email."

**During a shift** (`start-shift.tsx`, `open-shift.tsx`, `cash-sheet.tsx`), from Bills
- **Start:** "How much cash is in the drawer?" with "₹500, it's still there" as one tap. If cash was taken since the last shift the page says so, not how much, and the one tap goes: it has to be counted.
- **Open:** "Put cash in" and "Take cash out", side by side, then what went in and out. The usual reasons are one tap each. Sales still on the device are said here, before anyone counts, in place of "End the shift".
- **Yesterday's shift, never counted:** starting comes first. "Yesterday's shift wasn't counted. You can still start yours: count what's there now." Beside it, "Still on yesterday's shift?" keeps cash in and out and the count, because a shift may run past 4 am. "Yesterday" is by the ordering day, not by how long it has been open.
- **Yesterday's shift, counted but never ended:** the same, with "was counted, but nobody said what stays in the drawer".
- **Taking over on the same day** from someone who left without counting: one line under "End the shift" says to count for them, then start.
- **Someone else got there first** (`drawer-desk.tsx`): the page shows how things are now, with one sentence above it that stays: "This shift was just counted by someone else. This page shows it now."
- **After each save** the keyboard and a screen reader are at what changed: the result, "₹60 taken out. Paid for milk.", or "The shift is done. ₹500 stays in the drawer."
- **Someone else's shift, counted but not ended:** they see what was counted, can count again once, and say what stays. Nothing of the difference.

**Every shift** (`shift-list.tsx`, `shift-view.tsx`), for owners and managers: a row a shift with the difference in ink. One that nobody counted has "Not counted" on night, so it is found at a glance, and under it: "There should have been ₹4,320. The next shift started with ₹3,900." Its page is "Never counted." with the same words, how the ₹4,320 is made up and who took the cash. Nobody counted, so it is never "short", and only someone who sees every shift gets the figure. Then one shift as the cashier saw it, with every count, their own words for why, cash by person, and each discount, refund and cancellation with a name.

**Ending a shift** (`shifts/components/`), from Bills
1. **Count first.** One question, one large field: "Count the cash in the drawer." Under it: "All of it, with the ₹500 it started with. After you count, we show what was recorded." The button repeats the number: "I counted ₹4,270". Nothing on this page, or during the shift, shows a cashier how much cash was taken, and the component has no way to be told.
2. **Then the result,** in ink, the same for short, extra and right: "₹50 short.", "₹30 extra.", "It matches." The sentence says both numbers, then the sum is written out like a bill, so the cashier can check it. No red, no warning mark, no "error". "Small differences happen on a busy day." is there for ₹100 or less, short or extra; above that nothing is said. "Count again" is there once and says both counts are kept.
3. **What stays:** "How much stays in the drawer?", with "₹500, as at the start" as one tap. The line under it says what to take out. "End the shift" is the chilli button.
- **A sale that needed a look** is a sentence between the difference and the sum: "1 sale needed a look when this was counted: ₹280 in cash. It isn't in this count."
- **"Do you know why?"** is an optional line, only when it doesn't match, so the cashier's side is on the record beside the number. HQ said yes on 1 January 2027: up to 120 characters, kept with the count it was typed under, never in a log.

**Who did it** (`billing/who-did-it.tsx`) is under the bill on a phone and beside it on a computer: "Took ₹305, cash. Ravi, 4:12 pm". Small, no colour, no pictures. It is in the part that never prints, and separate from the rows the printer gets. Only owners and managers have it; for the rest it isn't sent. An order's sheet ends with the same list, and Past orders has it as one small line, without what nobody recorded. Someone who left before they had a name reads "Someone who has left".

**Keyboard and screen readers:** the pad says how many digits are in, never which. Focus goes to the pad after a name, and back to the page's title after switching. Messages are announced. Every target is 44px or more, and those on "Who's here?" 56px.

## Slices
Each is safe alone. Platform's come first; Design never edits a file Platform owns in the same slice.
1. **Platform:** the table as code, `src/features/accounts/permissions.ts`; `guard.ts` and every action, page and route ask it, by move type and edit type. `EVERYONE` goes. Nobody notices anything.
2. **Platform:** names on people, and who did it on new bills, refunds, orders and offline sales. **Design:** showing them in `components/billing/`, `components/studio/` and People.
3. **Platform:** the new roles and changing one. **Design:** People in `restaurant/`, hidden tabs, the "you can't open this" page.
4. **Platform:** the counter device, switching, PINs. **Design:** "Who's here?" and Switch.
5. **Platform:** `src/features/shifts/`. **Design:** its pages, from Bills.

**For Platform:** build it as [ADR-017](../architecture.md) says. All accounts sit in one file that an older version of the app must still be able to read, so a new job is kept beside the role, not in it.

## How we'll know it works
1. One test runs every action, move type, menu edit type, page and route as each of the five roles, and matches the table. It fails when something new isn't in the table.
2. Someone signed in as staff before this can do exactly what they could, until an owner changes their role.
3. A cashier takes an order and a payment. They can't give money back, cancel a paid order, change a price or open Sales, even by calling the action. No total of the day is in anything sent to them. Each order and bill they work with shows its own amount, so someone patient could add them up, and we accept that.
4. Kitchen marks a dish done and sold out, and can't take a payment or get the offline copy.
5. An owner makes a cashier a manager: it counts on that person's next tap. The last owner can't be changed or removed.
6. Set up a counter: the owner is signed out there, and with nobody in, no action works. Switching takes a tap and four digits, and a half-taken order is still there.
7. An owner in by PIN can give money back. They see what a manager sees of People and TVs, and can change nothing there or in setup.
8. Five wrong PINs lock that person only, also after clearing the browser or on another counter. The owner is told, and a new PIN from the owner opens it.
9. A discount, a refund, a cancellation and a dish taken off each show the right name. So does one from a kitchen display and from the guest. The printed bill, the guest's page and the logs have no staff name.
10. Rename or remove a person: old bills keep the name from that day.
11. Start with ₹500, take ₹300 cash and ₹200 UPI, give back ₹50 cash, take out ₹100: expected is ₹650. Count ₹640: "₹10 short". Expected isn't shown, or sent, before the count.
12. Cash taken on another phone during the shift is in the expected amount, under that person's name.
13. Take a payment with no shift open: it works, and the next start mentions its cash.
14. In a cut, a cashier picks the manager's name: they still can't give a discount. Nothing stored on the device holds a PIN or its hash. A manager who was in with a PIN when it dropped gives ₹50 off, and a cashier is in when it's sent: it arrives as the manager's. The same sale changed on the device to name a manager who wasn't in goes to "Needs a look".
15. A discount given by a cashier in a cut, without permission, goes to "Needs a look" even when an owner is in when it's sent. A manager can sort it out.
16. A sale kept by the version before this is sent, and says "Not recorded".
17. Ending a shift with a sale waiting on the device is refused with the reason. One that "Needs a look" doesn't stop it, since a cashier can't sort it out: the result says "1 sale needed a look when this was counted: ₹280 in cash. It isn't in this count." and stays the same. A payment held up behind such an order counts with it, as one sale. One made before this shift started isn't mentioned. A cash sale from another device that arrives after the count is listed under the shift and changes nothing else. Last night's shift, if nobody counted it, never stops a new day's start: it stays in the list as "Never counted", with what should have been in the drawer and what the next shift started with, for owners and managers only. One from the same day can't be passed over, but anyone who runs shifts can count it.
18. Two people end the same shift at once: one count is kept, and the other is told.
19. After people have new jobs, the version before this still reads the accounts file and signs everyone in. It then saves something, and every job and name is still there when this version returns.
20. A person of another restaurant can't be picked, named or sent as who did it.
