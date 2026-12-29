---
title: "Ordering: the cooking order, and trying it on a real phone"
author: Chery60
date: 2026-12-29
branch: feature/ordering
cost: { minutes: 4, tokens: 0 }
touches:
  - ".serena/.gitignore"
  - ".serena/project.yml"
---

## Decided
- A ticket waits only for slower tickets of its order. Its own start counts towards when it is due, a quicker ticket's start doesn't (QA found an old order passed by a newer one).
- Any browser that becomes a kiosk or a kitchen display by code is signed out of the owner app; "Use this device" lets an owner keep a kitchen display signed in.
- The kitchen's order is first come, first served until the owner sets cooking times: with every category at 8 minutes nothing is quick and nothing is held.

## Tried and ruled out
- Judging a cooking dish late from when it was ordered: in a rush nearly every ticket shows late.

## Watch out
- Trying a production build on a phone over Wi-Fi: the owner must sign in at localhost (the session cookie is secure-only), and cards made there carry localhost, so make guest QR codes with the computer's address.
- Set SIGN_IN_CODES_ON_SCREEN=true to sign in on a local production build. Never on the real site.
- A kitchen display in a hidden tab stops checking in, and guests see "Ordering is paused" about two minutes later.
- In a scripted walk, scroll with behavior 'instant': the pages scroll smoothly, and a tap on a moving page is lost.
