---
title: A new special reaches the TV within 10 seconds only if the stream is faster than its lead
author: Chery60
date: 2026-12-31
branch: feature/menu-finish
cost: { minutes: 323, tokens: 2644656 }
touches:
  - "src/app/api/s/[token]/events/route.ts"
  - src/features/screen/loop.ts
  - next.config.ts
---

- Decided: TV streams check every 2 s and reopen after 1 s, because the side zone counts from SPECIAL_LEAD_MS (3 s) after a special is set. A TV that hears later misses the special's first slide and waits a whole pass.
- Ruled out: raising the lead. With 7-second slides, lead plus one slide must stay under 10 s.
- Watch out: unit tests passed while a real TV took 40.7 s, when its 50-second stream had just ended. Time it on a real /s/<token> page over several minutes.
- Watch out: Next's dev log prints Server Function arguments, and a form action's first one is its last answer (a TV link, a sign-in code). logging.incomingRequests alone doesn't cover it; logging.serverFunctions: false does.
