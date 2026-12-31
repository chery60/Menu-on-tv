# Design system

Three surfaces, three jobs. The **site** sells to owners; the **screen** sells to guests; the **tracker** is our notebook. Tokens live in `src/app/globals.css`; screen themes live in `src/features/screen/themes.ts` so a test can check their contrast.

## The idea

MenuOnTV puts the menu on the TV. The public site (v5, docs/site-v5-plan.md) looks at a café the way a guest does: the counter, the plan and the drawings are in ink on paper, like an architect's sheet, and the only light in the room is the TV. It tells the problem first, on the guest's own path through the shop, then plays the fix on the real screen. Ideas came from heronaiapp.com (one drawing language, a plan that builds and gets flagged) and giga.ai (a device that plays the product step by step); nothing was copied.

## Site

### Brand

- **Mark:** a TV on its stand with three menu lines and their prices on the screen; in the wordmark, "On" is chilli, the TV's on-light (`src/components/brand/brand-mark.tsx`, `.brand-wordmark` in globals.css, favicon `src/app/icon.svg`).
- **Voice:** plain and warm. House rules hold everywhere: sentence case, headlines end with a period, no em dashes, no eyebrow labels, buttons start with a verb, no invented numbers, logos or quotes.
- **Colour** (`src/app/(marketing)/site.css`, `--mt-*`): paper #f2f0ea with a few percent of grain, paper 2 #e7e4db, ink #1d1c19, ink soft #5c5a55 (6:1), hairlines at 16% and 34%. Chilli #f24a14 marks problems, the one action on a screen and the TV's on-light; text on chilli is ink (4.7:1), never white; small chilli text uses #c8330a. Night #0f0e0d and glow #ffb35c are the TV and the demo device. Leaf #0f7a40 means live and fixed.
- **Type:** Archivo, wide and heavy, for headlines; Geist for text; Geist Mono for drawing labels, steps, logs and small notes. The TV keeps its own faces.
- **Shape:** one framed sheet, 1440px at most, with hairline rules; bands meet its edges at crosshair marks; content sits in cells whose borders are the rules. Corners are square (2px at most). Cells carry a mono number like [01]. Buttons are rectangles with an arrow that leans forward on hover.

### Navigation

One bar for the whole site (`site-header.tsx`, `nav-links.tsx`): a row of framed cells, sticky, the same on every page and at every scroll position. Logo on the left; How it works, Prices and Live demo screen as cells; Owner sign in; Get early access in the chilli cell. The page you are on carries a small chilli square. Under 980px the links fold into a sheet under the bar on the browser's popover.

### Layout

- **Home:** hero, statement, the problem in four cells, the plan (pinned), the demo (pinned), three steps, made for, the screen rules and the free plan, try it with your menu, early access, footer.
- **Hero** (`hero.tsx`, `counter-drawing.tsx`): a café counter in front view traces itself; the TV on its wall switches on like a CRT and plays the real `ScreenStage`. A title block and a short log sit in the drawing's corners. The H1 sits under the drawing.
- **The plan** (`floor-plan.tsx`, `plan-drawing.tsx`): a café in plan builds with the reader's scroll (walls, rooms, furniture, dimensions, queue), the printed board's three problems are flagged in chilli, then a TV over the counter and a second by the tables fix them one by one. A caption card tells the step; a legend lists the flags.
- **The demo** (`live-demo.tsx`): five steps of one afternoon on the left; on the right a night device with a status line, the real screen (fed by `features/screen/hero-demo.ts`), what the owner sent and a log.
- **Try it** (`try-it.tsx`): type a café and a few dishes and the TV plays them; the café name goes into the early-access form.
- **How it works, Prices** (`src/components/pages`): the same sheet and cells with no story on arrival: steps with what each looks like, the six layouts live, plans, a monthly-bill calculator (`src/lib/plan-cost.ts`, tested), the comparison table, the ad share and the FAQ as an accordion.
- **404** (`src/app/not-found.tsx`): a TV showing colour bars. Its styles sit in `globals.css`, because Next.js preloads the root 404's CSS on every page.
- 16px side gutters on phones; no horizontal scroll at 375px.

### Motion

- **Drawings trace themselves.** The hero traces once as the page opens; other drawings trace with the reader's scroll where the browser supports scroll-driven animation, and simply show where it doesn't.
- **Pinned scenes** are a tall section with a sticky stage; `useScene` (`src/components/site/use-scene.ts`, maths in `src/lib/scene.ts`, tested) writes the scroll progress to `--scene-p` and returns the step, so React renders only when the step changes. The statement's words light from that progress in CSS.
- **The problems are hairline figures** (github.com/lucasmarkes/hairline, engine vendored in `src/components/home/hairline`): isometric line drawings that answer the pointer and walk their own tour while on screen. Ink strokes, chilli as the one bright stroke, the plate in paper. New figures follow the `hairline-create` skill's ten rules.
- **The live demo is a 3D café** (`/demo`, three.js, `src/components/demo`): a realistic café at night, bottle green and warm wood, where the TV's light brings up the room. An owner's phone beside it changes the menu. It loads after the page, runs only on screen, and stands still under reduced motion. See `docs/demo-cafe.md`.
- **No animation library and no smooth-scroll engine.** With reduced motion every drawing is finished, every word lit, the ribbon still, and steps change without fades.

## Owner app

The owner app (`/studio`), sign-in, setup and the TV's pairing screen wear the site's brand. The Tailwind tokens they use (`night`, `mist`, `hairline`, `masala`, `chutney`, `telly-soft`, `chilli`) are mapped to ink, paper, hairline, deep chilli, leaf and paper 2 in `globals.css`; corners are 2 to 4px; `font-display` is Archivo; text is Geist with Mukta for Devanagari. Shared class strings live in `src/components/owner/ui.tsx` (one chilli action per form, ink text on it).

- **Six tabs, most frequent first** (`owner-frame.tsx`; about 60px each on a 375px phone, and a wider column for "Restaurant", the longest label): Today (`/studio`, a counter rather than a dashboard: for a restaurant that takes orders, "Right now" with what is in the kitchen, ready, still to pay and taken today, each leading to where it is dealt with; the first-screen checklist, then today's special and "Change a price" side by side, each a `Sheet` from one tap and searchable from 12 dishes, then what the TVs play right now in a live preview, then sold out today, which lists only what is out and opens the rest in a searchable sheet; confirmations sit beside what changed, never in a bar at the foot), Orders (below), Menu (`/studio/menu`: the editor with the TV preview beside the list on a computer), Promos (`/studio/promos`: today's special, then the owner's promos with a state tag each; "New promo" opens the six templates, each a one-sheet form whose dishes, price and headline fill themselves from the menu; read-only for staff), TVs (`/studio/tvs`: connect a TV by code, screens, add a screen by link; read-only for staff) and Restaurant (details and people). A computer gets the site's framed top bar; a phone gets a bottom tab bar with icons. A TV's QR code opens `/studio/tvs?code=`; old `/studio?code=` links redirect there.
- **Orders** (`/studio/orders`, `src/features/orders/components/studio`): the counter's page first, setup second. Off, it is one question ("How many tables do you have?") and one button. On, it reads top to bottom as: can guests order right now (and a masala panel nobody can miss when no kitchen display is on), the three-step checklist until it's finished, then today's orders grouped by what the counter has to do: refund, hand over, tables to pay, waiting for payment, in the kitchen. Food that is ready comes above the tables, since a table that is eating can wait. On ready takeaway nobody has paid for, "Take payment" is the chilli button and "Collected" is outlined; handing it over anyway says what is still owed. While guests are waiting, the checklist moves below their orders. Opening the kitchen display on this device puts a test order on it, so the whole first run fits on one phone. Opening a display or a kiosk always offers two named buttons, "Open it and stay signed in" and "Open it and sign me out", and says that signing out covers every tab in the browser (D6). The device's page replaces Orders in the history. Everything set once (displays and kiosks, tables and QR codes, how guests order, cooking times, stations) lives on `/studio/orders/setup`, owners only. What can't be taken back asks first (`AskFirst`, or the order's sheet for money and cancelling); handing over is one tap because it has an Undo. Served but unpaid orders are counted beside "Finished today". A paused table with orders nobody has started offers to cancel them together.
- **QR cards** (`/studio/orders/print`, `print.css`): sized in millimetres, eight to an A4 sheet, a 45mm code, the place's name in Archivo and crosshair cut marks.
- **Taking an order** (`/studio/orders/new`, `counter-order.tsx`, `order-panel.tsx`): dishes on the left, the order on the right; on a phone the order is a sheet behind a bar. The total and the send buttons stick to the foot of both, however long the order is, and a dish that was just added scrolls into view inside the panel, never the page. A half-taken order is kept when staff leave, so "Clear this order" sits above the dishes and asks first when there is more than one. Cash typed short of what is due can't be recorded.
- **A state of the whole app takes the header's own row** (MT-115, `components/offline/owner-bar.tsx`). In a cut the tabs would lead nowhere, so the row says "No internet." with the one thing to do, at the same height: nothing moves under a finger and nothing covers the page. Anything milder (sales being sent, a sale that needs a look) is a thin row below it. A square in chilli, deep chilli or leaf marks the state, and the words always say it too.
- **Without internet** (`/studio/offline`, `components/offline`): the counter's own parts on a page that works from the device. What was just saved leads the page in an ink frame, with the next step as its one chilli button and the rest outlined. Design and states are in the [PRD](docs/prd/mt-115-billing-without-internet.md).
- **What may have been sent is text, not fields** (MT-115, `counter/order-panel.tsx`). Greyed-out controls look broken and invite another tap, so a locked order reads like a slip. The reason sits in a marked box by the total, next to the one button that settles it.
- **While money is being recorded, the sheet holds still** (MT-115, `billing/payment-sheet.tsx`). Its fields stop, its links make way for "Recording. Keep this page open." at the same height, and Esc, Back or a reload can't end it unasked.
- **What is typed never moves by itself** (MT-115, `studio/use-fresh.ts`, `studio/show-changes.tsx`). Live pages look for news by themselves only while nothing is typed and no sheet is open. When we refuse something because the page is behind, the refusal is followed by "Show what changed": the update comes when someone asks for it. It is the chilli button, above the one for the old amount, which turns quiet until then. Once the update is in, the button goes and a chilli-edged line says the new total and the old one. The keyboard goes along: to the button after a refusal, then to that line. For half a second after "Show what changed" goes, the button that takes the money, sends the order or saves the change does nothing, by finger or key: it moves up to about where that button was, and nobody reads a new total that fast. It looks as it always does, and everything else works at once.
- **The keyboard follows what goes** (MT-115, `offline/use-goes-on.ts`). When a tap removes its own button, focus moves to the nearest heading and a screen reader hears what happened.
- **What an owner should notice about a sale is a plain sentence under it** (`components/sold-offline.ts`), in ink and never a coloured tag: it is a fact to weigh, not an alarm.
- **Calories and allergens (MT-29)**: a card on Restaurant with one 44px switch (`role="switch"`, the sold-out switch's look: ink when on, a hairline box when off), "Show calories and allergens on your TVs (FSSAI)". Turning it on with dishes missing calories first opens a `Sheet` that names them (ten, then "and 4 more"), with "Turn on anyway" as the chilli action and "Add calories first" as a quiet link to Menu. Staff read On or Off. While it is on, the Menu tab counts the dishes left in Geist Mono over the list (masala, or leaf at "Every dish has calories.") and marks each one "No calories" in mono masala under its name; tapping that dish opens its sheet on the calories field. Hidden dishes are left out of both.
- **Pairing screen** (`pair-screen.tsx`, `.scr-message` in screen.css): night ground, Archivo title, the code in Geist Mono in glow. It connects a TV, a kitchen display or a kiosk, so it says "this screen" and names the tab for each. `/pair/connect` asks which one it is when the owner arrives by QR code. It shows the code large and says to connect only a screen in front of you that shows the same one, because anyone can send a link.

## The first screen (MT-34)

- **One step open at a time** (`src/features/onboarding`, on Today): a numbered ink square, one chilli action, and the steps to come named in dim ink. A done step folds to a leaf check, its result ("10 dishes") and "Change". When a step is done, focus and the page move to the next one's heading.
- **It leaves a working place alone.** A new restaurant sees only the path. One that takes orders and has no TV gets one closed row at the foot of Today. Once a TV has played the menu the path is gone.
- **Picking a look is seeing it.** One large TV plays the owner's own menu in the picked look and stays under the header on a phone. The six layout cards and two colour cards are radio cards: hairline, then a 2px ink edge and an ink check when picked. The small TVs hold still (`still` on `ScreenStage`) and are drawn at four times their size and shrunk, or their letters lose their tops to rounding. A TV on its side stands in a paper box.
- **A choice stays put after a save.** React resets a form once its action is done; `look-picker.tsx` keeps the radios at what was picked, so saving twice never undoes the look.
- **Good news comes to the owner.** "Your menu is on your TV." appears above the step where the TV was connected, so the page moves to it, unless a field is in use. It asks once about today's special; "Not now" ends it for good.
- **Hindi names have room.** A restaurant's name sits at 1.15 line height on Today, and has space above and below its line on the TV, or the vowel signs are cut off.

## Sales and stock

- **Where they are.** No seventh tab. Orders ends in one card of plain rows (Bills, Sales, Past orders, Setup), so today's orders keep the page. Owner-only pages say so in one sentence to staff who open the address.
- **Sales** (`/studio/sales`, `src/features/orders/components/sales`): the answer comes first, as one Archivo figure, one sentence that compares it, and the sum behind it laid out like a paper bill. Nothing on the page is a chilli button, because nothing has to be done. Each section opens with its answer in words ("Busiest from 1 to 2 pm: ₹4,200 from 12 bills."). Money below zero is ink, with a minus.
- **A chart is a list with bars** (`bar-rows.tsx`). Every figure is written out, and a 6px square bar in ink shows its size beside the others. Only the row the section's sentence names is chilli. No axis, legend, tooltip or chart library: a screen reader and an eye get the same words. `NamedBars` is for names that can be long, `LineBars` for hours and days.
- **A month is a calendar** (`month-days.tsx`): seven cells across, edge to edge in its card so each is 44px wide on a 360px phone, each filled in paper 2 as high as the day was good. Weekends read straight down.
- **Stepping through days, weeks and months** (`period-bar.tsx`): the bar is there before the figures are. An arrow with nowhere to go stays, greyed, so nothing moves under a thumb. Steps replace the page, so Back leaves in one tap.
- **Past orders** (`/studio/orders/past`): a row a day, then a row an order, and a paid order opens its bill. Dishes get a line each, because a dish's name can have a comma in it.

## What TVs played (MT-31)

`/studio/tvs/plays`, owners only: a page of a register, not a dashboard. No charts, no colour, no arrows up or down.

- **Words:** a play is one slide shown to its end. Copy says "played" and never viewed, seen or reached, because the TV can't know who looked (`src/features/plays/components/words.ts`, checked by a test).
- **Computer:** a table with a column for each day, today last, and a bold total. **Phone:** a block for each row with its week in seven small cells, four to a line when a day passes a lakh. Nothing scrolls sideways.
- **Zeros** are a dim "0", and the foot of the page says what a zero means. A removed promo or dish stays, dimmed, so the total still adds up.
- **A row** is one target, edge to edge. It opens a sheet with each TV's total and its hours in the order of the day. The hour with the most plays is filled with ink and named in words; when hours tie, none is.
- **Empty** says why: nothing has played yet, or nothing in these 7 days, when the file still has the month.

## Kitchen display

`/k/<link>` (`src/features/orders/components/kitchen`, `kitchen.css`). A cook with wet hands glances from two metres and knows what to make next.

- **Paper tickets on a night rail.** Kitchens are bright or dim, so one ground has to work in both. The rail is night, so a wall screen doesn't glare in a dim kitchen and an empty board goes quiet; the tickets are paper with ink, the strongest contrast there is under tube lights. The work is the only thing lit.
- **Next is a place, not only a label.** It is always top left, about twice the size of the rest, under a chilli band that says "Make this next", with the only chilli button on the board. A ticket better held for a while says "Next, but wait" on a plain band, with the time to start. The rest of the queue is under it in order, on paper 2. What is on now is to the right.
- **Nothing moves under a finger.** Places change only between touches (700ms after the finger lifts). A cooking ticket keeps its column until it leaves. A finished one holds its slot for five seconds as "Done. Undo". A tap on a ticket that moved in the last 350ms, or a second tap on the same ticket within 600ms, is dropped. The rules are pure and tested (`board-view.ts`).
- **Four signals, one meaning each:** chilli band is next, leaf button is done, a glow bar is a guest's note and nothing else, and a hazard stripe with "Late 4 min" is late, so late reads without colour.
- **Messages cover the totals, never push.** Sound off, a tap that wasn't saved and "Reconnecting" sit over the foot, so no ticket shifts. Undo sits in the top bar (under the thumb on a phone) for 30 seconds.
- **Hindi names are large,** because many cooks read them first.
- **One layout for every screen.** All sizes are in rem and the root size grows with the screen; every target is 64px or more. A phone stacks it: next, cooking, then the rest.
- **Cancel, "We're out of this" and payment ask first.** The cancel reasons are written for the guest, who reads them.

## The guest's phone and the kiosk

`/t/<link>`, `/o/<secret>` and `/kiosk/<token>` (`src/features/orders/components/{guest,kiosk}`, `guest.css`, `kiosk.css`). A guest orders in under a minute on their own phone, then puts it down until the food is ready.

- **The order is a paper slip.** Slip white on paper, dotted leaders between dish and price, a torn edge at the foot. The same slip carries the order, its progress and, on the kiosk's start screen, dishes printing from the restaurant's own menu. The page itself stays paper and hairlines.
- **The number is the picture.** On the order page it fills the width, because the guest reads it across a counter. The rule under each dish fills as the kitchen works.
- **Ready turns the page on.** The page fills with leaf from one bright line, like a TV switching on, and the browser's bar follows. Leaf means done everywhere, so chilli stays for the one action. If the kitchen undoes Ready, the page goes back to paper and says "Nearly there."
- **Find it fast.** A menu of 12 dishes or more has a "Find a dish" box, and one with both kinds has "Veg only", which turns leaf when it's on. The kiosk has "Veg only" and no box, since typing there is slow. Neither is remembered.
- **One chilli action a screen.** "Add" is outlined. Bestseller is outlined with a small chilli square here, not filled as on the TV, so it never competes with "See your order".
- **Say where to pay.** An unpaid order says it under its total: "Pay at the counter." for takeaway, "Pay the staff when you’re ready." at a table. The kiosk's last screen names the amount. With Pay first, the headline says it instead.
- **Trouble sits where it happened.** A sold-out dish is struck through in the slip with Remove beside it; a new total is on the button ("Place order for ₹85"); a pause takes the place of the bar at the foot.
- **Say only what the phone can do.** Sound and staying awake are offered as what they are; a notification only where the browser allows one.
- **The kiosk is the same menu, grown.** `kiosk.css` raises the root size so every target is 64px or more. Categories stand on the left; the slip stands on the right on a wide screen and behind a bar on a tall one. "Still there?" comes after 60 seconds, and nothing about a guest is ever stored.

## Screen

Rules and reasons are in [docs/screen-design.md](docs/screen-design.md). The implementation:

- **One stylesheet for every screen:** `src/features/screen/screen.css`, imported by `globals.css` for the site and the owner app, and built into the standalone TV player (`src/player/player.css`, with the fonts self-hosted in `public/fonts`).
- **Container units.** `.scr` is a size container; every size is in `cqmin` (the screen's short side) or `cqh`/`cqw`. The same CSS fits a 4K TV, a phone preview and the small TVs on the home page.
- **The brand on every theme:** the TV wears the site's language whatever colours the owner picks. Archivo for the restaurant name, promo headlines and the Spotlight dish; Archivo set narrow (`--scr-narrow`, 68%) for category headings, prices and names over 24 characters; Geist for dish names and lines (Mukta for Devanagari); Geist Mono for labels, badges, "Sold out", the tax note and "Goes well with". Hairline rules (`--scr-hair`, about 2px on a 1080p TV) under the header and each heading, between columns and as dotted leaders; crosshair marks where the header's rule ends and on a big dish's frame; square corners everywhere.
- **Two themes, both the brand, colours only** (`themes.ts`): Paper, the default (the site's ink on paper, chilli prices), and Night (the demo device's night: paper text on #0f0e0d, glow prices, the same chilli accent). Chalk, Neon and Fresh were retired on 2026-10-20: screens saved with them, and old `?theme=` links, read as Night (Chalk, Neon) or Paper (Fresh) through `upgradeThemeId`. The site shows Paper everywhere. `themes.test.ts` checks item text at 7:1 or more, prices and secondary text at 4.5:1 or more, and that a theme sets nothing but colours.
- **Badges:** square Geist Mono labels. Bestseller is filled with the accent (ink text on chilli), New is filled with ink, Chef's pick, Spicy and Jain option are outlined in ink, price colour and dim.
- **Promos:** side and hero promos are framed cells with a 1cqmin accent rule along the top; the label is a filled accent box (ink for New; outlined for Festival and Scan), an ad's label an outlined one, and no label when it would only repeat the line. A deal shows the menu price struck through beside its price; a QR says "Scan with your phone camera" under it; a promo with an end shows "Ends in 40 min" in a mono box in its last three hours, counted in minutes. The ticker is a square accent band.
- **Marks:** FSSAI veg (green circle in a green square) and non-veg (brown triangle in a brown square), always on white.
- **Dishes:** a framed square cell (hairline, panel fill) holds the owner's photo, or the dish emoji in the demo. No glows or circles.
- **The 3D demo's TV** (`src/components/demo/cafe/tv-canvas.ts`) draws the same Split screen on a canvas from the same sizes in cqmin as `/screen/demo?layout=split`. Change both together. Its side card plays only the chai and samosa combo, with a photo, so a sold-out dish visibly takes the combo down.
- **Motion:** each new slide enters once (fade and rise); the hero dish bobs gently; the ticker scrolls. Reduced-motion settings stop all of it.

## Tracker

Ported from the Fundraise tracker: Notion-like notebook paper with light and dark modes (`--tk-*` tokens). It uses Mukta for headings instead of the site's display face.
