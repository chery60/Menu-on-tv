# Field demo mode

Status: approved
Tracker: MT-35
Surface: owner app (rep), TV, team area

Checked against the code on 1 January 2027: a draft is now a restaurant that could take orders and money, so what a rep may touch is spelled out. It must not go on the live site until sign-in codes are sent (MT-14): until then anyone who knows the owner's number could claim the restaurant.

## What it is
A MenuOnTV rep walks into a shop, builds a draft of the owner's own menu on the rep's phone, and shows it on a TV in about a minute. If the owner likes it, the rep hands the draft to the owner's mobile number and the owner carries on from there. This is our main sales channel (`docs/field-kit.md`).

## Who uses it
- **Reps**, MenuOnTV's field team, on their own phone with a demo stick.
- **Owners**, who receive a ready restaurant with their menu and TV.
- **The team**, who add reps and see which rep brought which restaurant.

## What it does
- **Reps** are added in the team area (`/tracker/reps`, behind the team password) by mobile number or email. A rep signs in like an owner and gets a Demos page. A rep's account has no restaurant of its own: someone who owns or works at one can't be made a rep.
- **The rep's demo TV:** the rep pairs their demo stick once, to "My demo TV". It always shows the rep's latest demo, or a standby card with the MenuOnTV name when there's none.
- **New demo:** the shop's name, then the menu: a photo (when the AI key is set), paste, or the sample café menu with the shop's name on it. The demo TV shows it within 10 seconds of saving.
- **The shop's own TV:** connected with the usual `/pair` code, from the draft's TVs tab. It stays with the restaurant after the handover.
- **Hand over:** the rep types the owner's mobile number or email and taps "Hand over". The owner becomes the restaurant's only owner. The rep loses access at once, and the demo TV goes back to standby. When the owner signs in, they land on Today with their menu and any TV already connected. If no TV is, the guided path (MT-34) is there with the menu step done.
- **Demos list:** the rep's open drafts with their age. "Delete" asks first.
- Empty state: "No demos yet. Start one in a shop."

## Design
**Job:** a rep goes from "can I show you something?" to the owner's menu on a TV in about a minute, one-handed, in a busy shop. **Direction:** the owner app with a rep's hat on: the same pages and sheets, plus one clear "this is a demo" band and one way out, "Hand over".

- **Demos page** (`/studio/demos`; a "Demos" tab replaces Today for reps in `owner-frame.tsx`): "Demos." with "Show an owner their menu on a TV in a minute." Then the chilli "New demo", then the rep's open drafts as rows: the shop name, its age ("2 hours old"), "Open", and a text "Delete" that asks first. Empty: "No demos yet. Start one in a shop."
- **New demo** is a `Sheet`: the shop's name, then three choices as `choice` cards: "Photograph their menu" (when it's on), "Paste their menu" and "Start from the sample café". Saving opens the draft's Menu with the paste or sample already in, and the line "On your demo TV in a few seconds."
- **Inside a draft:** a mono band sits under the header on every tab: "Demo for Sharma Sweets", with "Hand over" (chilli) and "All demos" (text). The draft's tabs are Menu, Promos and TVs, the owner's own, so the rep shows the real thing. Orders and Restaurant aren't there; the shop's name is changed from the band.
- **Hand over** is a `Sheet`: "Owner's mobile number or email", then "Sharma Sweets goes to 98765 43210. You won't see it again.", then "These TVs stay with Sharma Sweets" with each connected TV and a "Disconnect" beside it, for a demo stick that was connected by mistake, and "Hand over". Done: "Handed over. Ask them to sign in with that number."
- **The demo TV's standby card:** the TV's night ground, the brand mark and "Your menu, on your TV.", like the pairing screen, with nothing else on it.
- **Reps list** (`/tracker/reps`, team area, the tracker's notebook look): add a rep by mobile number or email. A table shows each rep, their open drafts and restaurants handed over, and "Remove". Contacts show only their last four digits or the email's first letter.

## Data it touches
- **People:** a rep mark on a person (accounts data), set and cleared only in the team area.
- **Restaurants:** a draft mark, the rep who made it and when it was handed over. MT-36's funnel reads this to count restaurants by rep.
- **Screens:** the rep's demo TV, which follows the rep's latest draft rather than one restaurant.
- The owner's number or email, entered at hand over, is stored only as the owner's sign-in, exactly as an invite is today.

## Rules and edge cases
- Up to 20 open drafts per rep (starting value). A draft not handed over within 7 days is deleted, with its menu and TV links.
- **What a rep can't touch in a draft,** also by calling the action: ordering, payments, bills, the owner's UPI ID (MT-93), stock, sales, people and PINs. Money and people are set up by the owner after the handover. So a rep can never leave their own UPI ID in someone's restaurant. They can mark a dish sold out and turn on a TV's ready numbers in their own demo, since both are part of showing it.
- **A rep isn't one of the jobs in MT-118.** It is a mark on the person, checked with the draft's own mark. The permission table gets one column for it.
- A number that already owns a restaurant, or works at one, can't receive a draft (one restaurant per account for now). The rep is told to hand over to another number.
- Only reps see Demos, and every demo action checks the rep mark and that the draft is the rep's own, in `guard.ts`. A draft that was handed over is never a draft again.
- **After the handover a rep sees nothing of the restaurant,** on no screen either. So a rep never gets a TV's link in a draft: "Add screen" and "New link" are refused for reps, also by calling the action. They connect TVs with the code only.
- **An old tab never acts on another demo.** What a rep does carries the demo its page was opened for. If another demo is open by then, it's refused: "You've opened another demo since. Open this one again from Demos."
- **A demo TV without internet** keeps the menu it had at the handover until it's online again. Accepted: it gets nothing newer.
- **No rep starts before slice 4 is in.** Without "My demo TV", a rep could only connect their stick as the shop's own TV.
- **Deleting a draft** takes its menu, photos, promos, TVs, what they played (MT-31) and settings with it. Nothing in the app deletes a restaurant today, so this is new and works on drafts only.
- In production, the owner's sign-in after the hand over needs the email or SMS provider, like every sign-in (MT-14). In development the code shows on the sign-in page, as now.

## Waiting on the founder (D2)
- **Draft from a photo** needs the AI key (as MT-19). Until then reps use paste or the sample menu.
- **Signing in, in production,** needs the email provider (Resend) or the SMS provider (Twilio), as every sign-in does (MT-14).

## Not in this version
- Rep commissions or payouts.
- Rep targets, maps or routes.
- Handing a draft to someone who already has a restaurant.

## Slices
1. **Platform: reps and drafts.** The rep's mark and the draft's (optional fields, so an older version still reads the file) in `src/features/accounts/schema.ts` and `repository.ts`, which draft a rep is in, `guard.ts`, and new `src/app/studio/demos/actions.ts` and `src/app/tracker/reps/actions.ts` (which check the team password themselves). After MT-118's slice 1, which rewrites the guard.
2. **Platform: the hand over and deleting.** The clean-up of drafts older than 7 days joins the hourly one in `netlify/functions`.
3. **Platform: the demo TV** follows the rep's latest draft: `src/features/screens/repository.ts` and `live.ts`.
4. **Design: the Demos page and the team area's reps list.** After slice 1. Owns new `src/app/studio/demos/page.tsx`, `src/app/tracker/reps/page.tsx` and their components, and the rep's tabs in `src/components/owner/owner-frame.tsx`.

## How we'll know it works
As a rep on a 375 px phone, with a TV tab standing in for the demo stick:
1. In the team area, add the rep's email. When the rep signs in, Demos shows. A person who isn't a rep can't open Demos, and calling the demo actions directly is refused.
2. Pair the demo stick to "My demo TV": it shows the standby card.
3. Tap New demo, type "Sharma Sweets" and pick the sample menu: the demo TV shows Sharma Sweets within 60 seconds of tapping New demo, timed.
4. Paste a 10-line menu into the demo: the demo TV shows it within 10 seconds of saving.
5. Connect a second TV tab with the `/pair` code: it plays the draft.
6. Hand over to an email that has no restaurant: the rep can no longer open the draft, the demo TV goes back to standby, and the second TV keeps playing. Signing in as that email lands on Sharma Sweets' Today as its owner, with the menu and the TV there.
7. Hand over to an email that already owns a restaurant or works at one: it's refused with a clear message.
8. The draft shows the rep's name in the team area, and MT-36's funnel counts it under that rep.
9. Set the clock 8 days ahead: a draft that wasn't handed over is gone with its menu, photos and promos, and its TV link stops working. One that was handed over is untouched.
10. A 21st open draft is refused.
11. Once the AI key is set: a draft from a photo of a menu reaches the demo TV within 60 seconds.
12. As a rep inside a draft, call every action for orders, bills, UPI, stock, sales and people: each is refused. After the hand over, every action on that restaurant is.
13. Open demo A's TVs tab, open demo B in another tab, then connect a TV and add a dish from A's tab: both are refused, and B is unchanged.
14. As a rep, call the actions that make or renew a TV's link: each is refused. On the handover sheet, disconnect one of two TVs: after the handover it has stopped and the other plays.
15. Design walks it as a rep in a shop on a 375 px phone and fixes what gets in the way.
