# Owner funnel

Status: approved
Tracker: MT-36
Surface: team area

Checked against the code on 1 January 2027. Slice 1 was built on 15 November on `mt-36/funnel-data` (1419117), before ordering and bills existed. It has to be brought up to date, and it now counts restaurants that take orders and payments too.

## What it is
For the MenuOnTV team: how many restaurants get from sign-up to a screen on air to paying, how long it takes each one, where they stop, and how many keep using it each week. It counts restaurants and owners' actions, never guests (PRODUCT.md), and it's what the pilot (MT-37) is measured by (`docs/market-size.md`).

## Who uses it
- **The founder and the team**, weekly, and reps for their own restaurants (MT-35).
- Not owners or guests: they never see it, and nothing about guests is recorded.

## What it does
A **Funnel** page in the team area (`/tracker/funnel`, behind the team password):
- **The funnel**, for restaurants that signed up in the last 7, 30 or 90 days: signed up, restaurant set up, menu added, look picked (MT-34), TV connected, screen on air, and paid (once MT-33 exists). Each step shows a count and the share of the step before. It can be split by channel: on their own, or each rep.
- **Time to first screen:** the median from sign-up to screen on air, and a list of restaurants with their time and, for those not there yet, the step they stopped at.
- **Weekly active:** for each of the last 8 weeks, how many restaurants had someone change something (menu, promos, TVs, setup), how many used a quick action (MT-25), and how many took an order or a payment. Active means any of the three. The 60% target in PRODUCT.md is about quick actions alone.
- Empty state: "No restaurants yet in this period."

## Design
**Job:** in a minute, where do restaurants get stuck, and which ones do we call today? **Direction:** the tracker's notebook look (`--tk-*`, light and dark), the answer in words first, one quiet hue for bars, every number written out.

Top to bottom, the same order on a phone and a computer:

- **Controls:** "7 days, 30 days, 90 days" (30 selected), and the channels beside it once there is more than one. Both are links, so a view can be shared.
- **The answer:** "22 signed up in the last 30 days, and 9 have a screen on air." Under it, "6 of 17 stop before picking a look, the most at any step.", and how many signed up without setting up a restaurant, since they have no name to show.
- **Call today:** first the restaurants on air that nobody has used for a week, whenever they signed up: the period at the top doesn't apply to them, since one that was on air for months and has gone quiet is the most important call of all. Then those in the period that stopped for a day or more before a screen was on air; someone who stopped halfway before that doesn't come back. In each group the latest comes first, since they still remember us. A day and a week are starting values. The channel applies to both. Each restaurant has its name and one line, "On air, last used 9 days ago" or "Has a menu, no look or TV yet. Stopped 2 days ago", with the rep if there is one. Ten show, the rest are behind "Show 4 more". Those who started less than a day ago are named in one line, to be left alone. A restaurant with no days recorded is never called "not used". "Mark as test" is on each row, and ours are listed at the end of the page with "Count it again". The list has no phone numbers or emails: one shared password isn't enough to guard them.
- **Where they stop:** one row per step, from signed up to paid: a bar sized to its count, the count, then "65% of the step before". The step that loses the most is outlined, with "Most stop before this". Paid shows "Not counted until billing (MT-33)" until it exists. On a phone the bar goes under the label.
- **Time to first screen:** the median as one big number ("25 min"). Every restaurant with its time, slowest first, opens under it.
- **Used each week:** a table of the last 8 weeks, newest first, out of every restaurant set up by then: used at all, a quick action, an order or a payment. Each cell has its share, its count and a bar; quick actions have a dashed mark at the 60% target. A table and not a column chart: 24 columns don't fit on a phone, and the numbers are what we read.
- **Empty:** "No restaurants yet in this period."

## Data it touches
- **Milestones**, one per restaurant per step: the step and when it first happened, and the channel (on their own, or the rep from MT-35). Recorded on the server by the action that completes the step. The first screen on air is the first heartbeat from one of the restaurant's TVs.
- **Activity**, for each restaurant and day: whether anyone changed something, whether a quick action was used, and whether an order or a payment was taken. No counts and no amounts. Each is written once a day at most. A restaurant taking orders taps hundreds of times an hour, so a tap never waits for this and never reads the funnel's file again once today is marked.
- **Nothing else:** no phone numbers, emails or people's names; no IP addresses; no guest data; no cookies, scripts or third-party analytics anywhere. Restaurant names show on the team page only.
- Kept 13 months (starting value), then deleted. A restaurant that is deleted takes its milestones with it.

## Rules and edge cases
- Restaurants set up before this ships get the milestones that can be read from data they already have (when they signed up, set up, connected a TV, and that a TV of theirs was on air), and no others. Nobody measured how long the first screen took them, so they have no time there and stay out of the median.
- A rep's demo that was on air before its new owner first signed in has no time to first screen either, and stays out of the median.
- MenuOnTV's own test and demo restaurants are left out: drafts that were never handed over (MT-35) and restaurants the team marks as test in the funnel page.
- **What counts as taking an order or a payment:** an order from a guest, a kiosk or the counter, a payment, and a sale made without internet when it arrives. Test orders don't. Reading a page never counts as anything.
- Recording never makes an owner's action, an order or a TV's heartbeat fail.
- **Look picked** is recorded when the owner taps "Keep this look" (MT-34). The November branch couldn't, so it shows no count.
- Times are shown in India time.
- Only someone with the team password can open the page.

## Not in this version
- Charts beyond the two above.
- Revenue figures (with MT-33).
- Anything about guests, TV audiences or menus' contents.

## Slices
1. **Platform: milestones and activity.** Start from `mt-36/funnel-data`. Merging it into today's code conflicts in `src/app/studio/guard.ts` and `src/app/studio/actions.ts`. New to it: the look, orders and payments (`src/features/orders/guest.ts`, `counter.ts`, `billing.ts`, `offline-sales.ts`), and the limit on reads. After MT-118's slice 1, never beside it, since both change the guard. New `src/features/funnel/` (store, record, and the funnel and weekly sums, pure and tested) and new `src/app/tracker/funnel/actions.ts` (mark a restaurant as test). Activity is recorded in `src/app/studio/guard.ts`, which every owner action already passes through. Each milestone is one call in the action that completes it: `src/app/sign-in/actions.ts`, `src/app/studio/setup/actions.ts`, `src/app/studio/menu/actions.ts`, `src/app/studio/actions.ts` and `src/app/api/s/[token]/beat/route.ts`.
2. **Design: the Funnel page.** After slice 1. Owns new `src/app/tracker/funnel/page.tsx` and its components.

## How we'll know it works
With the team password, and a fresh owner signing up on a 375 px phone:
1. Sign up, set up, paste a menu and connect a TV. The funnel for the last 7 days counts one more at each step, and the restaurant shows in Time to first screen with its time.
2. A second owner stops after setting up: they show at "Restaurant set up", with no time to first screen.
3. Mark a dish sold out as staff: this week's Weekly active and quick-action counts each go up by one, and doing it ten more times today changes neither. The funnel's file is written once.
4. In another restaurant, only take an order at the counter: active and "orders or payments" go up by one, quick actions don't. A test order changes nothing.
5. Send 100 orders in a minute: each is as fast as with the funnel off, and its file is written once. With its storage failing, orders still go through.
6. A restaurant from an MT-35 demo shows under that rep's channel after its hand over; drafts never handed over don't count.
7. Without the team password, `/tracker/funnel` asks for it, and calling its action is refused.
8. The funnel's store holds no phone number, email, person's name, IP address, order or amount (QA reads the stored data).
9. Owner and guest pages make no requests to third parties and set no new cookies (browser tools).
10. Mark a restaurant as test: it leaves every count.
11. Design reads the page as the founder on a computer and a phone, and fixes what gets in the way.
