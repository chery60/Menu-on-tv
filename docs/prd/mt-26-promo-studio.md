# Promo studio

Status: approved
Tracker: MT-26
Surface: owner app, TV

## What it is
A promo for your TV in thirty seconds: pick a template, pick dishes from your menu, and the price fills itself. It plays beside the menu or between menu pages, when you schedule it.

## Who uses it
- **Owners** make, schedule, pause and remove promos.
- **Staff** see what's on air but can't change promos. They keep today's special (MT-25).
- **Guests** get one offer, one price and one picture, read from 3 to 5 metres.

## What it does
A Promos page lists every promo with its state: On air now, Starts (day and time), Ended, Paused, or Needs a fix (and what to fix). Empty, it shows the six templates and one line on what a promo does. "New promo" opens the templates:

| Template | The owner picks | Price on the TV |
| --- | --- | --- |
| Combo | 2 to 4 dishes, and a size for each | A combo price, filled in with the menu total and kept lower than it. The menu total shows struck through |
| Happy hour | One dish and size, plus times and days | A happy-hour price, filled in with the menu price and kept lower than it. The menu price shows struck through |
| New item | One dish | Its menu price |
| Festival | A festival from a list, then up to 2 dishes or none | The dishes' menu prices, or none |
| Today's special | Opens Today's special picker (MT-25) | Its menu price |
| Scan the QR | A link starting with https:// | None; a QR code instead |

Every promo also has:
- **Headline** (required) and **line** (optional), filled in from the dish names and description and editable. Starting limits: 30 and 60 characters, which Design confirms fit every layout at 3 metres.
- **Picture:** the first dish's photo or plate. No uploads.
- **When:** starts now or at a date and time; ends never or at a date and time; and, if wanted, only at certain times and days, with the same picker categories use for dayparts. Happy hour must have times and days, which it repeats on.
- **Countdown** (offered only when the promo has an end): the TV shows the time left, like "Ends in 40 min", in the last 3 hours (starting value).
- **Actions:** save, edit, pause, resume and remove (remove asks first). Up to 20 promos per restaurant (starting value).

## Design
**Job:** an offer on the TV in thirty seconds, priced from the menu so it never goes stale. **Direction:** a template is a form you can't get wrong: the dishes come from the menu, the price fills itself, the headline writes itself, and the owner only changes what they want.

- **Promos tab** (`owner-frame.tsx`): five tabs, Today, Menu, Promos, TVs, Restaurant, with a megaphone icon; on a 375px phone each tab is 75px wide.
- **The page:** "Promos." with "Offers that play beside your menu. Prices come from your menu, so they're never out of date." Then the Today's special card from Today (the same picker, check 13), then the list, then the owner's chilli "New promo". Empty: the six templates as cards (name, one line, a 44px tap target), which is also what "New promo" opens, in a `Sheet`.
- **Each promo** is a row: headline, what it is ("Combo: Samosa and Masala chai"), the price ("₹45, menu ₹50") and a state tag: On air now (leaf), Starts Mon 16 Nov, 9 am, Ended, Paused, Sold out: Samosa, or Needs a fix with the reason in masala. Owners get Edit, Pause or Resume, and Remove, which asks first in a `Sheet` ("Remove “Chai and samosa”? It leaves your TVs at their next slide."). Staff get the list with "Only an owner can change promos."
- **The editor** is one `Sheet` per template: dishes from the menu (checkboxes for combo and festival, one choice for happy hour and new item, each with its size), then the price for combo and happy hour, filled with the menu total and saying "Menu total ₹50. Keep it lower.", then the headline and line, filled from the dishes and editable, with a live count ("18 of 30"). Then "When": starts now or at a date and time, ends never or at one, and "Only at certain times" (from, until, days; on for happy hour). Last, "Show the time left near the end", offered only with an end. Save sits in the sheet's sticky footer, with the action's message above it.
- **Limits:** headline 30 and line 60 characters stay. Slice 4 checks the longest of each on all six layouts at 3 metres and wraps the headline to two lines before it ever trims.
- **Slice 4, the TV:** each template keeps the promo frame (a framed cell with the accent rule) and changes only its content. Combo: one picture, the first dish's (HQ, 1 January 2027: one dish and one price read in a glance; it was "the plates side by side"), "₹45" big with "₹50" struck through beside it. Happy hour: the hours as a mono tag ("3 to 5 pm"). New item: the "New" badge. Festival: the festival's name as the tag; with two dishes, each on its own row with its menu price. Scan: the QR at a quarter of the screen's short side, with four modules of white round it, and "Scan with your phone camera". Countdown: a mono "Ends in 40 min" under the price, counting each minute, never seconds. A headline over 20 characters is set narrow and a step smaller, so 30 characters stay on two lines. Hindi gets taller lines. An old price too wide to sit beside the new one goes above it.

### The size next to its price (HQ, 1 January 2027)
**Why:** "Today's special: Masala chai ₹180" is the half, and nothing on the TV says so. A guest can order a full at the half's price.

**Rule:** wherever one price of a dish with sizes shows alone, that size's name stands next to it. The price shown doesn't change: the first size for the special, featured dishes and "Goes well with", and the size the owner picked for a studio promo. The name is always the one from the menu, as typed, in every language setting; we don't translate "Half". It is small mono in the quiet ink, so the price still reads first. A size with no name shows nothing.

| Where | How it looks | When there's no room |
| --- | --- | --- |
| Today's special, featured dishes, a new item, a festival with one dish | "Half" before the big price, on its baseline, at 3.2% or more | "Half" takes a line of its own over the price. The picture gives that height |
| Happy hour on one size | "Full", then ₹320 struck through, then ₹250 | "Full" goes over both prices, which then sit as they do today |
| "Goes well with" on Spotlight | "Half ₹180" at the right of the dish's row, the name at 2.4% | The dish's name takes a second line. If the slide is full, fewer dishes show, as today |
| The moving line | "Today's special: Masala chai (Half), ₹180", as a festival with two dishes already reads | It moves, so there is always room |

- **Languages.** "English and Hindi": both dish names, then the size once. "English, then Hindi": the same size name on both passes. A size typed in Hindi gets the taller line and is never smaller than an English one.
- **Never twice.** A studio promo leaves the size out when its headline already has that word, whole, outside the dish's own name: "Full masala chai for less" drops "Full"; "Masala chai for less" keeps it. Only the headline counts, not the line, because "Full of flavour" says nothing about the size. In doubt it shows twice: a repeated word costs less than a wrong price.
- **The kiosk's first slip** says it the same way: the size's name, as typed, small and quiet before the price. There the price is the lowest a guest can pay now, happy hour included ("Half ₹50", ₹70 struck through, "until 6 pm"), because they order on that screen. A TV keeps the first size, the one the owner put first, so no TV changes its price.
- **No change** for a dish with one price, a combo (its price is for the whole combo), a festival with two dishes, menu pages, or the big dish on Spotlight, which shows every size.

## Data it touches
- **A new promos store** per restaurant, through `openDocumentStore`: template, dish and size ids, the typed deal price in paise (combo and happy hour only), headline, line, festival, link, schedule, countdown and paused. Locally a gitignored `data/promos.json` set by `PROMOS_DATA_FILE`, like the other stores; on Netlify, a row in the database.
- Dish names, prices, photos and sold out are read from the menu every time, never copied into the promo.
- **The TV bundle:** promos made here replace the automatic featured-dish promos while any is on air; with none on air, the featured dishes play as now. Today's special stays first and never replaces them (MT-25). A promo with an end carries it, so the TV can drop the promo on time and show the countdown.

## Rules and edge cases
- A dish sold out today takes every promo with it off the TV until it's back. A dish hidden or removed from the menu puts its promos in Needs a fix.
- A menu price change reaches the struck-through price at once. If a combo or happy-hour price is no longer lower than the menu price, the promo stops and shows Needs a fix.
- Times are the outlet's. Times that end before they start run past midnight, as dayparts do.
- A promo leaves the TV at its end, even if the TV is offline. A countdown appears only on a promo with an end, and reaches zero as the promo leaves.
- The QR opens exactly the owner's link: no redirect through us and no counting scans. Only https links, up to 300 characters.
- Promos play in the order they were made, after today's special. Local ads (v2) still take at most one slot in three.
- Only owners add, edit, pause or remove, checked in `guard.ts`. Staff get the list, read-only.
- Hindi typed into a headline or line shows on the TV.
- **Plans (D2):** the pricing page lists "Scheduled promos and countdowns" under Plus. Until billing (MT-33) exists, every restaurant gets schedules and countdowns; the Free and Plus split is decided with MT-33.

## Not in this version
- AI headline drafts (MT-27) and Hindi translations (MT-28).
- Reordering promos, promos per outlet or per screen, and uploaded pictures or video.
- Changing the menu price during happy hour (MT-46), and festival calendars or art packs (MT-49).
- "Only n left", and plays per promo (proof of play is MT-31).

## Slices
1. **Platform: promo data.** New `src/features/promos/` (schema, repository, schedule and status, pure and tested), new `src/app/studio/promos/actions.ts`, and `data/promos.json` in `.gitignore`. Adds `PROMOS_DATA_FILE` to CLAUDE.md's worktree line and to the design preview in `.claude/launch.json`. No UI.
2. **Platform: promos on the TV.** After slice 1. Owns `src/features/menu/to-screen.ts`, `src/features/screens/live.ts`, `src/features/screen/types.ts` (a promo's end), `src/features/screen/loop.ts` (drops ended promos by the wall clock) and a new `src/features/screen/countdown.ts` (the time-left text), with their tests. Changes the featured-promo checks in `to-screen.test.ts`.
3. **Design: the Promos page.** After slice 1. Owns `src/app/studio/promos/page.tsx`, new components in `src/features/promos/components/` and `src/components/owner/owner-frame.tsx`, which gains a Promos tab. DESIGN.md's "four tabs" becomes five in the same pull request.
4. **Design: the six promo looks on the TV.** After slice 2. Owns `src/features/screen/components/parts.tsx` and `src/features/screen/screen.css`, and shows the countdown from slice 2. Checked with `npm run player` on a `/s/<token>` TV.
5. **Platform: the size on a promo.** Adds an optional `size` to `Promo` in `src/features/screen/types.ts` and fills it in `src/features/menu/to-screen.ts` by the rule above, for the card and the moving line, with tests. A TV playing an older bundle has no `size` and shows what it does today.
6. **Design: the size on the TV.** After slice 5. Owns `parts.tsx`, `screen-stage.tsx` and `screen.css`. "Goes well with" needs nothing from Platform: the dish already carries its sizes.

## How we'll know it works
On a 375 px phone as the owner, with a TV on `/s/<token>` beside it (Split, then Full board):
1. Promos opens in one tap from any owner page. With no promos, it shows the six templates.
2. Combo: pick Samosa (₹20) and Masala chai (₹30). The price starts at ₹50; type 45 and save. Within 10 seconds the TV shows the combo at ₹45 with ₹50 struck through.
3. Prices come from the menu, never retyped: change chai to ₹35 in the Menu tab, and the struck-through price becomes ₹55 without touching the promo. The only price typed is the combo or happy-hour deal, and it starts at the menu price.
4. Try a combo price of ₹50 or more: it doesn't save, and the message says why.
5. Mark samosa sold out: the combo leaves the TV within 10 seconds, and comes back when samosa is in stock.
6. Happy hour on chai at ₹20, with its times set from 2 minutes from now to 10 minutes from now on today's day of the week, countdown on. It doesn't play before the start, plays within 10 seconds of it, counts down, and leaves at the end.
7. Cut the TV's network before a happy hour ends: it still leaves the screen at its end.
8. All six templates make a slide. Festival (Diwali, with two dates) plays only between them.
9. Scan the TV's QR with a phone: it opens exactly the owner's link. "zomato.com/x" without https, and "hello", are refused.
10. Schedule a promo for tomorrow at 9 am: it shows "Starts" with the day and time and doesn't play. With the clock at 9 am, it plays with no edit. Past its end, it shows Ended and is off the TV.
11. A promo with no end offers no countdown, and the TV never shows one for it.
12. Pause, resume and remove each reach the TV within 10 seconds. Remove asks first.
13. Today's special on Promos opens the same picker as Today, and there is never more than one special.
14. With a promo made here on air, the automatic bestseller slides stop. Pause every promo and they come back. Today's special alone never stops them.
15. Signed in as staff: Promos lists what's on air with no way to add, edit or remove, and calling the actions directly is refused.
16. A headline typed in Hindi shows correctly on the TV.
17. Design walks it as an owner on a 375 px phone and fixes what gets in the way.
18. Give Masala chai Half ₹180 and Full ₹320 and make it today's special. On all six layouts, "Half" stands next to ₹180, on the card or in the moving line. Give it one price again: the card looks exactly as it did before.
19. A happy hour on its Full at ₹250 shows "Full" with ₹250 and ₹320 struck through. Type "Full masala chai for less" as the headline: "Full" shows once. Type "Masala chai for less", with "Full of ginger" as the line: "Full" still stands next to the price.
20. With a 16-letter size name, a five-digit price, two long names, the countdown and the ready strip, in every language setting: no word or price is cut or covered.
