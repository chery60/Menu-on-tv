# Stock and recipes

Status: approved
Tracker: MT-116
Surface: owner app

## What it is
Pick the few things you run out of. Say once how much goes into each dish. Every sale takes it off, and Today tells you before it's gone. Track five ingredients and ignore the rest.

## Who uses it
- **Owners:** everything.
- **Staff:** see what's left, record bought, wasted and counted, and mark dishes sold out. They never get recipe amounts, prices or costs, from the page or the server.

## Where it is
No new tab. **Stock** (`/studio/stock`) opens from a link on Menu and from the low stock card on Today. Both show once the restaurant has turned ordering on, because stock moves with orders.

## The first five, in minutes
One ingredient at a time, saved as you go, so stopping halfway loses nothing.
1. **"What do you run out of?"** Tap from common ones (milk, paneer, chicken, eggs, bread, cheese, potato, coffee), each with its unit set, or type a name and pick kg, litre or piece.
2. **"How much is there now?"** One box. "Warn me at" is a second box. Both can wait.
3. **"Which dishes use it?"** The menu to tick, with dishes that have its name in theirs at the top ("Paneer roll") and one tap to tick those. Nothing is ticked for the owner.
4. **"How much in one?"** One box fills every ticked dish and size. Change only the ones that differ. "Save", then "Add another".

The same recipe can be changed from its dish on Stock, with "Copy from" another size or dish.

## Stock
- **The list:** what's low first, then by name. Each says what's left (**"1.2 kg left"**), its warning mark, and how many dishes use it.
- **Bought, Wasted, Count:** three buttons. Each opens the list with a box beside each name; fill the ones you need, leave the rest empty, save once. Opened from one ingredient, it shows only that one. Count says what we expect: "We think 3.2 kg." A count sets what's left; bought and wasted add and take away.
- **An ingredient's page:** what's left, the dishes that use it, and the last 30 days: each purchase, wastage and count with its time and who did it, and one line a day for what dishes used. An owner sees the person as People shows them; staff see "You", "Owner" or "Staff". A wrong number is put right with a count.
- **Price** (owners, optional): rupees for one kg, litre or piece. **A dish** then says "₹28 for what's in its recipe" beside its menu price, for each size, and "Only what you've added here is counted." If one ingredient has no price: "Add a price for bread to see this."
- **States.** Nothing yet: the question in step 1. Not counted: "Not counted yet", never 0, and no warning; what's bought is listed, and the first count starts the number. Loading: grey blocks. An error: "That didn't save. Try again.", with what was typed still there.

## Low stock on Today
An ingredient at or below its mark: "Paneer is low: 400 g left. Used in Paneer roll, Paneer tikka and 1 more." One tap, **"Mark 3 dishes sold out"**, then Undo. It is the same sold out as everywhere: every size, on TVs, phones and the kiosk, until tomorrow. Dishes already sold out aren't counted, and Undo leaves them as they were. Nothing is ever marked by itself. Several low ones are one card, most urgent first.

## Design
**Job:** set up one ingredient in under a minute, then never think about it until it's low. **Direction:** the shelf list taped inside a store cupboard: a name, a number, a tick. One question a screen, and only numbers to type.

**How people get here:** a quiet "Stock" link beside the title on Menu, once ordering is on, with Menu lit in the tabs. The card on Today shows only when something is low. Someone who tracks nothing sees one link and nothing else.

### The first five
A page of its own (`/studio/stock/add`), not a sheet: the number keyboard takes half a 360px phone. Three screens an ingredient, each with its question as the headline.
1. **"What do you run out of?"** Eight framed cells, two across and 56px high, each with its name and unit ("Paneer, kg"). A tap goes straight on. One already tracked is ticked and says "Added". "Something else" opens a name box and three cells: kg, litre, piece.
2. **"How much paneer is there now?"** One large box with the number keyboard up, and beside it a two-cell switch, **kg** or **g**, so nobody types a unit. "Warn me at" is under it, same shape. "Next" is the chilli button; "I'll count later" is a text link.
3. **"Which dishes use paneer?"** Dishes with the name in theirs come first, with one button, "Tick these 3". The rest follow by category, with a search box from 12 dishes. A dish with sizes shows a row for each. Once one is ticked, a bar rises at the foot, above the tabs: "How much in one?", a box in **g**, and the chilli "Save". It fills every ticked row, and each shows its amount at the right. Tapping that amount opens a box for that row alone, and the row keeps its own from then on.
- **A check that catches the usual slip.** Under the amount: "1.2 kg makes about 12." Someone who typed 100 kg sees it before saving. It needs a count and leaves the line out without one.
- **After Save** the first question is back with "Paneer is set: 1.2 kg left, in 3 dishes." above it. "Done" is outlined. Each step is saved when it's left, so closing the page loses nothing, and an ingredient without dishes says "Say which dishes use it" on the list.
- Measured on the built pages at 360px with a script that reads, taps and types at a person's pace: five ingredients in 1 minute 46 seconds, 38 taps and 29 digits, no letters. Someone new will be slower; the five minutes above still has to be shown with a real owner.

### Stock
- **Three framed cells at the top,** 48px high: Bought, Wasted, Count. No chilli: none is more likely than another.
- **The list:** name, and at the right what's left in Archivo. Under the name, "Warns at 500 g, in 3 dishes." A low one comes first, with a chilli square and the word "Low". "Not counted yet" stands where the number would be, in text, never a 0. A row opens the ingredient. "Add an ingredient" is outlined, at the foot, for owners.
- **Bought, Wasted or Count** turns the same list into boxes, in the same order, each with its unit switch. The other rows stay put, so a finger finds what the eye saw. "Save 4" in chilli sticks above the tabs and counts what is filled. Back leaves. In Count, each row says "We think 3.2 kg". Someone else's newer count is a chilli-edged line on that row, with "Use mine" and "Keep theirs".
- **An ingredient:** what's left as the one big figure, the three cells for it alone, the dishes with their amounts, then the last 30 days as plain rows: what, how much with a plus or minus, when, who. Name, warning, price and "Stop tracking" are at the foot, for owners. Stop tracking asks first and names the dishes.
- **A dish:** a line for each ingredient with its amount, "₹28 for what's in its recipe", the menu price beside it, and "Only what you've added here is counted."

### Low stock on Today
One card under Right now, headed "Running low.", a row for each. The sentence in ink, then "Mark 3 dishes sold out", outlined, because New order is Today's chilli button. After the tap the button's place says "3 dishes are sold out until tomorrow." with Undo, and nothing else moves. More than three rows: "See all in Stock". `LowStockCard` takes its data as props, so Today adds one line.

**On a computer:** the list and the opened ingredient sit side by side; the first five keep one narrow column.

**States.** Nothing yet: the first question itself, with "Pick five or fewer. You can stop any time." Staff before an owner starts: "An owner sets up stock." Below zero: the figure with its minus and the sentence under it, no red. Long and Hindi names wrap, and the figure and box keep their column. Loading: grey blocks the shape of rows. Didn't save: the sentence by the button, and every box as it was typed.

**Reuses** `card`, `field`, `label`, `primary`, `quiet`, `textLink`, `Feedback`, `aboveTabBar`, `AskFirst`, and the searchable dish list's pattern from sold out. **New:** the amount box with its unit switch (`amount-box.tsx`), used by all five places a weight is typed.

## What takes stock (ADR-016)
| What happens | Stock |
| --- | --- |
| The kitchen starts a dish, or the order is paid or completed | Taken once, however many of these happen |
| Undo of a start, on an unpaid order | Put back |
| Ran out, or taken off the order | Put back |
| Cancelled, or closed without being paid | Dishes the kitchen had started stay taken; the rest are put back |
| Paid, and nobody marked it made | Stays taken. After 6 hours it completes by itself |
| Sold without internet | Taken when it reaches us, unless the ingredient was counted after the sale |
| A test order, or a dish with no recipe | Nothing |

## Rules and edge cases
- **Stock never stops a sale.** If it can't be saved, the order goes through and stock catches up.
- **Below zero** is shown: "−400 g. More was used than we know about. Did you buy some? Count it." It counts as low if it has a mark.
- **Amounts** are kept in whole g, ml or pieces; people type "2.5 kg" or "400 g". Less than 1 g, or half a piece, is refused with what to type instead. Bought and wasted must be more than zero; a count can be zero.
- **The unit is fixed** once the ingredient is in a recipe or has moved. To change it, add it again.
- **A recipe counts from when it's saved,** new or changed: dishes made before take nothing more. Anything put back returns what it took.
- **Two people at once.** Bought and wasted both count. If someone counted since you opened Count, it says "Counted 2 minutes ago: 3 kg" and asks once before yours replaces it. Both stay in the list. One save sent twice is recorded once.
- **Deleted dish:** its recipe goes; food already on an order still counts. **Renamed dish:** nothing changes. **Renamed, added or removed size:** a recipe whose size is gone is shown to the owner, "This was for Half. Use it for Small?", and until then the new size takes nothing.
- **Deleted ingredient:** asks first, naming its dishes, then leaves their recipes. Its history is kept.
- **Limits:** 100 ingredients, 15 in a recipe, names up to 40 letters and never the same twice, Hindi welcome.
- **A count settles what was made before it.** A dish made before the count changes nothing afterwards, even if it reaches us later (a sale from an internet cut) or is undone. A dish that was paid for but not cooked yet when someone counted leaves the number a little high until the next count.

## Data it touches
A `stock` document (ingredients, recipes, prices), and a movements table with a level for each ingredient, only added to. Reads orders and the menu; writes only the menu's sold-out marks. Nothing about guests.

## Not in this version
Suppliers, purchase orders and what a purchase cost. Expiry dates. Batches made ahead (a pot of gravy). Packets as a unit. Reasons for wastage. Profit and what to feature (MT-52). Marking sold out by itself. Messages to a phone.

## Slices
1. **Platform:** `src/features/stock/contract.ts` (types, landed first), schema, units, the comparison, both kinds of storage and the migration.
2. **Platform:** `src/app/studio/stock/actions.ts`, the reads, and the comparison after each order write, when Stock opens and in the hourly clean-up.
3. **Design:** `src/app/studio/stock/` pages and `src/features/stock/components/`: setup, list, the three buttons, recipes.
4. **Design:** the low stock card, one line in `src/app/studio/page.tsx`, and the link in `src/app/studio/menu/page.tsx`. After the menu work (MT-25, MT-34), which also changes Today.

## How we'll know it works
1. On a phone, someone new adds five ingredients with amounts, marks and recipes for ten dishes in under five minutes, typing only numbers for common ingredients.
2. Leave after the second ingredient: both are there on return.
3. With 100 g of paneer in a roll, starting 2 rolls takes 200 g. Marking them done, paying and completing takes nothing more.
4. A paid order takes its stock before the kitchen starts. Cancel it before it starts: all of it is back.
5. Cancel an unpaid order nobody started: nothing changed. Cancel one with 1 of 2 dishes started: only the started one stays taken.
6. Start then Undo puts it back. The same tap, payment or offline sale sent twice takes it once.
7. Change a roll from 100 g to 150 g after one was started, then undo that one: 100 g comes back. The next takes 150 g.
8. At the mark, the card is on Today with the dishes' names. One tap marks them sold out on the TV, the QR menu and the kiosk. Undo brings back only those.
9. A purchase, a wastage and a count each change what's left, and say who and when.
10. Two phones open Count at 3 kg. One saves 2 kg; the other is told before its 2.5 kg replaces it. Both are listed.
11. Below zero is shown with its message, and the dish can still be ordered and paid for.
12. With stock's storage failing, an order is placed, cooked and paid as usual. Once it works, opening Stock shows the right level.
13. 100 g at ₹400 a kg and 1 bun at ₹8.50 shows ₹48.50. Take the bun's price away: no amount, and it asks for the price.
14. Staff can record and mark sold out. They can't change an ingredient, recipe or price, even by calling the action, and nothing sent to their browser holds a price, cost or recipe amount.
15. "2.5 kg" is 2,500 g and "400 g" is 400 g. "0.5" pieces is refused and says why.
16. A test order and a dish without a recipe take nothing.
17. Rename "Half" to "Small": the owner is asked, and after one tap Small takes what Half did.
18. An ingredient nobody counted says "Not counted yet" and never warns.
19. Sell a roll without internet at 1:00, count 3 kg at 1:30, go back online at 2:00: it still says 3 kg. Sell the next one: 100 g is taken.
20. Another restaurant's owner sees and changes none of it.
