# Proof of play

Status: approved
Tracker: MT-31
Surface: owner app, TV

Checked against the code on 1 January 2027: it now covers screens with two moving zones, a wrong TV clock and one link open in two places, and it follows Sales (MT-117) for days, the file and who may see it.

## What it is
See what each TV actually played: how many times each promo, menu page and spotlight dish showed, hour by hour, even through internet cuts. It counts plays, never people (PRODUCT.md), and it's the base for sales lift (v1) and ad reports (v2).

## Who uses it
- **Owners**, to see that their promos ran ("Cold coffee combo: 412 times this week on 2 TVs").
- **MenuOnTV**, later, for lift reports and ad billing.

## What it does
- **Every TV counts** each slide it shows from start to end: menu pages, promos, today's special, spotlight dishes and (v2) ads. On Split, L-bar and Portrait two zones move at once, and both are counted. Today the TV reports only the main one. It keeps the counts by hour and sends them with its heartbeat each minute.
- **Offline:** the TV keeps its counts on the TV, up to 7 days, and sends them when it's back online. Nothing is counted twice.
- **"What your TVs played"** (TVs tab, owners only): the last 7 days, with a row per promo and a column per day for all TVs together. Tap a promo for each TV and each hour. Menu pages show as one row, "Menu".
- **Download CSV:** the last 30 days, one row per TV, hour and slide, with columns for day (as in Sales, ending at 4 am), hour with its real date (outlet time), TV, slide kind, slide name, plays and seconds on screen. A name that a spreadsheet would run as a formula is made safe, as in the sales file (MT-117).
- **Empty state:** "Nothing played yet. Counts start when a TV is on air."
- A promo that has since been removed shows as "A removed promo" with its counts kept.

## Design
**Job:** an owner sees, in one glance, that their promos ran. **Direction:** a register book, not a dashboard: plain rows and counts, the word "plays" (never "impressions"), figures right-aligned in tabular numerals.

- **Entry** (TVs tab, owners only): a row under the screens, "What your TVs played", with the total of the last 7 days ("412 plays in the last 7 days.") and an arrow. Staff don't see it.
- **The page** (`/studio/tvs/plays`): "What your TVs played." and "The last 7 days, all TVs together. We count what played, never who watched." One row per promo (its headline), then "Today's special", then "Menu" (all menu pages as one row). A removed promo reads "A removed promo", in the dim colour.
- **On a computer:** a table with the row name, one column per day ("Sat 14") and a bold Total, with hairline rules and no zebra stripes. A zero shows as a dim "0".
- **On a 375px phone:** no wide table and no sideways scroll. Each row is a block: the name, "412 plays" on the right, and under it seven small day cells ("Sat" to "Today", each with its count) in one line.
- **Tap a row:** a `Sheet` with each TV's total and its hours that had plays, as wrapped chips ("1 pm 48") in the order of the day, opening to closing. The hour with the most plays is filled with ink and named above ("Most plays from 1 to 2 pm."); when hours tie, none is. No 24-column grid.
- **Download:** a quiet "Download the last 30 days (CSV)" at the foot.
- **Empty:** "Nothing played yet. Counts start when a TV is on air." with a link to connect a TV.

## Data it touches
- **A play log:** for each screen link, hour and slide, the number of plays and the seconds shown. Kept 90 days (starting value), then deleted. It's written by every TV every minute, so it gets a table of its own beside orders and bills, with a file locally, and an ADR from Platform. The hourly clean-up that already runs for orders deletes it after 90 days.
- **The heartbeat** (`/api/s/<token>/beat`) gains the hourly counts the TV hasn't sent yet. The server answers with what it saved, so the TV can drop them. The TV sends its running count for an hour, not "three more", so a beat sent twice changes nothing. After a long cut it sends the oldest hours first, a few hundred rows a beat.
- Slide names come from the slide labels the loop already makes (`slideLabel`: the kind and an id), with names looked up from the menu and promos at report time.

## Rules and edge cases
- A slide counts only if it was on screen until its end and the page was visible. A TV that reloads mid-slide doesn't count that slide.
- The server refuses counts that can't be true, such as more plays in an hour than the loop's timing allows, or hours in the future, and logs the refusal without the token. The TV stays online: only the counts are refused, and an hour still running is sent again.
- Counts are per TV link. Replacing a TV's link starts a new row, labelled with the same TV name.
- **One link open in two places** (two TVs, or a TV and the owner's laptop): each counts for itself under a random id made each time the page opens, and both show as that TV. The limit on what can be true is for each opening of the page. A link opened more than 20 times in an hour has the later ones refused.
- **A TV with a wrong clock:** counts use the clock it already corrects with the heartbeat. One that starts with no internet counts in quarter hours by its own clock, and they are moved to the right hour when it reaches us, so those plays can be up to 15 minutes out. Hours more than 7 days old are refused.
- Previews in the owner app, the demo, kiosks and kitchen displays are never counted. The moving line of offers on Ticker and L-bar isn't a slide, so it isn't counted. Neither is the welcome card a TV shows before it has promos.
- Hours are the outlet's time zone, and a day runs to 4 am as in Sales, so a promo's plays and what it sold line up.
- No guest data of any kind: no cameras, no counting people and no phones near the TV.
- Only owners see the report and the file, also by address. Staff can open the TVs tab, so the link is hidden from them there. The same for managers and the rest in MT-118.

## Not in this version
- Sales lift per promo (MT-39) and ad reports (v2).
- Counts in real time; the report is up to a minute behind.
- Charts. The report is a table.

## Slices
1. **Platform: counting on the TV and saving it.** Owns the player's counting (new `src/features/screen/play-count.ts`, used by `src/features/screen/components/live-player.tsx`), one line in `src/features/screen/components/screen-stage.tsx` to report the side zone (after Design's MT-29 and MT-40 work on that file), the table in `netlify/database/migrations`, `src/features/screens/schema.ts` (the heartbeat's counts), `src/app/api/s/[token]/beat/route.ts`, a new `src/features/plays/` (store, checks, report and CSV, pure and tested), and the ADR in `docs/architecture.md`. Run `npm run player` after.
2. **Platform: the CSV download.** New `src/app/studio/tvs/plays/file/route.ts`, like the sales file, owners only.
3. **Design: the report.** After slice 1. Owns a new `src/app/studio/tvs/plays/page.tsx` and its components, and a link to it from `src/app/studio/tvs/page.tsx`.

## How we'll know it works
With a TV on `/s/<token>` playing a menu with two promos, as the owner on a 375 px phone:
1. After 10 minutes, the report shows each promo's plays for today, and the count matches the loop's timing (10 minutes divided by the loop length, give or take one).
2. Tap a promo: the counts show for each TV and each hour.
3. Cut the TV's internet for 20 minutes, then restore it: within 2 minutes the report includes those 20 minutes, and nothing is counted twice.
4. Reload the TV mid-slide: that slide isn't counted.
5. Download CSV: it opens in a spreadsheet with the columns above, for 30 days, in the outlet's hours.
6. Send the heartbeat by hand with 5,000 plays in one hour: it's refused, and the report doesn't change.
7. Remove a promo: its past counts stay, as "A removed promo".
8. As staff: there's no link to the report, its address says only an owner can see it, and the CSV address is refused.
9. On Split, a promo in the side zone is counted while one menu page stays up.
10. Send the same heartbeat twice: the counts don't change. Open the TV's link in a second browser: both are counted, and nothing is refused.
11. A promo shown at 1 am on Sunday is under Saturday.
12. A promo named "=1+1" opens in a spreadsheet as those words.
13. Design walks it as an owner on a 375 px phone and fixes what gets in the way.
