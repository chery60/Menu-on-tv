# Pay by the owner's UPI

Status: approved
Tracker: MT-93
Surface: owner app (orders setup, the counter), guest's phone, printed slip

## What it is
Most guests pay by UPI. They pay straight to the restaurant's own UPI ID with the exact amount already filled in, from their phone or by scanning a QR at the counter. The money never passes through us, and we never see whether it arrived.

## Who uses it
The owner sets it up once. Staff show the QR and mark orders paid. The guest pays.

## What it does
- **Setup, on Orders setup beside Bills.** "UPI ID" and "Name guests see", filled in with the restaurant's name. It says "Copy it from the UPI QR on your counter or your UPI business app. Guests will see it, so don't use a personal one." It can be skipped, changed or removed.
- **Check it before guests do.** After saving, a QR with no amount: "Scan this with your own phone. Your UPI app shows whose account it is. You don't have to pay."
- **At the counter:** in the payment sheet, tapping UPI shows a QR for exactly what is due, after any discount. With "A mix", it is for the UPI part. Under it: "Check your own UPI app or sound box, not the guest's screen, then record it." Recording it stays the same tap as today.
- **On paper and on the Amount to pay page:** the same QR for the total, with "Scan to pay ₹340 by UPI". A bill never has one: it's paid.
- **On the guest's order page:** "Pay ₹340 by UPI" opens their UPI app. Under it, always, the UPI ID and the amount, each with Copy, because many iPhones don't open these links. Then "Paid? Show the staff. They'll mark it here."
- **When it shows:** once the kitchen starts the order, and at once for one waiting for payment (Pay first). An order still in the queue can be cancelled, so its guest isn't asked for money yet. A served order that isn't paid still shows it. A paid, cancelled, closed or free one doesn't.
- **What the owner sees in their UPI app:** the note "Order 42", or "Table 4, orders 41, 42" for a bill of several.

## Design
**The job.** A guest pays the right amount to the right account without anyone typing it, and staff record it with the tap they already know.

**Direction.** The code is a tool on the counter, not a payment screen: black on white, as large as the space allows, with one plain line under it. Nothing here is green or ticked, because nothing here knows that the money came. No new colours. The one new piece is a QR code (`billing/qr-code.tsx`), drawn the same way in all three places.

**Setup (`billing/upi-settings.tsx`), a card just above Bills.** Two fields and Save, and one line that says leaving it empty changes nothing. No checklist step, badge or reminder anywhere else.
- *Empty:* the name is filled in with the restaurant's.
- *Saved:* the check code sits beside the form on a computer and under it on a phone, with the ID it is for. It is always drawn from what is saved, never from what is being typed. An owner setting up on the phone they would scan with is told to use a second phone or a screenshot. Remove asks first.
- *Refused:* the reason under Save. *Can't be set yet:* the reason in place of the fields; an ID that is already saved still shows, with Remove.

**The payment sheet (`payment-sheet.tsx`).** The code comes between the ways to pay and Record.
- *Size:* the sheet's full width on a phone (320px on a 360px one, about 5 cm), less only if the phone is too short to show the code, its line and Record together. On a computer it is 256px with the words beside it.
- *Record stays under the same thumb.* While there is a code, Record and the row under it stick to the foot of the sheet, where they were. Tapping UPI brings the code into view; typing never scrolls.
- *The code is always for what Record will record.* It shows only when Record can be tapped. With a discount that has no reason yet, a mix that doesn't add up, or an amount we just refused as out of date, an empty frame of the same size says "The QR code shows when the amount is right." So nobody scans ₹2 on the way to ₹206, and nothing jumps.
- *When the order changes under it:* the sheet looks every 5 seconds while a code shows. The code goes at once and its place says "The total changed. It's now ₹300." with "Show what changed", which brings the new total and a new code, with "Now ₹300. It was ₹340." under it. Paid, cancelled, moved or a new round for the table: the same, and it says which. No answer from us: the code stays. What staff typed never moves.
- *Out of sight:* with a mix, the code can be under the fold. "Show the QR code" then sits above Record.
- *A mix:* the code comes once a UPI amount is typed, and its line names that part: "Scan to pay ₹206 by UPI".
- *Without internet:* the same.

**On paper and Amount to pay (`receipt.tsx`, `bill.css`).** The code sits under "Scan to pay ₹340 by UPI", as wide as a 58 mm roll prints (48 mm), and never splits across pages. On the screen it fills the slip, so a guest can scan it there.

**The guest's page (`guest/pay-by-upi.tsx`).** "Pay ₹340 by UPI", then "Or copy these into your UPI app." with the UPI ID and the amount in large text, each beside its own Copy button, then "Paid? Show the staff. They'll mark it here."
- *Where:* on the slip under the total, where the page already says where to pay. With Pay first, paying is all there is to do, so it comes right under the headline, which says "Pay ₹340 now." instead of sending the guest to the counter.
- *One chilli button:* while it can be paid, "Notify me" and "Turn on sound" are outlined.
- *Copy:* the button says "Copied" for a moment, in ink. If the phone refuses, it says to press and hold, and the text is selectable.
- *After tapping the link:* nothing changes until staff record it.
- *Long names and IDs* wrap anywhere; Copy keeps its size.
- *No UPI ID, paid, cancelled, closed or free:* the page as it is today.

## The link
From NPCI's "UPI Linking Specifications", version 1.6, November 2017, section 1.2 and note 4 ([copy](https://www.labnol.org/files/linking.pdf); NPCI's own site refused our request, the copy is marked draft, and we found no newer version).

`upi://pay?pa=<UPI ID>&pn=<name>&tr=<reference>&tn=<note>&am=<340.00>&cu=INR&mode=<04 link, 01 QR>`

- `pa`, `pn` and `mode` are mandatory. `am` and `tr` are too when the amount is set. The amount has two decimals, and without `mam` the app must not let the guest change it.
- `tr` is the first order's number and its day, like `42-20270101`. Without internet the order has no number yet, so it is the order's own reference on its paper, like `KTP-1`.
- A space is `%20`, never `+`. Every value is percent-encoded.
- `sign` and `orgid` are left out. Signing needs keys that only the owner's bank can register. The spec says apps then warn that the source couldn't be verified and ask for the passcode; that is expected.

## Data it touches
Two optional settings, with the ordering settings: the UPI ID and the name. Payments, bills and reports don't change: UPI taken at the counter is already recorded there.

## Rules and edge cases
- **We never say a payment was checked,** on any page or slip. The guest's page says "Paid" only once staff recorded it.
- **Only an owner** can see the setup or change the UPI ID, also by calling the action: whoever changes it gets the money.
- **Not on the live site until sign-in codes are sent by email (MT-14).** The live site shows them on screen, so anyone who knows an owner’s email could put in their own UPI ID. The app enforces this itself: while a hosted site shows codes on the screen, saving a UPI ID is refused, and setup says why.
- **A UPI ID** is letters, numbers, dots, hyphens or underscores, then @, then letters and numbers. An email address is refused: "That's an email address. A UPI ID looks like name@bank."
- **No UPI ID:** everything stays as it is now, and guests pay at the counter.
- **The total changes** (a dish ran out, staff added one): the link and QR follow. If the guest already paid the old amount, staff settle the difference; we can't see it.
- **A code on a screen never asks for an amount we know is old.** While the payment sheet shows one, it keeps checking the order. When the total changes, the code goes within about 10 seconds and the sheet says the new total, with "Show what changed" to bring the new code: it is never swapped without a word, since a guest may be scanning it. The same if the order was paid, cancelled or moved. The Amount to pay page follows by itself. If the internet drops, the last code stays. A printed one can't change, and has its amount beside it.
- **Paying twice:** the page can't know the guest paid until staff record it, so "Paid? Show the staff" sits beside the button from the start.
- **Without internet,** the counter's sheet and slips make the same QR on the device, from its saved copy. The guest's phone uses its own mobile data. Staff still need some phone or sound box that is online to see the money; if not, take cash. A device that saved its copy before the UPI ID was set shows no QR.
- **UPI IDs never appear in our server logs,** and are sent to a guest's phone only with an order it can pay.
- **Test orders** never show it.

## Not in this version
Knowing by itself that a guest paid, and refunds (MT-97). A guest's "I've paid" button: it would look like proof. A QR on the kiosk's screen: its slip opens the order page, which has the link. Several UPI IDs. A sticker to print with the ID.

## Slices
1. **Platform:** `src/features/orders/upi.ts` (the link and the ID's check; pure, works in the browser), `settings.ts`, the owner's action, the link on `GuestOrder` (`contract.ts`, `guest-view.ts`), on the amount to pay (`billing.ts`) and in the offline copy, optional so an older copy still reads; a QR row in `print/slip.ts` and `print/draw.ts`.
2. **Design:** setup in `components/billing/`, the QR in `payment-sheet.tsx` and `receipt.tsx`, `components/guest/status-page.tsx` and `order-copy.ts`.

## How we'll know it works
1. Save a UPI ID on Orders setup, and the QR there reads back with that ID, the name and no amount. Setup says where to find the ID and that guests will see it.
2. "name@gmail.com" and "name" are refused with a reason. Removing the ID puts everything back to paying at the counter.
3. In the payment sheet for ₹340, tap UPI: the QR reads back with `pa`, `pn`, `am=340.00`, `cu=INR`, `mode=01` and the order's number in the note. Give 10% off: it reads `am=306.00`. Split it, ₹100 cash and the rest UPI: `am=206.00`.
4. A table with orders 41 and 42: one QR for both, and the note names both.
5. The Amount to pay page and its printed slip have the same QR. It reads from paper 58 mm wide. A bill has none.
6. A guest's order in the queue shows no UPI. When the kitchen starts it, the link shows within 10 seconds. A Pay first order shows it at once.
7. The guest can copy the UPI ID and the amount, and the copied amount is only the number.
8. When a dish runs out, the guest's link and the counter's QR have the new total. A payment sheet that was already open takes its old code away and says the new total; an open Amount to pay page shows the new code.
9. After the link is tapped, nothing on the guest's page says paid. Staff record it: it says paid and the link is gone.
10. A name with a space, "&" or Hindi reads back exactly.
11. With the internet off at the counter, the sheet and the slip still show a QR with the right amount and the order's own reference.
12. With no UPI ID, the sheet, slip and guest's page are as they were.
13. Staff can't change it, even by calling the action. A paid, cancelled, closed, free or test order never sends the ID to the guest's phone.
14. Place, pay and change orders with a UPI ID set, then search the server's logs: it isn't there.
15. On a hosted site with sign-in codes on the screen, saving or changing a UPI ID is refused with the reason, also by calling the action. Removing one works. On a computer at home it can be set.
16. **The founder, once (agents never spend money):** pay ₹1 from GPay, PhonePe and Paytm on Android, by the link and by the QR, to a business UPI ID. If an app refuses, note its words; `tr` is the first thing to leave out. If it still refuses, send the ID with a plain `@` instead of `%40`.
