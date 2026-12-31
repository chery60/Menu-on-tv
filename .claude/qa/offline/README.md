# Browser checks for billing without internet (MT-115)

42 checks written from the PRD's "How we'll know it works": a real Chrome, a production build and a line to it that can be cut. Not Chrome's own offline switch, which doesn't reach the service worker.

## Run it

1. Export the commit you are checking, so nobody's unfinished work gets in, and build it:

   ```sh
   mkdir -p /tmp/offline-build && git archive <commit> | tar -x -C /tmp/offline-build
   cd /tmp/offline-build && npm ci && npm run build
   ```

2. Put `puppeteer-core` in the work folder. The app doesn't use it, so it isn't in `package.json`:

   ```sh
   npm install --prefix /tmp/offline-work puppeteer-core@24
   ```

3. From this folder:

   ```sh
   APP_DIR=/tmp/offline-build QA_WORK=/tmp/offline-work node checks.mjs             # all, about 50 minutes
   APP_DIR=/tmp/offline-build QA_WORK=/tmp/offline-work node checks.mjs 5 7 change  # only these
   ```

`APP_DIR` is this repository when you leave it out, and `QA_WORK` is `menuontv-offline` in the system's temporary folder. The run uses ports 4395, 4396 and 4496: `QA_PORT=4380` moves them to 4380, 4381 and 4481. `CHROME` names another Chrome, and `NEXT_DIST_DIR` a build in another folder than `.next`.

## What it says

- **PASS**, or **FAIL**: an answer was wrong, with what was expected and what came.
- **STOPPED**: something the check needs isn't on the page, often because its words changed. They are all in `words.mjs`: `PRD` holds the PRD's own words, so a change there is a finding.
- **BROKE**: the script itself failed.

`torn` fails today, and that is a finding: when the line goes while a refresh is arriving, the live page turns into Next's black "This page couldn't load". Nothing is lost, and Reload opens the page for a cut.

Pictures go to `shots/<check>/` in the work folder. Each run starts a made-up café at 1:05 pm on 30 December 2026 (`seed.mjs`), with sign-ins made up there. It never reads `data/`. It stops only what it started.

It can't check Safari, a real printer or a really slow line. PRD check 23 needs a person.
