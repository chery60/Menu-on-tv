# Checks of paying by the owner's UPI (MT-93)

A real Chrome, a café of its own and `docs/prd/mt-93-owners-upi.md`. Every QR code is read back from the pixels that a phone or a printer would show, never from the page's words. The café, its server and the line that can be cut are those of `../offline/`, whose README says what they need.

1. Build the commit to check in a folder of its own (`git archive <commit> | tar -x`, `npm ci`, `npm run build`), and the version before it for `versions` and `asbefore`.
2. Make a work folder with puppeteer-core in it (as `../offline/README.md` says) and compile the reader into it: `swiftc -O decode.swift -o <work folder>/decode`. It uses macOS Vision, so this runs on a Mac only.
3. `APP_DIR=<build> PREVIOUS_DIR=<the build before> QA_WORK=<work folder>/ QA_PORT=4389 node checks.mjs <checks>`. With no name, all of them run. Pictures of every screen are in `<work folder>/shots/`.

| Check | What it proves |
|---|---|
| `setup` | Refused IDs, the code to check, removing it; staff get nothing |
| `sheet` `deals` `happyhour` `table` | The code asks for what the bill then says, to the paisa; Record stays where it was |
| `moving` `movingtable` `movingmix` `movingoff` `movingrace` `movingaway` | A code on the sheet never keeps an old total: down, up, twice, a new round, paid elsewhere, cancelled, moved, a mix, a discount, and picked as it changes |
| `steady` | A code that is right stays while the sheet looks for changes |
| `movingcut` `amount` | Without internet the last code stays; Amount to pay follows by itself |
| `keys` | Enter in a mix shows the code first; the line under it is whole with less motion |
| `paper` | The slip on a 58 mm roll, by the browser and by a receipt printer, also with the longest names |
| `guest` `leaks` | The guest's link and Copy; who never gets the UPI ID |
| `cut` `versions` | Without internet, and with a device's copy from the version before or after |
| `none` `asbefore` | Without a UPI ID nothing is different |
| `log` | The UPI ID is in nothing the server says. Run it with `QA_DEV=1` too, for the development server |
| `lock` | A hosted site that shows sign-in codes takes no UPI ID. Run it alone, with `VERCEL=1 SIGN_IN_CODES_ON_SCREEN=true` |
| `tv` | Ready numbers (MT-40) leave a TV's menu alone, on the player from the version before too |

`movingaway` needs a build where an order can move to another table. `QA_DEV=1` runs the development server instead, to read its log; what the server says is kept in `<work folder>/server.log`.

It never opens a UPI link. Paying for real is the founder's check.
