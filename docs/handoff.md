# Handoff: 1 January 2027

Written by Product for HQ, the founder and whoever picks the work up next. Decisions are in [decisions.md](decisions.md), the plan for the counter is in [roadmap-pos.md](roadmap-pos.md), and the tracker holds the cards. The note from 15 November is in git: `git show 6fca17b:docs/handoff.md`.

## In one line

Fixes for TVs, promos and pasted menus are live. The counter, money, stock, staff and the rest of v0 are built and checked, run only on the founder's computer, and wait for sign-in codes (MT-14).

## Live

Since 1 January 2027, 22:28 IST: `main` at 366a1a8 (#65, from `hotfix/live-4` at fc19250). It has ordering (MT-107), live since 29 December, and these fixes:

- Every dish shows on Split and L-bar (MT-28).
- A price taken back doesn't come up later (MT-23).
- TVs keep up by themselves, and only a removed link stops one (MT-21, MT-23, MT-26).
- Pasted menus keep their veg marks (MT-18).
- Headlines keep words whole (MT-26, MT-28).

## Built, not live

`next/all` at 6fca17b, running only on the founder's own computer (port 4354).

| What | Cards |
| --- | --- |
| Counter orders, billing, payments | MT-111, MT-113 |
| Printing | MT-114 |
| Billing without internet | MT-115 |
| Sales and past orders | MT-117, MT-94 |
| Stock and recipes | MT-116 |
| Moving an order to another table | MT-103 |
| The owner's own UPI | MT-93 |
| Ready numbers and wait times | MT-40, MT-41 |
| Staff roles and shifts | MT-118 |
| Calories and allergens on the TV | MT-29 |
| What each TV played | MT-31 |
| Demo mode for reps | MT-35 |
| Sign-up funnel for the team | MT-36 |

HQ's record of the checks at 6fca17b: the gate passed (5,173 tests, 137 site checks), QA passed, and all 49 offline checks passed.

**None of it may go live before MT-14,** sending sign-in codes by email or SMS. Today the code shows on the screen, so anyone who knows an owner's email or number can sign in as the owner. With this version they could also reach the money, the staff and the UPI ID.

## Not tested by anyone

A real TV, a real phone, a receipt printer, a UPI app, or Safari.

## Before it goes live

1. MT-14: the founder picks and opens the email or SMS account.
2. **Join `main` into `next/all` first.** `next/all` doesn't contain the 33 commits that went live with #65. Some of those fixes are in it in another form. A trial merge conflicts in 29 places, mostly the TV screen files and the menu import. Resolve it by hand, then run the gate and QA again: what passed was 6fca17b, without `main`.
3. Try it on a real TV, a phone, Safari and a receipt printer. The founder makes the ₹1 UPI test, because agents never spend money.

## Later, in this order

1. Make the play counts easier to find.
2. Keep a category on one page when it fits.
3. Remove the blank grey cell on Today for cashier and kitchen.
4. Handle very long words on Spotlight.
5. Show the TV's name on the TV after connecting.
6. Name a demo on the Funnel page when it was on air before its owner signed in.
7. Split the data kept in one document into tables, before there are many restaurants.

## Tracker

- **Done:** MT-23 live TV updates, MT-99 confirming a changed price, MT-108 the kitchen's cooking order.
- **In review:** every card in the table above. Their "Done when" lines are ticked only where a card already had its own evidence.
- **Not moved:** MT-25, MT-34 and MT-98 also have finished work in `next/all` (`feature/menu-finish`), and their notes don't say so yet. HQ to confirm what QA passed.

## Waiting on the founder

Sign-in codes (MT-14), the ₹1 UPI test (MT-93), an accountant for GST bills and the accountant's file (MT-112, MT-117), a receipt printer to test with (MT-114), and an AI key for menus from a photo and Hindi drafts (MT-19, MT-28, MT-35).
