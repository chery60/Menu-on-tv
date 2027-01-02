---
title: "Receipt printing from the browser, and proving it without a printer"
author: Chery60
date: 2026-12-30
branch: feature/receipt-printing
cost: { minutes: 1, tokens: 0 }
touches:
  - docs/prd/mt-114-receipt-printing.md
  - src/features/orders/components/kitchen/use-ticket-printer.test.ts
  - src/features/orders/components/printing/printer-setup.tsx
  - src/features/orders/print/escpos.ts
  - src/features/orders/print/print.test.ts
  - ".serena/.gitignore"
  - ".serena/project.yml"
  - docs/architecture.md
  - docs/roadmap-pos.md
  - src/app/studio/bills/page.tsx
---

## Decided
- MT-114 prints from the page: Web Serial for Bluetooth, WebUSB for a cable, no helper app and no package. The slip is drawn on a canvas and sent as a picture (GS v 0), because printers' own letters have no rupee sign and no Hindi.
- The port is opened for each slip and closed after. A Web Lock covers look, print and note down, so two tabs print a dish once.
- Feeding is its own command (ESC d) before the cut. A printer without a cutter may ignore the whole cut command, and the last lines would stay under the tear edge.
- Close the writer before the port. Closing the port first can drop bytes that haven't left.

## Tried and ruled out
- Automatic retries on every 25 second refresh: with the printer off they would keep it busy. Only a new dish, or Try again, tries again.
- WebUSB on Windows: Windows' own driver holds the printer.

## Watch out
- Printers can only be connected on https or localhost. A phone on the computer's 192.168 address can't.
- A kitchen display gets orders only while it is visible, so a hidden tab prints when it is opened again. In a headless check, bring each display to the front before counting slips.
- To prove it without hardware, put a pretend serial port and USB printer on navigator before the page loads, collect the bytes, decode the GS v 0 bands to a PBM and look at it. The pretend port must lose bytes when it is closed before its writer, or it hides that mistake.
- No real printer has been tried. Unknown: whether Chrome keeps a Bluetooth printer allowed after a restart, and how fast cheap ones take a picture.
