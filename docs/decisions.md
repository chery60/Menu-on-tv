# Decisions

The founder decides; agents propose. Each decision is numbered and dated, and it quotes the founder's own words. If it isn't here, it hasn't been decided.

Decisions from before D1 (the name, the India-first wedge, prices, the Paper and Night themes, the Netlify stack) live in [PRODUCT.md](../PRODUCT.md), [DESIGN.md](../DESIGN.md), the ADRs in [architecture.md](architecture.md) and the tracker. They stand until a decision here changes them.

## D1: Teams, the way we work, and a product designer

2026-11-14

> "just like that we have the process in the  weenroll project for doing the development, similarly here in the project we need to have the same setup and also hire a top notch product designer agent using the ecc skill anbd basing on that lets setup this project."

What this means:
- MenuOnTV works the way WeEnroll does: the founder decides, HQ plans and merges, and each team works in its own session, worktree and branch. [CLAUDE.md](../CLAUDE.md) has the details.
- The teams are HQ, Product, Design, Platform and QA. The verifier is a role QA fills. The architect and the search analyst (hired for the site revamp on 2026-10-25) stay on call for public-site search work.
- Work goes PRD first (`docs/prd/`), in small slices, one pull request each, with checks written by QA from the PRD and not from the code. QA's full suite (`.claude/qa/run-suite.sh`) is the merge gate; there is no CI on GitHub.
- The tracker stays the roadmap. Every PRD names its MT-n item.
- Design is a senior product designer, equipped with ECC's design skills (`ecc:frontend-design-direction`, `ecc:make-interfaces-feel-better`, `ecc:accessibility`, and `ecc:design-system` and `ecc:product-lens` on demand). It covers the site, the owner app and the TV, and walks every change as a restaurant owner before it merges.

Calls HQ made, which the founder can overrule:
- As at WeEnroll, HQ approves PRDs and merges pull requests once QA passes, without waiting for the founder. The founder reviews at check-ins.
- "Founder" in these files means the person who runs MenuOnTV. "Owner" always means a restaurant owner, because the product already uses it that way (Owner sign in, the owner app).
- The existing `product-designer` role, which built public pages from the architect's design, grows into the Design team rather than adding a second designer.

## D2: Ordering from the table to pickup, and a night of building

2026-11-15, 03:00 IST

> "here we have the tracker, which has the list of all the development we need to do. so here i want to make this best platform for show menu, taking order, showing the updates and notifying the user about the food got ready. so starting from order till the receiving the food at the retaurent table or the ready for Pick up. we need to implement a best possible solution for this. so lets first complete all thedevelopment present in the tracker, then laydown the entire plan in the tracker and then implement them. but here you have till mrng 8 am so, till then only build as much as possible. but what ever you build build it completely and at 8am, after completing give me the summary. take you know decision till 8am for this task. then i will review and let you know further on what to do. build that with quality and ui should be perfact."

What this means:
- MenuOnTV grows from menu screens into the whole journey: guests see the menu, order, follow their order, and are told when the food is ready, at the table or for pickup.
- The order of work is the founder's: finish the development in the tracker first, then lay out the full ordering plan in the tracker, then build it.
- Until 08:00 on 2026-11-15, HQ makes the calls. The founder reviews everything at 08:00.
- Whatever is built is built completely: PRD, design, build, QA's checks, the gate and an owner walkthrough. Half-built work stays on its branch and is named in the summary. UI quality is a hard requirement.

Calls HQ made, which the founder can overrule:
- **Tracker work first, in build order.** The in-review items (MT-15 to MT-24) are checked by QA against their "Done when" lines; gaps become bug fixes. Then MT-25 and MT-26 (PRDs ready), then MT-28, MT-29, MT-31, MT-34, MT-35 and MT-36.
- **Marked as waiting on the founder, not stubbed:** MT-19 and MT-27 (an AI key), MT-33 (a payment provider account) and MT-37 (field work).
- **MT-26 pricing:** every restaurant gets scheduled promos and countdowns until billing (MT-33) exists; the Free and Plus split is decided then (Product's recommendation).
- **The ordering plan is drawn up tonight, alongside the tracker work,** because it is planning, not building. Building it starts when the tracker work is done.
- **Where ordering stops (PRODUCT.md says "No POS of our own"):** we take orders, run the kitchen's order board and tell guests their order is ready. We don't do billing, GST invoices, inventory or accounts; those stay with the owner's POS, and a POS link comes later.
- **Ordering needs no new accounts or secrets to work:** guests scan a QR code at the table or counter, order from their phone with no sign-up, and follow a live status page; the kitchen moves orders on a board in the owner app; the TV can show "Ready for pickup" numbers. Payment is at the counter, or by a UPI link to the owner's own UPI ID that staff confirm. Anything that needs a provider account or a key (SMS, WhatsApp, a payment gateway, web push keys) is in the plan as waiting on the founder, unbuilt.
- **Privacy holds:** no guest accounts, no guest tracking, no phone number required. An order keeps only what the kitchen needs, and a pickup name is cleared after a day.
- **One writer for the tracker:** only Product edits `data/tracker.json`, in small docs pull requests, so merges don't collide.

## D3: Ordering's starting rules

2026-11-15, 04:00 IST. HQ's calls under D2 ("take you know decision till 8am for this task"), after an independent review of the ordering plan (PR #12). The founder can overrule any of them.

- **Place links (the QR on a table or the counter) are stored as they are, not hashed,** so an owner can reprint a lost card; D2's "no new secrets" rules out encrypting them. This is the one exception to "TV links are stored only as hashes" in CLAUDE.md, on four conditions:
  - a place link grants only the public menu and an order the kitchen must accept, never owner data;
  - it is at least 128 bits of randomness and is never logged;
  - order status links stay hashed;
  - recovery is "New QR code" plus pausing that place, and a test checks that no Tables page or action returns another restaurant's links.
- **Retention:** orders are kept 30 days. Pickup names and notes are cleared after 24 hours, and that ships with the first ordering slice (MT-90), not last.
- **The ordering day** ends at a business-day cutoff, 04:00 outlet time by default (as dayparts already treat the small hours as the night before), not at midnight. Order numbers restart at the cutoff.
- **Caps count only Placed orders** (waiting to be accepted): 10 per table link, 40 on the Counter link, 60 per outlet, enforced inside the insert. Per-link rate limits apply to order submits only; menu reads are limited per address only. Up to 30 lines per order and 20 of one dish.
- **A Placed order not accepted in 15 minutes closes** as rejected ("Not accepted in time"). The guest's 5-minute "not accepted yet" message stays as a fallback; board liveness and auto-pause are what catch missed orders.
- **Orders get a table in the database** (an ADR in MT-90), not one JSON document, because orders are written concurrently.
- **The orders items stay in Backlog, phase v1,** in build order. Moving them to Planned is a separate HQ call when building starts, with CLAUDE.md's "Planned holds only v0" line changed at the same time.
- **Price of ordering (Free or Plus) is the founder's.** HQ doesn't set prices. Until the founder answers, ordering stays off the pricing page.

## D4: The live demo's 3D café is rebuilt

2026-12-28

> "dont consider the current 3d cafe as its quality is not good at all"

> "I'm giving you complete freedom—and make the best possible 3D visualization there. I mean, modify that so that it looks like it was built by a top-notch agency. […] and then update that in the website and then publish the latest version to the Netlify link."

> "Once I review the 3D visualization that is present in the website, and then you can deploy it to the Netlify."

> "follow 1. Procedural modeling, 2. PBR materials, 3. shadow mapping, 4. GPU instancing, 5. emissive matrials, 6. planar reflections, 7. volumetric light, 8 motion blur, 9. color grading, 10. Any other required process. So follow these steps and implement the best possible realistic 3D scene."

What this means:
- The low-poly café on a square (MT-86) is replaced by a realistic café interior on `/demo`, using all of the techniques above ([demo-cafe.md](demo-cafe.md)).
- It goes to Netlify only after the founder has reviewed it. The founder reviewed it on 2026-12-29: "Publish it".
- Publishing takes everything merged since the 25 October deploy with it, and moves Next.js past its security advisories first (16.4.6, #61).

## D5: MenuOnTV grows into a POS, starting with ordering

2026-12-29

> "now in a new branch lets extend the product. lets scope end to end for making a world class POS."

> "So there can be a QR code at a table or at the reception. If the user is scanning at a reception, then they will have 2 options: one is take away or dining. When the user clicks on dining, then they have to select a table name. If the user is scanning from the table, then ideally it will directly open in the dining room. So here when the user orders something, that gets shown in the KDS, I mean kitchen display system."

> "There can be multiple kitchen display systems or there can be a single kitchen display system, and the ordering food has to be intelligently arranged so that the cook or the cooks who are cooking or preparing the food should know the sequence of what they have to cook next."

> "Where once that is prepared, then the user can select that is being done and then it notifies the customer with the notification. So think of this as a complete automation. Then on the other side, can have a self-altering screen as well, which is the chaos. From where? I mean, from there as well, the user should be able to complete the ordering for takeaway. And once this entire ecosystem is built, then we can work on the inventory management, back office stuff and other POS related modules."

> "You have complete free hand only for this project to implement with top notch quality. The idea is we have to give the best possible user experience and easiest way for the user to set up and implement this particular entire workflow very easily."

What this means:
- MenuOnTV becomes a POS of its own. This replaces PRODUCT.md's "No POS of our own" and lifts D2's "where ordering stops".
- **Built now:** ordering from a table or reception QR, kitchen displays with a cooking order, the guest's ready notification, a self-ordering kiosk for takeaway ("self-altering screen, the chaos" is read as a self-ordering kiosk), and a setup an owner finishes in minutes.
- **Built later, in this order, each with its own PRD:** billing and GST invoices with payments, inventory, the back office (reports, staff, shifts), then the rest.
- The work is on the branch `feature/ordering`. Merging and publishing wait for the founder's review.
  - **Reviewed, 29 December 2026.** The founder said "Merge it" (pull request 63), then "I run it in a server first, once I check, then we can publish to Netlify." They used it, found that they were being signed out (D6), and after the fix said "Yes, publish it". It has been live since 29 December. These were one-time approvals for ordering and that fix, not for anything built since.

Calls HQ made, which the founder can overrule ([the PRD](prd/mt-107-ordering-end-to-end.md) has the details):
- **No separate accept step.** An order goes straight into the kitchen's queue, and the cook's "Start" is the accept. The kitchen can still refuse an order or one dish, so D3's condition for place links holds.
- **D3's 15-minute close now applies only to orders waiting for payment.** An order waiting its turn in a busy kitchen is not a missed order.
- **"Pay first" is off by default,** for the counter too. With it on, an order reaches the kitchen once staff mark it paid.
- **Kitchen displays and kiosks are paired like a TV** (MT-102), so they never sign out.
- **No go-live flag.** Ordering is off for each restaurant until its owner turns it on.
- **Privacy still holds:** no guest accounts, no phone numbers, no tracking. A guest who asks to be notified gives their browser's push address, which is kept with that order only and deleted when the order ends.
- **Web push needs two keys on Netlify,** which only the founder can add. The code is built and stays quiet without them; the guest's open page still rings.

## D6: The owner chooses when a device signs them out

2026-12-29

> "After some time the actual portal is getting signed out. It's taking me back to this page. So please check the root cause and then rectify the issue. Then we can proceed with publishing the code."

The cause: opening a kitchen display or a kiosk ended that browser's session, and a session is shared by every tab. A kiosk always did it, a kitchen display did it by a box ticked in advance, and a screen connected by its code did it without saying so.

What this means:
- Opening a display or a kiosk on this device offers two buttons: stay signed in, or sign out. The page says that signing out covers every tab.
- A screen connected by its code is still signed out, except when it is a tab of the same browser that entered the code. Both screens say so before it happens.

Call HQ made, which the founder can overrule:
- **A kiosk may stay signed in,** so an owner can try it on their own computer. The page warns that guests could then open the account. A kiosk that stays signed in must not be left with guests.

## D7: Counter orders, bills and rush hour

2026-12-29

> "start building counter orders and billing, and also proceed with multiple orders getting placed at once. Like when n number of orders are placed at a given point of time, how we will handle those particular requests. Think from a CTO standpoint and then add all those guardrails and management development, and then proceed with the rest of the development. So scope this end-to-end and then implement this with top-notch quality."

What this means:
- **Rush hour first** ([PRD](prd/mt-107-rush-hour.md)): what happens when many guests order at the same moment, and what the owner can do about it.
- **Counter orders** (MT-111), then **bills by table and payments** (MT-103, MT-113 and the part of MT-112 that has no tax in it) ([PRD](prd/mt-111-counter-and-bills.md)).
- The work is on the branch `feature/counter-billing`. Merging and publishing wait for the founder's review.

Calls HQ made, which the founder can overrule:
- **Bills carry no GST details yet.** D5 says no tax rule is built from memory, and an accountant hasn't answered the questions in [the roadmap](roadmap-pos.md). So the document is called "Bill": no GSTIN, no tax lines, never "tax invoice". Bills made now are kept whole, so tax details can be added to later ones.
- **A bill gets its number when it is paid.** Before that, the counter shows and prints the amount to pay, without a number. So no numbered bill is ever unpaid, edited or thrown away.
- **Bills and payments can't be changed or deleted,** by the app or by a bug: the database refuses. A refund is its own record beside the bill.
- **Bills hold nothing about the guest:** no name and no notes. They stay after their orders are deleted (D3), until the accountant says how long to keep them.
- **We record how a guest paid; we never check it.** No screen says a payment was verified.
- **Staff can take orders, payments and give refunds. Discounts are for owners,** unless an owner lets staff give them.
- **Combo and happy-hour prices are charged everywhere:** the QR menu, the kiosk and the counter.
- **Not for real restaurants yet.** The live site still shows sign-in codes on screen (MT-14), so anyone who knows an owner's email could open their takings. That has to be fixed before billing is published.

## D8: Improve what's there, show it in a film, then build on

2026-12-30

> "Proceed with next. Set of development. But here before proceeding, first check if our UX in the platform is the best. Just evaluate that and if you think we can improve it, then improve and then only proceed with the next development. And also before proceeding, till now whatever that we have built, use your entire creativity and create one demo video."

What this means:
- **A walk of every screen first,** as a new owner, a busy counter, a guest, a cook and a kiosk. What slowed people down was fixed before anything new: Today shows orders and money, sold out is one search away, guests can search and pick Veg only, and the counter's dish search stays in reach.
- **One film** of the whole product, made from the real screens.
- **Then receipt printing** (MT-114), next in [the roadmap](roadmap-pos.md).

## D9: Ease of use first, then a counter that works without internet, built by the specialists

2026-12-31

> "proceed with next set of development"

> "also make sure the current build ux is correct and the easy of use and ui design has to be top priority"

> "you are using the respective agents ri8?? if not then make sure you use them, as they are specialised agent"

What this means:
- **The current build is checked for ease of use first,** by walking every screen as the guest, the cook, the counter and the owner. What gets in the way is fixed before anything new.
- **Then MT-115:** the counter keeps taking orders and payments when the internet drops ([ADR-014](architecture.md)).
- **The roles do their own jobs:** Product writes the PRD, Platform builds, Design owns the screens, and QA checks from the PRD. HQ hands out the work and checks it.
- The work is on `feature/offline-counter`. Merging and publishing wait for the founder.

Calls HQ made, which the founder can overrule:
- **The kitchen gets orders from a cut on paper or by voice.** A kitchen display on the same Wi-Fi can't hear the counter without the internet; that would need a box or an app in the restaurant.
- **A sale made in a cut is kept as it was sold.** The guest has paid and eaten, so a price or a sold-out mark changed later doesn't refuse it.
- **Its bill number comes when the internet is back.** Until then the slip has its own reference, which stays on the bill. Whether GST allows that is question 3 for the accountant.
- **Only an owner can say a payment we couldn't record is sorted out,** because money was taken. Staff can try it again.
- **Not in a cut:** guests ordering from their phones or the kiosk, refunds, and changing an order already sent.

## D10: Finish what can be finished without the founder, for a test in the morning

2027-01-01

> "If there is any other pending development, then let's complete that as well so that in the morning I will test them. Make sure the quality is top-notch. And the UI is the best and having best user-friendliness."

Later that night, with the first pieces under way:

> "keep going until everything is completely done"

What this means:
- **"Everything" is what is left in the POS roadmap and in v0 that doesn't need the founder.** After the first list below: paying by the owner's UPI (MT-93), ready numbers and wait times on the TV and the guest's page (MT-40, MT-41), staff roles and shifts (MT-118), then what v0 still lacks (the rest of MT-29, MT-31, MT-35, MT-36). It isn't the ads and chains work in later phases.
- **The morning's build holds what is finished by then.** The rest carries on after it.
- **Tonight, on local branches only:** sales reports and past orders (MT-117, MT-94), stock and recipes (MT-116), moving an order to another table (the rest of MT-103), the menu-board work that was built and never finished (MT-25, MT-26, MT-28, MT-29, MT-98) and the guided first setup (MT-34).
- **The roadmap said each phase waits until the one before it has been used in a real restaurant.** The founder asked for the next ones now, so they are built now. A real restaurant is still the test that counts.
- **Fewer things, finished.** A piece joins the morning's build only when QA has checked it from its PRD and Design has walked it on a phone. Anything else stays on its own branch and is listed.
- Pushing, merging to `main` and publishing wait for the founder.
- **A paid order the clock ends is completed, never a refund to give.** The old rule (MT-107) said a paid order nobody started was owed back after 6 hours. It was written when every order went through a kitchen display. At a counter without one, nobody taps Start, so every paid order would have asked staff to give the money back. Found while building stock.

Calls HQ made, which the founder can overrule:
- **No seventh tab.** Sales and stock are reached from the pages owners already open.
- **Reports are the restaurant's own numbers, not a tax report.** The accountant's file (part of MT-117) waits for the accountant (MT-112).
- **Stock never stops a sale.** If the numbers are wrong or the stock can't be saved, the order still goes through.
- **Staff roles and shifts (MT-118) come last of the POS work,** with a security review of their own. They change who may do what on every page, so they join a build only when all of it is checked, morning or not.
- **Not started, because each needs the founder:** GST details (MT-112), email codes for the live site (MT-14), reading a menu from a photo and the AI writer (MT-19, MT-27), online payment (MT-97), SMS or WhatsApp (MT-95), charging for Plus (MT-33) and the pilot (MT-37).

## D11 (2 January 2027): publish the whole next version to the live site

The founder: "Publish all the changes to Netlify."

- **This replaces the rule that billing, own UPI, staff roles and demo mode wait for sign-in codes by email or SMS (MT-14).** The founder had been told the evening before that, until then, anyone who knows an owner's email or number can sign in as them on the live site.
- **MT-14 is now the most urgent item.** Until it is done, no real restaurant should use the live site for orders, bills or its own UPI ID.
- **There is no way back to the version before this one** once bills, roles or counter orders are in use: fix forward.
- The live TV fixes of 1 January (#65) were written twice, once for each version. The join keeps this version's own code, which passes the live version's tests except where it differs on purpose.
