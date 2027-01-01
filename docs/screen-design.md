# Screen design playbook

What a guest sees on the TV is the product. This doc sets the rules every MenuOnTV layout follows, so any owner, with any menu, gets a screen that is clear from across the room and hard to ignore. It builds on the legibility findings in the [market research](research.md) and is implemented in `src/features/screen`. The live demo is at `/screen/demo`.

## The three-metre, three-second rule

A guest standing at the counter is 3 to 5 metres from the TV and glances at it for a few seconds at a time. Every slide must answer one question in that glance:

- **Menu slides:** "What can I get, and how much is it?"
- **Promo slides:** "What's the deal?" One offer, one price, one picture.
- **Ad slides:** "Who is this, and why should I care?" One line.

If a slide needs reading, it is two slides.

## Legibility, enforced

These are not suggestions. Layouts compute sizes from the screen's height, so an owner can't break them.

| Element | Rule | Why |
| --- | --- | --- |
| Item names and prices | At least 3.2% of screen height (about 35 px on a 1080p TV) | Roughly one inch of letter height per 10 feet of viewing distance |
| Category headings | About 1.6x item size, in the display face | Guests scan by category first |
| Long headings, and two languages | A heading is never cut. It takes another line when its column is too narrow. With both languages on, the Hindi goes under the English at 80% of its size, on every heading, as it does on the dishes; on Portrait, one wide column, it sits beside the English where both fit. Each line is counted when the menu is split into pages (`heading-fit.ts`), for the longer of the two languages when they take turns | A guest finds the dish by its heading, and the first dishes line up across the columns |
| Promo price | 12 to 18% of screen height | The single biggest thing on a promo slide |
| The size a price is for | Where one price of a dish with sizes shows alone (a special, a happy hour, "Goes well with", the moving line), the size's name stands before it at 3.2%, 4.4% on a full-screen card and 2.4% under "Goes well with", or over it when the two don't fit side by side. Always, also when the headline has the word | "₹180" for a half reads as the price of the dish, and the guest hears another one at the counter |
| Sizes on Spotlight | Half, full and family side by side at 10%, each name over its price at 3.2%. What doesn't fit takes a second row. Under a long name, three sizes too wide for one row drop to 6.8% and 2.4% so they share it | At the single price's 15% the second price ran off the TV, and "Full ₹320" read as "Full ₹3" |
| Items per menu column | 10 at most; overflow becomes a second menu slide | Long lists turn into wallpaper |
| A long category | Runs over as many pages as it needs, in even parts, with its heading on each | A dish the owner typed is never missing from the TV |
| Spare room | Rows spread apart (up to 1.6x their height); text size never changes | Menu columns run out of width before height, so bigger text would collide with prices |
| Long names | A name too wide for its row, beside its price, badge or "Sold out", is set in Archivo's narrow width. If it still doesn't fit it takes a second line where the page has room, and only then is it cut, with an ellipsis; prices never shrink or overlap. The same goes for a Hindi name, which has no narrow width. A badge that doesn't fit goes under the name where the page has room, and is left off a full page; over a Hindi name it leaves a little air, as vowel marks stand above the letters. Extra lines never move a dish to another page (`name-fit.ts`). Counting them when pages are made would halve the dishes on a page in both languages, and in English only matters when nearly every name is long. The tax note in the header breaks onto two lines rather than running under a side panel, and a restaurant's name too long for both is cut before the note is | The price is the one thing a guest must read, and the name is how they choose |
| Long categories | A category taller than a column runs into the next one, in even columns that `planColumns` sets (left to itself, a browser can put the last dish in a column off the screen); one taller than a page runs over several, under the same heading. A dish is never split between columns | Half a dish at the foot of a column reads as a mistake |
| A dish sells out | The name is struck through and "Sold out" covers the price. The row keeps its height, whatever is on it (badge, second line, Hindi, sizes, calories): the lines it was given are held open at the foot of the row, for sale and sold out alike, so the calories and the dotted line always sit right under the dish's last line. So no other dish moves. Its badge goes, and a name that runs into the wider tag goes narrow, takes the badge's line, or is cut | A board that jumps while someone reads it loses them |
| Long names on Spotlight | Over 24 characters, the name is set narrow at 8.8% (Hindi at 6.6%), so it takes two lines. Two names step down further so the price stays whole: over calories or ready numbers, to 7.4% and 5.6% past 60 letters; over both together, to 7.4% and 5.6% past 45, and 6% and 4.6% past 60. If the slide is still full, "Goes well with" shows fewer dishes, or leaves with its title when none fits | The dish and its price are the slide; the pairs are extra |
| Portrait's wide column | A dish takes one line where it fits: its Hindi name beside the English, at the same size, and its sizes side by side before the price. Each goes back under, or is stacked, when the row would be too full with "Sold out" on it (`fitWideRows` in `name-fit.ts`) | With calories and ready numbers on, 28 dishes took ten pages, or fourteen in two languages. They take six, in 78 seconds |
| A long word in a promo's headline | It goes narrow, then smaller (both names together), down to 3.6% of the screen's short side; only a word still too wide then breaks (`word-fit.ts`) | "Independence" ran off the edge of a Portrait TV, and "Breakfast" over the card of a QR promo |
| A special with two long names | Past 30 characters in either language, both names step down together to 5% (from 7.2% on Portrait, 5.6% on Split and L-bar); past 45, to 4.2%. Past 60, two names are set at 3.6% (3.4% on Portrait beside "Ends in") and one name alone at 4.6%. On the full-screen card two names start at 9.6%, step to 7.8% past 45 and to 5.6% past 60 | The price is the biggest thing on the card and must never be pushed off it |
| A full card | The description gives way first: it shows as many rows as fit, with an ellipsis, or none (`promo-line.tsx`). Then, on Split and L-bar, the picture takes the room the words leave, up to its own size. If that isn't enough, the words take half the card's edge (Portrait) and a festival's two dishes go narrow and a step smaller, and last the picture goes. While "Ends in" shows, two names go a step smaller. With both names on and either past 60 letters, "Ends in" above ready numbers leaves no room for a picture. A QR code keeps its size | The price and the time left sell the special; the picture helps |
| Two languages | A bilingual item counts as 1.9 rows when the menu is split into pages | Two-line rows must never push a category off the screen |
| Calories and allergens | One line under a dish at 2.1% of screen height, the reference line at 1.9%. The line counts as half a row and the footer as a row and a half (two on Portrait) when the menu is split into pages | It is for the guest at the counter, not the queue; it may add a page but never shrinks a name or price or pushes a dish off |
| Ready numbers | At least 9% of the screen's short side, in one strip 12% tall along the bottom. The strip counts as 2.9 rows (1.6 where it stands in for the ticker) when the menu is split into pages, whether or not a number is up | Someone waiting 4 metres away finds their number in a second. The menu never moves when one comes or goes, and no dish or price gets smaller |
| Contrast | Text at least 7:1 against its background | Mid-contrast collapses under shop lights and glare |
| Prices | Tabular figures, right-aligned, no "Rs." clutter: a single ₹ in the heading | Easy to compare down a column |
| Safe area | 5% inset at the top and bottom, and 4.5% at the sides. One exception, for borders and backgrounds only: on Portrait the promo card starts at 3.5% and the ready numbers' strip ends at 4.2%. Every word, price, veg mark and ready number on them still keeps 5% from the top and bottom (`src/verify/check-menu-rows.mjs` measures it). With that room, 28 dishes in two languages, with calories and ready numbers on, take 6 pages and 78 seconds, not 8 and 102. Nobody has seen it on a real TV yet. Our own "Powered by" line stands in the margin on every layout | Many TVs crop the edges (overscan) |

## Layouts

Every layout has a menu zone and an ad slot. The owner chooses how the two share the screen. All six run in landscape; Portrait is for TVs mounted on their side.

| Layout | What it looks like | Best for |
| --- | --- | --- |
| **Full board** | The whole menu in up to three columns. Every few loops, a full-screen promo takes over for a few seconds | Counters where the menu is the main job |
| **Split** | Menu on the left two-thirds; promos and ads rotate in the right third | Most cafés: menu always visible, offers always moving |
| **Spotlight** | One dish huge, with its price and three "goes well with" items | Pushing a hero item, a new launch or a combo |
| **L-bar** | Menu, a side column of promos, and a ticker along the bottom | Busy QSR counters with many offers and order-ready numbers |
| **Ticker** | Full menu with one line of offers scrolling along the bottom | Owners who want the menu calm and offers present |
| **Portrait** | Hero dish on top, menu list below | Vertical TVs by the door or the queue |

## The loop

A screen plays a loop of slides. Default timing, tuned to the glance:

- Menu slide: 18 seconds, or 12 seconds per extra menu page.
- Promo or ad slide: 7 seconds.
- In Split and L-bar, the menu never leaves; only the side zone rotates.
- The owner's own promos always come first in the ad slot. Local ads (v2) take at most one slot in three.

Timing comes from the wall clock, not from when the TV was switched on. Two TVs in the same shop show the same slide at the same moment, with no syncing between them.

**Timing per screen (MT-24).** An owner can set how long each menu page stays up (12 to 60 seconds) and each promo (5 to 15 seconds), from a list, on the TVs page. Extra menu pages run two thirds as long as the first and a Spotlight dish half as long, so the defaults above still hold. Every TV on a screen shares its timing, so they stay in step.

**Dayparts (MT-24).** A category can show only at set times and days, like breakfast from 7 am to 11 am. The server leaves it out of the bundle outside those times, so TVs switch within seconds of the boundary (the live stream re-checks every few seconds; the heartbeat is the safety net) with no change on the TV. A time that ends before it starts runs past midnight, and the small hours count as the night it started. An offline TV keeps its last menu until it reconnects.

## Making it eye-catching without making it noisy

- **One moving thing at a time.** The slide that changes animates; everything else stays still. Motion is CSS only, so it stays smooth on cheap TVs.
- **The brand, not a template.** Every screen wears MenuOnTV's look (DESIGN.md, Screen): ink on paper by default, Archivo headings and prices, hairline rules and square corners. Night, the dark theme, is one tap away for dim rooms and glare.
- **Badges that mean something.** "Bestseller", "New", "Chef's pick", "Spicy", "Jain option". At most two per column, or they stop working.
- **Veg and non-veg marks** on every item, in the familiar green and brown square symbols, always the same size.
- **Price anchoring, honestly.** A combo shows what the items would cost separately, struck through, only when that's the real menu price.
- **Real scarcity only.** "Only 6 left today" appears only when the owner sets a count. No fake timers.
- **Hand-picked moments.** Happy-hour countdown, "today's special", festival themes (Diwali, Eid, Christmas, IPL nights). Order numbers ready to collect have their own strip, never a line in the ticker.
- **A QR on promo slides**, sized at least 12% of screen height with four modules of white on every side (phones miss a code without it), for "scan to order" or "scan for the full menu".

## Themes

Themes change colours only; the faces and shapes stay the brand's. Chalk, Neon and Fresh were retired on 2026-10-20 for the brand: screens saved with them now play Night (Chalk, Neon) or Paper (Fresh).

| Theme | Feel | Colours |
| --- | --- | --- |
| **Paper** (default) | The website's sheet | Paper ground, ink text, chilli prices |
| **Night** | The TV at night, as on the site's demo device | Night ground, paper text, glow prices, chilli accent |

Owners can set one brand colour; it replaces the accent, and the layout checks contrast before accepting it.

## Burn-in and screen health

- Static elements shift by a few pixels every minute, so logos and headings never burn into older panels.
- The player reloads itself once a day in the small hours, to clear memory on weak TV browsers.
- If the screen loses the internet, it keeps playing the last menu, and a small dot in the corner shows staff (not guests) that it's offline.

## Languages

- English plus one more language per screen (Hindi first, then Tamil, Telugu, Kannada, Marathi, Bengali). Either both lines per item, or the menu flips language each loop.
- Fonts carry the scripts (Noto families), and sizes are set per script so Devanagari isn't smaller than Latin.

## What we never do

- Cover prices with an ad while guests are ordering.
- Autoplay sound.
- Flash, strobe or shake. Nothing flashes more than three times a second.
- Use cameras to watch guests.
