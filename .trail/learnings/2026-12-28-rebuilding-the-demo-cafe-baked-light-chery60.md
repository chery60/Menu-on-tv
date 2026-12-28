---
title: "Rebuilding the /demo café: baked light maps, live effects and the traps"
author: Chery60
date: 2026-12-28
branch: design/demo-cafe
cost: { minutes: 1, tokens: 9476 }
touches:
  - DESIGN.md
  - docs/architecture.md
  - docs/decisions.md
  - docs/demo-cafe.md
  - src/app/(marketing)/demo/page.tsx
  - src/app/(marketing)/pages.css
  - src/app/(marketing)/site.css
  - src/components/demo/cafe-demo.tsx
  - src/components/demo/cafe/scene.ts
  - src/components/demo/cafe/tv-canvas.ts
---

## Decided
- The /demo café bakes its still light in Blender (three light maps: lamps, TV, moon) and mixes them live, so the TV can light the room alone. Moving speculars, the counter mirror, cones and steam are live. See docs/demo-cafe.md.
- Light maps are 8-bit AVIF storing the cube root of light / range. AVIF at quality 74, 4:4:4, was about 40% smaller than WebP 92 for the same look.
## Tried and ruled out
- Square-root coding of the light maps: dark walls showed compression blocks.
- The Browser pane for frame timing: it runs as a throttled background page. Use headed Chrome at the real pixel ratio.
## Watch out
- A planar mirror reads its own render target while drawing itself: set its texture uniform to null during the reflection pass.
- Declaring both backdrop-filter and -webkit-backdrop-filter made the CSS build drop the blur. Declare only backdrop-filter.
- A template literal class with an empty last part leaves a trailing space and fails exact-class tests (promo-looks.test.ts failed on main for this).
