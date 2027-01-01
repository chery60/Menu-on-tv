# Checks of happy-hour and combo prices (MT-111)

A real Chrome, a café of its own and "Combo and happy-hour prices" in `docs/prd/mt-111-counter-and-bills.md`. The café, its server and the line that can be cut are those of `../offline/`, whose README says what they need. Build the commit to check, and the one from before this work for `none` and `oldcopy`, each in a folder of its own.

`APP_DIR=<build> NEW_DIR=<the same> PREVIOUS_DIR=<the build before> QA_WORK=<work folder>/ QA_PORT=4389 node checks.mjs <checks>`. With no name, all of them run. Pictures are in `<work folder>/shots/`.

| Check | What it proves |
|---|---|
| `one` | One number in the list, the sheet, the basket, the order and the bill, on a phone, the kiosk and the counter |
| `endphone` `endkiosk` `endcounter` `endsent` | The end, with the list, a sheet and an order open: all go back without a reload, and nobody is charged a price that wasn't shown |
| `missed` | A guest who adds a dish after the end, or reloads, and hasn't opened the order |
| `news` `newsadd` `newsopen` | The counter's line when a price changes under an order: one dish, several, up, down, on an open order, without internet |
| `cut` `oldcopy` | The counter without internet: the start, the end, a combo, and a device copy from the version before |
| `soldout` | A dish that sells out goes back to its menu price, and its combo isn't named |
| `none` | Without promos every page is as it was, to the pixel |
| `slip` | The kiosk's first slip, with a price for one size |
| `long` | Long and Hindi names at 320 and 360 px, and on the kiosk |
| `heard` | What a screen reader says, and how the old and new price look |

The rules are also checked without a browser in `src/features/orders/verify-deal-prices.test.ts`.
