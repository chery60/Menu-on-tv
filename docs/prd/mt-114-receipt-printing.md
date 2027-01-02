# Print bills and kitchen tickets

Status: built, waiting for the founder's review (D8). No real printer tried yet
Tracker: MT-114
Surface: owner app, kitchen display

## What it is
A small receipt printer at the counter prints a bill in one tap. One in the kitchen prints each new order by itself, for cooks who want paper on the rail. No app to install.

## Who uses it
Owners and staff at the counter, and cooks. The owner connects a printer once on each device.

## Which printers and devices
A web page can reach a receipt printer in two ways. Both need Chrome or Edge.

| Way | Android | Windows | Mac, Linux, Chromebook |
| --- | --- | --- | --- |
| **Bluetooth** (pair it in the device's settings first) | Chrome 138 or newer | yes | yes |
| **USB cable** | yes | no: Windows keeps the printer for itself | yes, unless the system already uses it |

iPhone, iPad, Safari and Firefox have neither. There, and for any printer we can't reach, **Print** opens the browser's own print window, as today. Wi-Fi printers need a helper app, so they wait.

The page must be on a secure address (https), or on the computer that runs it. A phone or tablet opening a test copy by its number (`http://192.168…`) can't connect a printer, and the page says so.

## What it does
**Connecting.** "Connect a receipt printer" on the Bills page and on the kitchen display: pick Bluetooth or USB, pick the printer, pick the paper (80 mm or 58 mm), print a test slip. It is remembered on that device only. "Forget this printer" undoes it.

**Bills.** With a printer connected, "Print" on a bill, on the amount to pay and right after a payment prints straight away. Nothing prints by itself at the counter.

**Kitchen tickets.** On by default once a kitchen display has a printer, with a switch.
- A ticket prints when an order joins that display's queue: number, table or takeaway, time, dishes with size, Hindi name and note. No price and no guest name.
- **Each dish prints once,** through reloads and lost internet. Orders that came while the display was away print when it is back. Orders already on screen when the printer is connected don't.
- Dishes added later print alone, headed "Added to order 13".
- "Print again" is under Problem on each ticket.
- A dish a cook has already started from the screen doesn't print: they have seen it.
- A display prints while it is on the screen, as it only gets orders then. Tickets that came in while it was hidden print when it is opened again.
- If a display that is off comes back after another one covered for it, both may print the same dish. A second slip is better than none.
- Test orders print, marked as a test.

**When it doesn't work.** The kitchen shows "Not printed: order 13" with Try again, until it is printed or put aside. The counter says so and offers the browser's print window. If the printer says it is out of paper, the message says that. We say "sent to the printer", never "printed", because printers don't tell us. Orders never wait for a printer: the screen is always the full list.

## Design
Existing owner cards and kitchen dialogs. On paper: the order number is the biggest thing, then quantities and dishes; notes are in a box. The bill has the same words in the same order as the one on screen.

## Data it touches
Nothing on the server. The device keeps which kind of printer, its paper width, the switch, and the ids of the last 600 dishes printed.

## How it prints
The page draws the slip and sends it as a black and white picture. Printers' built-in letters have no ₹ and no Hindi, and differ from brand to brand; a picture comes out the same on all of them.

## Not in this version
Wi-Fi and network printers; opening the cash drawer; a logo; printing a slip when an order is cancelled; printing a bill without being asked.

## How we'll know it works
1. A bill's slip has the same lines and amounts as the bill on screen, with ₹ and Hindi, at 80 mm and 58 mm, and long names wrap.
2. An order prints one ticket, and none again after a reload, a reconnect or a second tab.
3. A dish added to an order prints alone. Bringing back a finished order prints nothing.
4. With two stations on two displays, each prints only its own dishes.
5. Connecting a printer in the middle of a rush doesn't print the orders already on screen.
6. If the printer is off, the kitchen says which order wasn't printed, and Try again prints it once.
7. On a browser with no printer access, nothing about connecting is offered beyond saying what is needed, and Print still opens the browser's window.
8. **On real printers (waiting on the founder):** two or three common models, at 58 and 80 mm, with what worked written here before it is promised to owners.
