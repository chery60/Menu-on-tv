# Architecture

Written 18 October 2026. The product plan is in the [platform plan](platform-plan.md); what guests see is in the [screen design playbook](screen-design.md). The competitor player we took apart is in the [teardown](teardown.md#what-the-shipped-player-taught-us).

## What exists in this repository (P0)

| Surface | Where | Notes |
| --- | --- | --- |
| Home page | `src/app/(marketing)/page.tsx` | Live TV in the hero (the real screen engine), six live layouts, pricing preview, FAQ, early access |
| Live demo | `src/app/(marketing)/demo/page.tsx` | `/demo`: the sample café in 3D, with an owner's phone that changes its TV (`src/components/demo`, `src/features/cafe`, docs/demo-cafe.md) |
| Demo screen | `src/app/screen/[id]/page.tsx` | `/screen/demo` runs the sample café full screen, with a way back to the site when the pointer moves. Query: `layout`, `theme`, `lang=hi` |
| Screen engine | `src/features/screen` | Menu model types, the wall-clock loop (`loop.ts`, tested), themes with a contrast test, layouts and the player |
| Early access | `POST /api/waitlist` | zod validation, honeypot, rate limit, de-duplication, JSON file store |
| Agent and search files | `/llms.txt`, `/index.md`, `/sitemap.xml`, `/robots.txt`, JSON-LD | Generated from `src/content/site-content.ts` |
| Tracker | `/tracker`, `/api/tracker/*` | Ported from the Fundraise tracker; Basic Auth in production; data in `data/tracker.json` |
| TV player (live) | `/s/<token>` | A TV's own link: plays its screen's bundle with live updates, offline cache, clock correction and a daily reload that waits for the server |
| Pairing | `/pair` | The TV shows a 6-character code and a QR; the owner enters it in the console |
| Owner sign-in | `/sign-in` | A mobile number or email, then a 6-digit code. Signing in the first time makes the account. See [accounts and the menu editor](accounts-and-menu.md) |
| Owner app | `/studio`, `/studio/menu`, `/studio/restaurant`, `/studio/setup` | Restaurant accounts with owner and staff roles. Today (sold out, TVs, first-screen checklist), the phone-first menu editor with photos and a live preview, and the restaurant's details and people |
| Dish photos | `GET /api/photos/<id>` | Shrunk on the phone, checked by their bytes, cached forever; TVs keep them offline |
| Screen APIs | `/api/s/<token>/bundle`, `/events`, `/beat`; `/api/pairing/start`, `/api/pairing/<code>` | Versioned bundle with ETag, server-sent events, heartbeat with server time, pairing |
| Ordering, guests | `/t/<link>`, `/o/<secret>`, `/kiosk/<token>`; `/api/t/*`, `/api/o/*`, `/api/kiosk/*` | The menu from a table's or the reception's QR code, or a kiosk; the cart; and one order followed live (MT-107). The routes and what they answer are listed in `src/features/orders/contract.ts` |
| Ordering, kitchen | `/k/<token>`; `/api/kitchen/<token>/board`, `/events`, `/moves` | A kitchen display: tickets in cooking order, by station. Asking for its board or its events says it is on, and guests can order only while one is |
| Ordering, owner | `/studio/orders` | Setup, QR cards, devices and today's orders. Rules are pure functions in `src/features/orders`; the loaders are in `studio.ts` |
| Hosting and storage | `netlify.toml`, `netlify/database/migrations`, `src/lib/document-store.ts` | Netlify, with data in Netlify Database (Postgres) and dish photos in Netlify Blobs; JSON files in `data/` locally (ADR-009) |

The rest of this document is the design for v0 onwards; the player section marks what is built.

## System overview

```
 Owner's phone                      MenuOnTV cloud                            Restaurant TV
 ─────────────                      ───────────────                            ─────────────
 Owner app (web app) ──Server Actions──▶ Next.js app (Node, Fluid compute)
   menu editor                          ├─ Postgres: restaurants, menus, screens,
   photo import ──────── AI gateway ────┤   promos, play log, plans, (v2) ads
   quick actions                        ├─ Blob storage: dish photos, promo media
   promos, screens                      ├─ Screen bundle API  /api/s/<token>/bundle ◀── Player (/s/<token>)
                                        │    (JSON + ETag, public menu data only)        wall-clock loop
 WhatsApp (v1) ──── webhook ───────────▶├─ Push channel  /api/s/<token>/events  ───────▶ live updates (SSE)
                                        ├─ Heartbeat + play log  /api/s/<token>/beat ◀── every 60 s, batched
 Advertiser (v2) ── booking, payment ──▶├─ Razorpay: subscriptions, ad payments, payouts
                                        └─ Jobs: offline alerts, daily summaries, payouts
```

## The player

The player is the part competitors get wrong (every vendor warns about TV browsers), so it gets the strictest rules.

- **A link is a screen.** `/s/<token>` where the token is 32 random bytes, stored only as a hash. Rotating the token from the phone kills the old link. A 6-character pairing code and a QR are the second path, for TVs where typing a long link is painful.
- **Wall-clock loop.** `slideAt(slides, Date.now())` decides what's on screen. Two TVs in one shop agree without talking, and a reload lands on the right slide.
- **Bundle, then play.** The player fetches one JSON bundle (menu, promos, approved ads, layout, theme, dayparts, version) and plays it. Updates swap the bundle between slides, never mid-slide.
- **Offline first.** A service worker caches the player shell, the last bundle and its media. With no network the TV keeps playing; a small dot in the corner tells staff.
- **Updates in seconds.** Server-sent events push "version changed". A 60-second heartbeat poll is the safety net for sockets that drop silently on cheap TVs.
- **Light.** Under 100 KB of JavaScript, motion in CSS only, no client router. Built (ADR-005): `/s/<token>` is a route handler that answers plain HTML loading `/player/player.js` (11.8 KB gzipped) and `/player/player.css`; the owner app and the site's demo keep the same components inside Next.js.
- **Self-care.** Daily reload at 4 am, a few pixels of drift each minute against burn-in, wake lock where the browser allows it.

### Built and measured (18 October 2026)

An end-to-end run in Chrome against a production build (`next start`), three TVs and the owner console:

| Check | Result |
| --- | --- |
| TV pairs from a 6-character code | Playing 2.0 seconds after the owner entered the code |
| "Sold out" reaches every TV | 2.3 and 9.3 seconds: the stream announces within about 3 seconds, then each TV waits for its next slide |
| A TV whose clock runs 90 seconds fast | In step with the others after its first heartbeat (6 of 6 samples agree) |
| Reload with no network | Keeps playing the last menu from the service worker; a staff-only dot shows it is offline |
| Disconnect a TV, or make it a new link | The old link shows "connect again" within 1.5 to 2.5 seconds |
| JavaScript a TV downloads | 139 KB gzipped (463 KB unpacked), 7 files, on 18 October. Since 20 October: one file, 12 KB over the wire (ADR-005) |

Two findings from the run changed the code: rate limits on screen routes count each TV link, not each address, because a restaurant's TVs share one router; and a TV restoring a saved pairing code checks it with the server before showing it.

## Data model (v0)

| Table | Key fields |
| --- | --- |
| `restaurants` | id, name, city, plan, created_at |
| `outlets` | id, restaurant_id, name, address, timezone |
| `members` | id, restaurant_id, phone, email, role (owner, staff) |
| `menus` | id, restaurant_id, version, updated_at |
| `categories` | id, menu_id, name, name_hi, daypart (from, to, days; null for always), sort |
| `items` | id, category_id, name, name_hi, description, price_paise, diet, badges[], kcal, allergens[], photo_key, available, sort |
| `item_overrides` (v1) | item_id, outlet_id, price_paise, available |
| `promos` | id, restaurant_id, kind, label, headline, line, price_paise, was_price_paise, media_key, qr_url, starts_at, ends_at |
| `screens` | id, outlet_id, token_hash, pairing_code, layout, theme, bilingual, dayparts, last_seen_at, last_version |
| `play_log` | screen_id, hour, slide_ref, plays (aggregated hourly) |
| `orders` (built, ADR-010) | id, restaurant_id, secret_hash, business_day, number, placed_at, ended_at, tick_at, push, body |
| `device_checkins` (built, ADR-010) | device_id, restaurant_id, seen_at |
| `bills` (built, ADR-012) | id, restaurant_id, number, business_day, key, created_at, body |
| `bill_payments` (built, ADR-012) | id, restaurant_id, bill_id, kind, method, paise, business_day, key, at |
| `subscriptions` | restaurant_id, plan, screens, razorpay_subscription_id, status |
| v2: `advertisers`, `campaigns`, `bookings`, `approvals`, `ledger_entries`, `payouts` | |

Prices are integers in paise. Every query is scoped to a restaurant through one helper, and a test proves one restaurant can't read another's rows.

## AI

- **Menu from a photo (built, MT-19):** Claude (`claude-opus-5-5`) is called with the Anthropic SDK and returns structured JSON, validated by zod, that lists the fields it was unsure of. Those fields are highlighted for the owner. Nothing reaches a screen without approval. It calls Anthropic directly for now; moving it behind an AI gateway later changes only `photo-reader.ts`. See docs/accounts-and-menu.md.
- **Promo writer and translations:** drafts within each slide's character limits. The model never writes numbers: prices and discounts come from the menu and the owner (ADR-003).
- **Evals:** a golden set of 30 real menu photos (handwritten, flex-printed, laminated, glare) with expected items and prices. The model can't change without passing it.
- **No training on restaurant data**, and no guest data exists to train on.

## Decisions

### ADR-001: A screen is a link, with pairing as a fallback
- **Context:** typing with a TV remote is slow; vendors use a 6-character code plus QR (observed in ScreenCloud's player).
- **Decision:** every screen has an unguessable link that works on its own; the code and QR are a second path.
- **Consequences:** the link is a capability, so it must be long, hashed at rest, rotatable and rate-limited. It only ever exposes public menu data.
- **Pairing without stored secrets:** the TV keeps its own secret and we keep only its hash. Entering the code records which screen it belongs to; the TV's link is created at the moment the TV collects it with its secret, so no token is ever stored, even briefly. Each TV has its own link, so rotating one never breaks another.

### ADR-002: The loop runs on the wall clock
- **Decision:** slide position is a pure function of the time and the loop. Tested in `src/features/screen/loop.test.ts`.
- **Consequences:** multi-TV shops stay in sync for free; synced video walls (v3) need no extra protocol. TVs with a badly wrong clock drift; the heartbeat returns server time so the player can correct.

### ADR-003: The menu is data; AI proposes, people approve
- **Decision:** structured items with prices in paise, diet marks, calories and allergens; AI outputs pass through the same zod schema and an approval step.
- **Consequences:** FSSAI mode, languages, POS sync and lift reports are possible. AI can't invent a price.

### ADR-004: Push plus poll for updates
- **Decision:** SSE for "version changed", plus a 60-second heartbeat that returns the current version.
- **Consequences:** updates in seconds when the socket is healthy, within a minute when it isn't, and the heartbeat doubles as screen health.
- **Limits:** bundle, events and heartbeat are rate-limited per TV link, with a high per-address ceiling only to slow anyone guessing links. Per-address limits alone starved TVs behind one router in testing.
- **Ready numbers (1 January 2027, MT-40):** the same stream has a second event, `pickup`, for screens that show ready numbers: numbers, times and one wait, on every connect and whenever they change. It is outside the bundle's version, so a ready number never reloads the menu, and an older player ignores it. The TV takes numbers down by its own clock. Numbers staff type live in the `screens` document, which each check reads anyway.
- **What a check costs (every 2 seconds per TV):** four document reads. A TV that shows ready numbers adds one read of the restaurant's open orders, because orders have a table of their own; typed numbers need none. When five or more orders are cooking it also reads the settings, and every 10 seconds the last 60 orders handed over. TVs whose checks fall within the same second on the same server share these. On separate servers, and we don't know how Netlify spreads them, each TV pays for its own.
- **Measured:** five TVs checking together, one server, 6,000 orders, Postgres on the same machine with no network between: 20 reads and 2.2 ms with ready numbers off, 21 and 2.1 ms with them on, 22.2 and 3.1 ms with 30 orders open. The open orders were 34 KB and the finished ones 67 KB, 0.9 ms each. Over a network the number of round trips matters more than these times.

### ADR-005: The production player is a separate small bundle
- **Context:** ScreenCloud's web player ships about 1 MB of JavaScript (observed); weak TV browsers struggle.
- **Decision:** v0 builds the player as a standalone module (no framework router, CSS motion), served from `/s/<token>` with its own service worker. The React prototype in this repo is the reference for layouts and behaviour.
- **Consequences:** two render paths for layouts until the owner app's preview reuses the player module in an iframe.
- **Measured:** the Next.js-based player shipped 139 KB gzipped (463 KB unpacked): React DOM 72 KB and the Next.js runtime 45 KB of it, our code 9 KB, so no trimming inside Next.js could reach 100 KB.
- **Built (20 October 2026):** `scripts/build-player.mjs` (`npm run player`, run before `dev` and `build`) compiles `src/player/main.tsx` with Vite, Preact standing in for React, into `public/player/player.js` (11.8 KB gzipped) and `player.css` (3.6 KB: the brand fonts from `public/fonts`, a small reset and `src/features/screen/screen.css`). It renders the same `LivePlayer` and `ScreenStage` the owner app previews, so there is still one render path, and the build fails over 100 KB. `/s/<token>` is a route handler (`src/app/s/[token]/route.ts`, HTML from `src/features/screens/player-page.ts`). The service worker fetches the player network first and fonts cache first, and plays its last copy on a server error. Checked on a production build: pairing lands on the player, sold out reached the TV in 7.7 s, an offline reload kept playing, and a disconnected link showed "connect again" in about 5 s.

### ADR-006: Ads only with owner approval, capped
- **Decision:** the loop gives local ads at most one slot in three (`AD_SLOT_EVERY` in `loop.ts`), after the owner's promos, and never in the menu zone during ordering. Every ad needs the owner's approval.
- **Consequences:** less inventory than ad-funded TV, but owners trust it, which is the point.

### ADR-007: India-first billing
- **Decision:** Razorpay subscriptions per screen with GST invoices; Razorpay payouts for ad revenue share (v2); Stripe when we go abroad.

### ADR-008: JSON files in P0, Postgres from v0
- **Decision:** the tracker and early-access list use the JSON file store from the Fundraise project (atomic writes, per-file queue). v0 moves product data to Postgres from the hosting provider's marketplace.
- **Consequences:** on serverless hosts the JSON files live in `/tmp` and are temporary; fine for P0, not for customers.
- **Update, 20 October 2026:** superseded for hosting by ADR-009. The same documents now live in Postgres on Netlify; splitting hot data (screens, sessions) into real tables is still the v0 step.

### ADR-009: Netlify for hosting, Postgres and photos (stack confirmed 20 October 2026)
- **Context:** Charan chose Netlify for the first deploy, with the code on GitHub. Netlify runs Next.js 16 through its OpenNext adapter, and functions stop after 60 seconds and can only write to `/tmp`.
- **Decision:**
  - **Hosting:** Netlify, building `npm run build` with Node 22 (`netlify.toml`). The adapter is installed by Netlify on each build and stays unpinned.
  - **Data:** Netlify Database (Postgres). Every JSON document (accounts, menus, screens, tracker, waitlist) is one row in `documents` (`netlify/database/migrations`). Writers take the row with `SELECT … FOR UPDATE`, and one server instance queues its own writes, so no change is lost (`src/lib/document-store.ts`). Locally and in tests the same repositories use the JSON files; the switch is whether `NETLIFY_DB_URL` is set.
  - **Dish photos:** Netlify Blobs, store `photos`, one blob per photo under a random key, written once (`BlobPhotoStore` in `src/features/menu/photos.ts`); the photo folder locally.
  - **Live updates:** TV streams close after 50 seconds, under the 60-second limit, and the TV reconnects a second later; the 60-second heartbeat still backs them up (ADR-004).
  - **Still to open (MT-14):** Resend for email codes and Twilio for +91 text codes (until then a test site may set `SIGN_IN_CODES_ON_SCREEN=true`, which lets anyone sign in as anyone), Razorpay (v1), WhatsApp Business (v1), and an Anthropic key for menu photos (MT-19).
- **Consequences:** one place to deploy, data and photos survive deploys, and a deploy preview gets its own copy of the database. Netlify Database needs a credit-based Netlify plan. Each TV holds one function open about 50 seconds a minute and its stream reads the documents every 3 seconds; fine for a pilot of tens of TVs, and the pub/sub channel in ADR-004 replaces it before hundreds.

### ADR-010: Orders get a table; ordering settings stay a document (29 December 2026)
- **Context:** every restaurant's data so far is one JSON document per kind, and each write takes the whole document (ADR-009). Orders are written by many guests and several displays at once, so they would queue behind each other across every restaurant. D3 asks for a table.
- **Decision:**
  - **Orders** are rows in `orders`: the order is the `body` JSON, and the columns are only what we look it up by. `OrdersRepository` has a Postgres version and a JSON-file version (`data/orders.json`, for local work), and one set of tests runs against both.
  - **Placing** takes a lock per restaurant (`pg_advisory_xact_lock`), then finds a repeat by the hash of the guest's secret, checks the caps (orders waiting, and orders placed from the same table, reception or kiosk in the last 10 minutes, cancelled ones included), takes the next number and inserts, all in one transaction. A unique key on restaurant, ordering day and number backs it up. **Moves** lock only their own rows, always in id order, so two stations finishing together make the order Ready exactly once and never deadlock.
  - **The clock is a function** (`tick` in `lifecycle.ts`): unpaid Pay first orders close after 15 minutes, Ready ones complete after 45 minutes, anything else unfinished ends after 6 hours (completed if it was paid, since 1 January 2027, otherwise closed), and names and notes go before 24 hours. Every read applies it, so nobody sees an order that should be over. An order takes its number from the day it is placed and counts in the day it ends; a refund still owed stays listed whatever the day. A sweep saves the result and deletes orders after 30 days; every hour it clears everything due, for all restaurants (`netlify/functions/sweep-orders.ts`), and each order write clears a first batch.
  - **Settings, places, stations and devices** are one document, `ordering`, because only owners change them, and rarely. Place links are kept as they are so a card can be reprinted (D3); device tokens are kept only as hashes.
  - **Check-ins** ("this display is on") have a table of their own beside the orders, so a display's heartbeat never rewrites the settings.
  - **A dish's station** is worked out when a board is read, from its category and today's settings. Removing a station can't strand a dish.
  - **Ready alerts** use web push (the `web-push` package) with keys from the environment, and only to the push services of Chrome, Firefox, Safari and Edge. The browser's address sits with its order and goes when the order ends.
- **Consequences:** across server instances, restaurants don't wait for each other. Within one instance, ADR-011 says how their writes take turns. Each open guest page and display holds a stream that reads every 3 seconds, as TVs do, so the pub/sub channel in ADR-004 comes sooner. On a network that drops streams, a display still asks for its board every 25 seconds.

### ADR-011: Rush hour is a line per restaurant, with limits (29 December 2026)
- **Context:** when many guests order at once, every write waits for the restaurant's lock, and each waiting write held a database connection. Sixty orders at one restaurant used all ten connections, so reads and every other restaurant waited too. See the [rush hour PRD](prd/mt-107-rush-hour.md) for the measurements.
- **Decision:**
  - **Lanes** (`src/lib/lanes.ts`): in each server, one write at a time per restaurant, at most 6 restaurants writing at once, and at most 100 writes waiting per restaurant. Waiting costs memory, not a connection, and four connections are always left for reads. Across servers, ADR-010's lock still decides.
  - **Giving up:** a write waits 4 seconds for a lock and runs for 8 at most. Then nothing is saved and it answers "busy" (503 with `Retry-After`). Phones and kiosks try again by themselves with the same secret, so a retry never makes a second order.
  - **Shared reads:** a guest's live page asks every 3 seconds. Pages of the same restaurant share one read for a second.
  - **The owner's limit** on orders waiting is checked under the lock, so it holds however many guests press at once. Staff at the counter are never held to it.
- **Consequences and limits:** orders for one restaurant are made one after another, a few milliseconds each. That is plenty for a restaurant, and not for a stadium. If the host runs one request per server instance, lanes do nothing and the lock and its 4 seconds are what protect the database. We haven't confirmed how Netlify pools connections across instances, so the total number of instances times ten is a ceiling to watch. Accounts and menus are still one document each (ADR-008), and that slows down first with hundreds of restaurants.

### ADR-012: Bills are written once, beside the orders (29 December 2026)
- **Context:** a table's bill covers several orders, two people may take its money at once, and money records must outlive the orders they came from. D7 has the product side.
- **Decision:**
  - **Two tables, only added to:** `bills` and `bill_payments`. A trigger refuses to change, delete or empty them. A mistake is put right with a refund, which is a row of its own on the day it was given.
  - **A bill is a copy**, not a link: the restaurant's details, dishes, prices and discount as they were. It keeps order numbers, no guest name and no note.
  - **One step** (`settle` in the repository): take the restaurant's lock, look for the same key, lock the chosen orders and the table's other unpaid ones, check the total, number the bill, write it with its payments and mark the orders paid. Holding the restaurant's lock means no new round comes in meanwhile and numbers have no gaps. The rules are one pure function (`settle.ts`) that both kinds of storage run.
  - **Every way to pay goes through it,** the kitchen display's "Mark paid" too. `applyMove` can't touch money.
  - **A discount is shared over the orders to the paise,** so what an order still owes back is what the guest really paid for it. Orders marked paid before there were bills keep the older rule and get no bill.
- **Consequences:** a database user who owns the tables can still remove the triggers; they stop bugs and slips, not an attacker. **Don't publish a version from before this one once counter orders or bills exist:** the older code refuses an order from the counter and drops the discount and method from an order it saves, so put a mistake right with a new version instead. Tax fields can be added to new bills without touching old ones. One restaurant with two tills makes one series of numbers; whether that is right for GST is question 3 in the roadmap.

### ADR-013: Receipts are drawn in the browser and sent as a picture (30 December 2026)
- **Context:** restaurants already have small receipt printers. A web page can reach one through Web Serial (Bluetooth) or WebUSB in Chrome and Edge. Printers' own letters have no ₹ and no Hindi, and their character tables differ by brand. See the [printing PRD](prd/mt-114-receipt-printing.md).
- **Decision:**
  - **No helper app and no new package.** `src/features/orders/print`: rows (`slip.ts`), a canvas (`draw.ts`), then ESC/POS bytes (`escpos.ts`): reset, the picture in bands of 24 rows, feed and cut. A bill on screen is made from the same rows.
  - **Opened for each slip, closed after** (`transport.ts`). A held connection breaks when a tablet sleeps, and would lock out another tab.
  - **The device remembers, the server doesn't:** the kind of printer, the paper and which dishes are on paper sit in `localStorage`. A Web Lock covers looking, printing and noting down, so two tabs print a dish once.
  - **A failure stops there:** it is shown until someone acts, and only a new order tries the printer again. Orders never wait for it.
- **Consequences:** iPhones, iPads, Safari, Firefox and USB on Windows can't connect, and use the browser's print window. Two devices with a printer each keep their own lists. **Untested without hardware:** whether a Bluetooth printer is still allowed after Chrome restarts (if not, the page asks to connect again), which printers answer about paper, and how fast cheap ones take a picture.

### ADR-014: The counter keeps selling without internet (31 December 2026)
- **Context:** cuts of a few minutes to an hour are normal. A counter that stops with them can't replace a POS (MT-115). Two devices may be cut off at once, a reply can be lost after the server saved it, and money must never be recorded twice or dropped in silence.
- **Decision:**
  - **One page for a cut:** `/studio/offline`, static and without data, built from the counter's own components with actions that write to the device. There is no second mode hidden in every page.
  - **A service worker for the owner app** (`public/counter-sw.js`, scope `/studio`). It handles two things: a page load that gets no answer in 10 seconds is sent to `/studio/offline`, and `/_next/static/` files come from its cache when they are there. It never answers `/order-sw.js`, which pages ask to learn whether they are online, and it leaves server errors alone. The online pages fill its cache: they fetch the offline page, refuse a redirected answer, store every file it needs, store the page last, then drop what is no longer named. A file in `public/` doesn't change between versions, so the worker can't be the one to notice a new version.
  - **A page that breaks** ends in one place, `src/app/global-error.tsx`. A refresh whose answer stops halfway throws while React renders it, and so does a bug. Without internet an owner page goes to `/studio/offline`. With it a page loads itself again, once in five minutes, and then stops at a message with a button (`after-failure.ts`).
  - **What the device knows** (`GET /api/studio/offline`, with a version so an unchanged answer is a 304): the restaurant's id and time zone, the whole menu and promos (the page works out what is served and its price with the same functions as the server), tables, unpaid orders with their dishes and prices but no guest's name (a guest's note only on a Pay first order the kitchen hasn't had, for its ticket: it can be an allergy), each with the hash of its secret so an order that is also kept on the device is listed once, bill details, and whether this person may give a discount. Kept in `localStorage`, refreshed while an owner page is on screen, and removed when this browser signs out.
  - **What the device keeps to send,** one `localStorage` key for each sale so two tabs can't overwrite each other, written and read back before the page says it is saved, with `navigator.storage.persist()` asked for. Two kinds, each with its own key made once: an **order** (its secret) and a **payment** (its key, naming orders by the server's id or by an offline order's secret). Each has a reference to say and print: three letters for the device and a number, `KTP-2`. The letters are random and only for people; the secret and the key identify a sale.
  - **A half-taken order** is kept in `sessionStorage` as it is typed, so it survives a reload and comes along to the page for a cut and back.
  - **The clock:** the device notes how far its clock is from ours each time it reaches us, and uses that for happy-hour prices and sale times.
  - **Sent exactly as it was made.** When an order or a payment from the live page gets no answer and the internet is gone, what was sent is kept with the same secret or key and can't be edited, so finding it on the server later always means the same thing.
  - **A payment from the live page is noted on the device before it goes out,** as a hanging line takes up to 14 seconds to give up and the page may be closed in that time. The note goes when an answer comes. The page holds a Web Lock while it waits, and the browser releases it with the page: a note without its lock becomes a kept payment that was already tried, and is sent with the same key. Without room to keep it, it is sent straight from its note and settled there; a refusal is then held in that tab's memory only, so after a reload the server is asked once more and says the same. A half-taken order has its draft for this, which has no time limit while the order may have been sent.
  - **Sending is a route, not a Server Action** (`POST /api/studio/offline`, one sale at a time, versioned, `gate('offline.sell')`, same origin only, restaurant id checked against the session). An action's id changes with each version, so a page from before a deploy couldn't send its sales. One tab sends at a time (a Web Lock). Orders go before the payments that name them.
  - **The server records an offline order as it was sold.** It doesn't reprice or refuse for sold out, hours or a hidden dish. It adds the total up itself, notes when a price differs from the menu's, and gives the order its number on the day it was sold. The time is corrected by the difference between the device's clock and ours, never in the future and at most 7 days back. Pay first is off for it: staff were there. That goes for one we already had too, when its reply was lost: still waiting for payment, or closed unpaid by the clock, it becomes an ordinary order, so it doesn't drop out of sight.
  - **Told or not:** each order says whether the kitchen was told (a ticket went to the printer, or staff said so). Told orders arrive as served. Others arrive on the kitchen display as new, unless they are more than 2 hours old: nobody is waiting for that food. An order the server already had keeps its state, unless the kitchen was told and nobody has started it: then it arrives as served too, so it isn't cooked twice. A payment says the same for a Pay first order from before the cut, which the kitchen gets only once it is paid.
  - **An unpaid order from an earlier day** counts as finished when it arrives, so it stays under what is still to pay. One the kitchen still has to make (sold at 3:55 am, sent at 4:10) rings first, like any other.
  - **A payment** is settled by the same `settle` step, on the day it was taken. The table's other rounds are left out of it. A discount still needs the permission. An order the clock closed still takes it, whether it was paid before or after it closed, and stops being closed: in a cut nobody at the counter can see that it closed.
  - **Cancelling on the device** is only for an unpaid order that was never sent. It is still sent, as cancelled, so there is a trace.
  - **What the server refuses is never dropped:** already paid, cancelled, amount changed, no permission. It stays on the device under "Needs a look" with what was taken and why, until someone tries it again, or an owner says it is sorted out, twice.
  - **The owner can see what was odd.** Staff can choose the price and the time of an offline sale, so we keep what the owner needs to notice it: that a dish's name or price isn't the menu's when the sale reaches us, that a deal wasn't on when it was sold, and when it reached us. We keep no earlier menus, so an honest sale is marked too if the owner changed that price before it was sent, and the notice says "now". Both are on the order and the bill. A discount from staff without the permission is never let through by an owner merely signing in: the owner taps "Try again". An owner's own discount waits for an owner too if staff are signed in when it is sent, because the server can't take the device's word for who gave it.
  - **The reference stays** on the order and the bill (optional fields in the stored JSON, so no migration) to match the paper. An order the live page had placed keeps it too (`paperRef`), and is a live order in every other way: its state, times, day and prices stay. A bill the live page had already made when its reply was lost can't be changed, so there the reference is kept on the order's payment, and goes with the order after 30 days.
- **Consequences:** the device holds unsent money records: clearing the browser's data in a cut loses them, and the page says so. A bill made in a cut has no number until it is sent, and numbers follow the order of sending, not of selling (question 3 for the accountant). Two devices don't see each other's sales in a cut, so the same table can be paid on both; the second one lands in "Needs a look". Service workers need https or localhost. Safari deletes a site's stored data after seven days of use without a tap on that site ([WebKit](https://webkit.org/tracking-prevention/)), so a sale has to be sent within a week there; an app added to the Home Screen is exempt but keeps its own, separate data.

### ADR-015: Sales reports add up bills, never orders (1 January 2027)
- **Context:** orders are deleted after 30 days (D3) and a report must agree with the Bills page to the rupee (MT-117).
- **Decision:**
  - **One source:** `bills` and `bill_payments`, by their `business_day`. One pure function adds them up for both kinds of storage, and takings come from `takingsOf`, the function the Bills page uses.
  - **New bills carry more:** each line's dish and category, and for each order where it came from, when it was placed and its share of the bill. They are optional fields in the bill's JSON, so no bill already made is touched and no table changes. A bill from before says so in the report instead of being guessed at.
  - **Days:** a sale counts on its bill's day, a refund on the day the money went back, and a payment taken without internet on the day it was taken, as the Bills page has it.
- **Consequences:** an order marked paid before there were bills isn't in any report. Totals for a past day can change when a sale made without internet reaches us late.

### ADR-016: Stock is a record of movements, worked out from what was made (1 January 2027)
- **Context:** the same dish can be started, undone, changed, sent twice, cancelled after cooking or sold without internet and never seen by a kitchen display. Taking stock off at each tap would count some of those twice (MT-116).
- **Decision:**
  - **Ingredients and recipes are a document** per restaurant, like the ordering settings. Amounts are whole grams, millilitres or pieces, never decimals.
  - **Movements are a table that is only added to:** made, bought, wasted and counted, with who did it. A level for each ingredient is kept beside it and changed in the same step.
  - **Orders are compared, not counted by taps.** For each order line, the portions made (started or done, or on an order that was paid or completed and not unavailable) are compared with the portions already taken, and only the difference is written, one restaurant at a time. Doing it again changes nothing. Putting portions back returns exactly what they took, even if the recipe has changed since. Once an order is cancelled, or closed unpaid, only the dishes the kitchen had started stay taken. A paid order is never closed by the clock, it completes, so what it took stays taken.
  - **It runs after the order is saved, never inside it.** An error is logged and the sale goes on. The same comparison runs over recent orders when the Stock page opens and in the hourly clean-up, so a missed one is caught.
  - **A count settles everything made before it.** The time that matters is when the dish was started, or else paid for or sold. If its ingredient was counted after that, the movement is written down but the level doesn't change, and neither does putting it back.
  - **A recipe counts from when it was saved.** Dishes made before that take nothing. Test orders take nothing.
- **Consequences:** a level can go below zero, which means a purchase wasn't entered; the page says so and asks for a count. Stock can lag an order by a moment.

### ADR-017: Jobs, a shared counter and PINs (1 January 2027)
- **Context:** once money passes through the counter, an owner needs to give each person only what their job needs, on a tablet several people share (MT-118). Today there are two roles, every action checks one of two lists, and `EVERYONE` means "all roles", so a new role would silently get every staff right.
- **Decision:**
  - **One table in code** (`permissions.ts`) from what can be done to who may do it. Every action, page and route asks it by name, split by move and edit type where one action does several things. What isn't in the table is refused, and a test lists the app's actions, pages and routes itself, so a new one without a line fails.
  - **A new job is stored beside the role, not in it.** Someone with one is kept as `role: "staff"` with an optional `job` of manager, cashier or kitchen, and one function says what they are. An older version of the app can still read the file and sign everybody in; it treats them as staff. That is the way back, and it gives a cashier staff rights until the newer version returns, so going back is for an emergency. **It only works if that older version keeps fields it doesn't know.** Versions before 1 January 2027 drop them and write the file back, which would erase every job and name for good. So a version whose accounts schemas keep unknown fields goes live first, before any job is saved, and we never go back past it. (Found by the security review of slice 1.) **Nor may a fixed list get a new value where an older version reads the same file:** it refuses the whole file, so nobody could sign in or take orders. A job sits beside the role, and shared counters get a list of their own beside `devices`, not a new kind of device. The version live since 29 December already breaks this rule for us: it refuses an order taken at the counter, so once a version with counter orders is live and used, a fault is fixed forward, never by putting that version back. **A fact about a value is stored with the value it's about:** an older version keeps what it doesn't know when it changes the UPI ID, so a bare "checked" inside `upi` would then vouch for an ID nobody checked.
  - **The counter is a device with its own key,** made and kept like a kitchen display's: random, in a cookie scripts can't read, stored only as a hash. By itself it can do nothing. Setting it up ends the owner's session in that browser.
  - **Who is in is kept on the server,** tied to that device, and ends after 15 minutes without a tap, on Switch, or when the person is removed. Every request reads the person's job again, so a change counts at once. An owner's PIN gives a manager's rights there. `currentAccess` in `session.ts` is the one place that decides it, and the counter comes before a session: else someone who once signed in on that browser would stay in whatever Switch says. Only an action counts as a tap, since pages and the offline copy are read again by themselves. With nobody in, the answer is 401 with its own words, so a device keeps its sales.
  - **Someone "only at the counter" is a user without a number or an email,** so no sign-in can ever find them and they can't be an owner. They are only added with a name nobody there has yet, because the lock shows nothing else. Two people can still be given the same name later.
  - **PINs are four digits, so the limits are the protection,** not the hash. They are stored with a slow, salted hash (scrypt), tries are counted on the server before the PIN is checked, for each person and each device, and an answer never says which was wrong. A PIN is never logged, sent to a browser after the one time an owner sees a new one, or kept on a device.
  - **How the tries are counted:** each one is counted, and locks if it is one too many, in one locked write before it is checked. So however many servers check at once, no more than five for a person and twenty for a counter ever are. A right one takes its own try back. Every lock allows five more tries and is longer than the one before, for 5, 10, 20, 40 and then 60 minutes. Only a day without one starts that over, not a right PIN. That is about 135 guesses a day at one person, out of 9,990.
  - **PINs, tries and who is in are a document of their own** (`src/features/counter/`), never in the accounts file or the setup, so no hash can come along with the team. A PIN belongs to the day someone joined: removed and added again, they need a new one. A new PIN has a new id, and whoever is in with another one is out.
  - **Coming in and going out are routes, not Server Actions.** An action that sets a cookie makes Next read the page again, and what is on it under the lock would go.
  - **Without internet nobody can be checked,** so a sale names the person who was picked and carries only what both that person and the last one checked may do. The server checks each sale against that when it arrives, never against who sends it. A discount goes by rules of its own (below).
  - **Who did it is a copy** of the person's id and name on the record itself, as bills do for everything else (`DoneBy` in `done-by.ts`: a person, a kitchen display, the guest or the clock). Someone without a name yet is kept by id with no name, so a phone number is never copied. A record without it reads "Not recorded". It is loaded beside a bill, never in it, and only for someone who may see it (`bills.who`), so nothing that is printed or sent to a guest can carry it.
  - **Payments and refunds keep it in a column of their own,** `bill_payments.done_by`: a bill never changes and its orders go after 30 days, so nowhere else could say who gave money back. **The migration runs before the new version serves anyone.** The version before works with the column there: it names its columns, so what it takes reads "Not recorded". A saved order keeps what a version doesn't know, as the accounts file does.
  - **A sale made without internet is sent with the user ids of who made it and who cancelled it,** beside the sale and never in it. The server takes the name from its own list of the restaurant's people when the sale arrives. Not one of them, or removed by then: it reads "Not recorded". It is never refused for it and never put under whoever sends it instead. The id is the device's word, so we check that the person is on this restaurant's team. **A payment in someone else's name than whoever sends it is confirmed only when our own record shows they were in** when the internet dropped (the same record as for a discount, next point). Else the name keeps `sentBy`, who sent it, and the bill and the shift say "Ravi, not confirmed". A cancellation sent for someone else always says so: only payments are in that record. On someone's own sign-in there is no such record, and stopping a counter drops its own. The name on an order is taken as it comes. A 403 for someone's job carries the code `not-allowed`, so the device can tell it from another restaurant's sale.
  - **A discount from a cut needs more than a name from the device,** because a tampered tablet can name anyone. On someone's own sign-in two rights are needed, by our own list: whoever made it and whoever sends it must both have `bills.discount`. At a shared counter who sends it doesn't matter. What counts is our own record: on the first contact after a cut, before anyone can come in or go out, the tablet says which payments it has and what came off each, and we write down who was in with a PIN by our book (`lastInWhenCut`): a discount for a week, any other payment for a day. It must be the person the sale names, for the same amount off, and not picked by name. The time in the sale is never used. **A discount is never taken on the sender's word alone:** one that names nobody on our own list, or someone who takes no payments, needs a look on any device, also when it waited from before we kept names. Whatever the record can't show goes to "Needs a look", even while the owner lets cashiers and staff give discounts: that switch widens who may give one, never what shows who did. A counter that asks us while it is locked had internet then, so that ends the visit: nobody can put a discount in someone's name hours after they left. What a tampered tablet can still do is make one up while a manager who didn't lock is in, as it could with internet, or hold its report back until one comes in with a PIN.
  - **Someone who may can say yes with "Try again",** and the bill keeps both names: `discount.by` gave it, `allowedBy` on the bill said yes. The same field keeps who said yes to a sale from a counter that had been stopped, with or without a discount. The device may only name whoever is signed in, or in at the counter, as the one who did. Cash, orders and payments without a discount are never refused for who made them.
  - **A refusal for one kind of sale holds only that kind.** The server asks `orders.take` or `bills.take-payment` by what is sent, so cash goes on when an order may not.
  - **Putting a sale away asks the server first** (`DELETE /api/studio/offline`, `offline.sort-out`), because the sale itself is only on the device. So it takes internet, and who did it isn't recorded.
  - **What someone may not see isn't loaded.** Pages ask `billsFor`, `billFor` and `ordersTodayFor` with who is signed in. The loaders under them, which give everything, aren't used in `src/app`, and a test keeps it so. It also reads what each page's elements are made with, because that reaches the browser even where no text shows it.
  - **Shifts and cash moves are tables only added to,** like bills. The expected cash is worked out on the server and isn't sent before the count.
  - **In a cut a name is enough, and it opens nothing.** The device takes the names, jobs and rights of those with a PIN along. Whoever is picked by name may do only what everyone since the last PIN may, and the sale carries that list. For the server it says that no PIN was typed, and whether nobody was in. The record keeps that no PIN was typed. Once we are reached again, whoever was picked and whoever was in before them are out. A counter that nobody is in at keeps its unpaid orders, so tables can still be paid for in a cut.
  - **A counter can be stopped on the device itself,** by an owner of its restaurant signing in there with a code (`STOP_HERE_PATH`), never with a PIN. Signing in is what stops it: the key goes, and the browser is an ordinary one with that owner signed in, which stays marked for a while (next point). Anyone else who types a right code there isn't signed in and the counter stays. What it hadn't sent goes the same way as from a counter stopped elsewhere.
  - **A sale carries the counter it was made at.** When that counter has been stopped, a sale we don't have yet goes to "Needs a look", whenever it was made, because only the tablet could say when. An owner or a manager signed in there records it with "Try again". **The browser says it too,** because a sale can be changed on the tablet and leave its counter out: whoever signs in where a counter was stopped leaves a second cookie in place of its key (`STOPPED_COOKIE`), which scripts can't read. For 7 days, as late as a sale can be, every sale from there needs that yes, also what is sold there without internet after that, and also once the browser is a counter again, for all but the new counter's own sales. Someone who deletes that cookie, or the counter's key before anyone signs in there, gets past this, and can put a discount in the name of whoever signs in next. We accept that. A tablet that is offline can't know it was stopped: it still takes orders and payments and shows the menu, the unpaid orders and its own unsent sales, and nothing of a day's takings or past bills.
- **Consequences:** someone holding the counter can lock a colleague's PIN for a few minutes on purpose; the owner sees it happened. A stolen copy of the database would give PINs away quickly, but a PIN works only on that restaurant's own counter. None of this protects anything while sign-in codes show on the screen (MT-14).

### ADR-018: What a TV played is a running count for each hour (1 January 2027)
- **Context:** an owner wants to see that their promos ran (MT-31). Every TV writes every minute, beats arrive twice, late or days later, a cheap TV starts with a wrong clock, one link can be open in two places, and anyone who has a TV's link can send whatever they like. A TV must never stop playing because of a count.
- **Decision:**
  - **The TV counts, the server keeps.** A slide counts when one page showed it from start to end while visible, timed by the browser's steady clock (`performance.now()`), so a reload, a hidden page or a clock that jumps loses that slide instead of making one up. The main zone counts, and the side zone where it is drawn: Split, L-bar and Portrait. Its seconds are the slide's own length. The welcome card doesn't count: it isn't in the PRD's list and has no row in the report. A play belongs to the hour it ended in, so an hour that is over can't grow.
  - **Counts belong to a run:** one page load, under a random id it makes. A reload is a new run that starts at zero, so nothing has to be read back and added to, and two TVs, or two tabs of one browser, can never overwrite each other. What an earlier run hadn't sent is kept on the TV and sent for it.
  - **What is sent is the whole hour so far, never "three more".** For each run and hour: every slide with its plays and seconds. Within a run the counts only grow, so the copy with more plays is the later one, and the write is `ON CONFLICT DO UPDATE … WHERE` the plays saved are fewer. The same beat twice, or an old one after a new one, changes nothing, with no lock.
  - **One row for each link, run and hour** in `plays`, with its slides as JSON, instead of a row for each slide: a beat writes one small row where it would write eight to fifteen. The key starts with the link, so a link can only ever write its own rows. Beside the counts it holds the restaurant and the screen, which the report reads by, and when the link was made, because a replaced link keeps its id and has to start a new row in the report. It has no token, no address and nothing about who was there.
  - **Hours are the outlet's.** India's start at half past the UTC hour, so UTC hours would put half of 1 pm under 12. The beat's answer says how many minutes past the UTC hour the outlet's begin.
  - **A clock nobody has checked:** until its first answered beat a run counts in quarter hours, by what the device's clock said when the page opened plus the browser's steady clock. A TV often corrects its own clock the moment the internet returns, before we hear from it, and that must not move what was counted. The answer gives the real time and the hours, the quarters are moved to where they belong, and the run goes on under a new id so it can't add to an hour already sent. A play can land up to 15 minutes from its true time, only for a TV that started without internet and with a wrong clock.
  - **On the TV** the counts sit in its own storage, apart for each link, written once a minute and when the page closes: 7 days for each run, 50 runs. An hour is dropped once it is over and the server has answered for exactly the plays it holds. One still running is always sent again, even after a refusal, so a clock a second too fast can't lose it. Each beat sends the oldest 24 hours first, so 20 minutes without internet arrives with the first beat and a whole week in about 7 minutes.
  - **What can't be true is refused,** one hour at a time, by a pure function: an hour of the wrong shape, that doesn't start on the outlet's hour, starts more than two minutes from now or began more than 7 days ago; a slide that isn't one of the loop's kinds; plays shorter than 5 or longer than 60 seconds (the choices an owner has); one slide on longer than the hour has lasted, or all of them longer than two zones could be, with two minutes to spare. In an hour that is 744 plays of one slide and 1,488 in all. A link can have 20 runs in an hour, counted inside the same statement by its key. A refusal is logged with its reason and the screen's id, never the token, and the TV is told it was dealt with, so it doesn't send it for ever. One beat may carry 24 hours of 300 slides each, in 512 KB.
  - **A beat never fails for its counts.** They are checked apart from the rest of the beat and saved after the TV is marked as on. If the table is down, the beat still answers, without a word about the counts, and the TV keeps them for the next one. Only that keeps them: a refused hour is done with, so one bad hour can't hold up the ones behind it. On the TV, everything about counting is caught, storage that is full or blocked included.
  - **90 days,** then an hourly clean-up of their own deletes them (`netlify/functions/sweep-plays.ts`), so one that fails doesn't stop the orders'. An index on the hour keeps that cheap, and one on the restaurant and the hour serves the report.
  - **The report adds up on the server:** the rows of 7 days (30 for the file), by the ordering day that ends at 4 am as in Sales, with names from today's menu, promos and screens. What is gone reads "A removed promo", "A removed dish" or "A removed TV".
- **What a beat costs:** one more statement, about 1 KB, touching one row and none of the three indexes, except once an hour when a row is new. That is 1,440 a day for each TV and about 2,200 rows over 90 days; a thousand TVs make 17 writes a second. A row with ten slides measured 1,056 bytes, so 2 to 3 MB for each TV once Postgres has tidied up after the updates. Before it had, 48 rows written 60 times each took 475 KB, about 10 KB a row, so 22 MB is the most to expect. That was on the local Postgres (PGlite), not on Netlify's. It isn't the first thing to give way: the same beat already rewrites the one `screens` document for every restaurant, one TV at a time (ADR-008), and that has to move to a table long before this does.
- **Consequences:** a power cut in the middle of a minute loses that minute's plays. A TV that reloads more than 20 times in an hour loses the plays of the later loads. A run that ended before it ever reached us has only the device's clock to go by: if the TV has since corrected it, those hours can be placed wrongly or refused as too old. Someone who has a TV's link can still send plays that could have happened but didn't. That is fine for an owner looking at their own promos, and has to be answered before anyone is billed by these numbers (v2).

## Security and privacy

- No cameras, microphones or guest identifiers anywhere. Play counts only.
- Public endpoints (bundle, events, beat, pairing, photos, early access, sign-in) are rate-limited and validated with zod. A link or token of the wrong shape gets a 404 and an address over its limit a 429 before anything is read, and only a well-shaped link is ever a limiter's key (`turnedAway` in `src/features/screens/live.ts`). On Netlify the address is `x-nf-client-connection-ip`, which Netlify sets; `x-forwarded-for` can be made up, so it is only a fallback.
- Owner sign-in: 6-digit codes, hashed with their challenge id, 5 tries, 10 minutes, a new code replaces the old, 30 seconds between codes and 5 an hour per address, plus per-connection limits. Text messages go only to +91 numbers. Sessions are 32 random bytes in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in production), stored as a hash, 30 days.
- Every owner Server Action checks the session itself, asks one table whether that person may do it (`src/features/accounts/permissions.ts`, ADR-017) and scopes data to the member's restaurant (`src/app/studio/guard.ts`); pages and routes ask the same table. Tests call the actions signed out, as staff and as another restaurant's owner, and `src/app/permissions.test.ts` finds every action, page and route in the code and runs each with its line refused and allowed.
- Ordering: a guest's status secret and every kitchen and kiosk token are stored only as hashes. A kitchen's moves reach only its own restaurant's orders. `/t`, `/o`, `/k` and `/kiosk` send `Referrer-Policy: no-referrer` and `noindex`, because the address is the key. Prices from a phone are never used. Making a kiosk of the browser in hand ends the owner's session there, and a kitchen display does when they say the device is shared.
- Screen tokens hashed at rest; bundles contain only public menu data.
- Security headers on every response (see `next.config.ts`); the tracker is behind Basic Auth in production and never indexed.
- Logs never contain phone numbers, emails, names, codes, order notes, links, tokens or push addresses (`src/lib/logger.ts`). Owner data files are gitignored.
