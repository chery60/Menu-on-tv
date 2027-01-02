# From ordering to a POS

Written 29 December 2026 by Product, from [D5](decisions.md). It covers what comes after ordering ([MT-107](prd/mt-107-ordering-end-to-end.md)), in build order. Each card in the tracker needs its own PRD before anyone builds it. No dates: each phase was to start when the one before it had been used in a real restaurant; D10 moved phases 2 and 3 forward.

## Where we are
1 January 2027.

| What | Where |
| --- | --- |
| Ordering from a phone, kitchen displays and the kiosk (MT-107 and its parts) | On `main` and live since 29 December. Not tried on a real phone or tablet yet |
| Rush hour, counter orders (MT-111), one bill for a table (part of MT-103), payments (MT-113) | Built on `feature/counter-billing`, waiting for the founder's review |
| Receipt printing (MT-114) | Built on `feature/receipt-printing`. No real printer tried |
| Billing without internet (MT-115) | Built on `feature/offline-counter`, waiting for the founder's review |
| Bills with GST details (MT-112) | Bills exist without tax details. The GST part isn't started: it waits for the accountant |
| Sales and past orders (MT-117, MT-94), stock and recipes (MT-116), moving an order (MT-103) | PRDs approved ([D10](decisions.md)), to be built from `feature/back-office`. Moving an order comes last, if there's time |
| The owner's UPI (MT-93), ready numbers and wait times (MT-40, MT-41) | PRDs approved (D10). UPI must not go live until sign-in codes are sent (MT-14), and needs the founder's ₹1 test |
| Staff roles and shifts (MT-118) | PRD approved, design in [ADR-017](architecture.md). Built after tonight's branches are joined, with its own security review. Must not go live before MT-14 |

Each branch is built on the one above it. Only ordering is on `main`. The founder asked for phases 2 and 3 before a real restaurant has used phase 1 (D10). That is still the test that counts.

## The phases

| Phase | What a restaurant gets | Cards | Depends on |
| --- | --- | --- | --- |
| **1. Billing** | Staff take an order at the counter, make the bill for an order or a whole table, and record cash, UPI or card. Bills print, and the counter keeps working when the internet drops. After this, a small restaurant shouldn't need its old POS. | MT-111 counter orders, MT-103 orders by table, MT-112 bills and GST invoices, MT-113 payments, MT-114 printing, MT-115 offline | Ordering; an accountant's check before MT-112 starts |
| **2. Inventory** | Say what goes into a dish once. Sales take it off the stock, the owner is warned before it runs out, and each dish shows what it costs. | MT-116 inventory and recipes | Counter orders, so every sale is counted |
| **3. Back office** | Sales by day, dish and way of paying, with a file for the accountant. Roles, shifts and a counted cash drawer. | MT-117 reports, MT-118 roles and shifts | Bills and payments |
| **4. The rest** | Payments that confirm themselves, on the phone and the kiosk. Ready messages by SMS or WhatsApp. Orders sent to another POS, for owners who keep one. | MT-97, MT-95, MT-105 | Outside accounts, below |

**Small ordering cards that go in between** (D10 brought them forward): ready numbers on the TV (MT-40), the owner's UPI link (MT-93) and wait times (MT-41).

**Not on a card:** taking orders from delivery apps. It needs those companies to give us access. We'll add it if the founder wants it.

## What has to change for billing
- **Orders are deleted after 30 days (D3).** Bills, payments and reports need records of their own that last longer, without keeping anything about the guest that they don't need.
- **Menu prices already include tax.** The bill has to show tax without changing what the guest pays.
- **Combo and happy-hour prices** are charged on the phone, the kiosk and the counter (MT-111), so a bill never says more than the TV.

## GST: what must be checked, and with whom
We don't write tax rules from memory, and no card states one. Before MT-112's PRD is approved, a **chartered accountant who files GST for restaurants** answers these in writing, checked against the current rules on the government's GST sites. The answers go in `docs/decisions.md`.

1. What must a guest's bill show, for each way a restaurant can be registered, and for one that isn't registered?
2. How is tax worked out when the menu price includes it? Does it differ for eat in, takeaway, packing or service charges, and discounts? How is the total rounded?
3. How must bills be numbered? What about two counters, a new financial year, or bills made while offline?
4. How is a bill cancelled, corrected or refunded?
5. How long must bills be kept, and in what form?
6. When does a bill need the guest's details, for example for a business? We promise no guest accounts, and no phone number to place an order.
7. Must any restaurant report its bills to a government system, and do the rules ask anything of us as the software maker?
8. What should the monthly file for the accountant hold (MT-117)?

A **lawyer** should read our terms before the first real bill: who is responsible if a bill is wrong, and what we promise about keeping records.

## What only the founder can decide
1. **What ordering costs (MT-104).** Product recommends free until our own billing (MT-33) exists, then a price per restaurant, not per screen. The rest of the POS can be priced when MT-112 has a PRD.
2. **Two web push keys on Netlify (MT-96),** so a locked phone hears that the food is ready.
3. **Which accountant and lawyer.** Bills are built without tax details (D7). Tax details wait for this.
4. **Do we still connect to other POS companies (MT-38, MT-105) and sell through them (MT-56)?** The Pro plan on our site promises prices and sold-out from the owner's POS. Product recommends keeping MT-38 for owners who won't switch, and doing it after phase 1.
5. **A payment gateway account (MT-97).** Product recommends waiting until payments recorded by staff work in a real restaurant.
6. **Two or three receipt printers to test with (MT-114),** bought or borrowed.
