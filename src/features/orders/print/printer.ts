import { useMemo, useSyncExternalStore } from 'react';
import { z } from 'zod';
import type { BoardLine, KitchenBoard } from '../contract';
import { drawSlip } from './draw';
import { slipBytes } from './escpos';
import type { SlipRow } from './slip';
import { startFrom, toPrint, withPrinted, type TicketToPrint } from './tickets';
import { sendBytes, WIRES } from './transport';

/** This device's receipt printer (MT-114): what it is, what it has printed, and one slip at a time across tabs. Kept on the device; the server never hears of it. */

/** Dots across the part of the paper that prints, at 8 to the millimetre. */
export const PAPER_DOTS = { '80 mm': 576, '58 mm': 384 } as const;

const printerSchema = z.object({ wire: z.enum(WIRES), dots: z.union([z.literal(576), z.literal(384)]), tickets: z.boolean() });
export type Printer = z.infer<typeof printerSchema>;

const PRINTER_KEY = 'menuontv.printer';
const PRINTED_PREFIX = 'menuontv.printed.';
const CHANGED = 'menuontv-printer';

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function parsed<T>(schema: z.ZodType<T>, text: string | null): T | null {
  try {
    return text === null ? null : (schema.safeParse(JSON.parse(text)).data ?? null);
  } catch {
    return null;
  }
}

export function savePrinter(printer: Printer | null): void {
  const before = parsed(printerSchema, read(PRINTER_KEY));
  if (printer) window.localStorage.setItem(PRINTER_KEY, JSON.stringify(printer));
  else window.localStorage.removeItem(PRINTER_KEY);
  // Tickets just went on or off: what is on screen by then is not a backlog to print.
  if ((before?.tickets ?? false) !== (printer?.tickets ?? false)) {
    for (const key of Object.keys(window.localStorage)) if (key.startsWith(PRINTED_PREFIX)) window.localStorage.removeItem(key);
  }
  window.dispatchEvent(new Event(CHANGED));
}

function follow(changed: () => void): () => void {
  window.addEventListener('storage', changed);
  window.addEventListener(CHANGED, changed);
  return () => {
    window.removeEventListener('storage', changed);
    window.removeEventListener(CHANGED, changed);
  };
}

/** The printer of this device, kept in step across tabs. Null on the server, and when there is none. */
export function usePrinter(): Printer | null {
  const saved = useSyncExternalStore(
    follow,
    () => read(PRINTER_KEY),
    () => null,
  );
  return useMemo(() => parsed(printerSchema, saved), [saved]);
}

/** One job at a time in this browser, whichever tab it comes from. */
const alone = <T,>(job: () => Promise<T>): Promise<T> => navigator.locks.request(PRINTER_KEY, job) as Promise<T>;

const send = async ({ wire, dots }: Printer, rows: readonly SlipRow[]): Promise<void> => sendBytes(wire, slipBytes(await drawSlip(rows, dots)));

export const printSlip = (printer: Printer, rows: readonly SlipRow[]): Promise<void> => alone(() => send(printer, rows));

/** Displays in one browser that show the same stations share a printer, so they share what is on paper too. */
const printedKey = (board: KitchenBoard): string => `${PRINTED_PREFIX}${JSON.stringify([board.restaurant, ...board.stations])}`;
const printedIds = z.array(z.string());

/** The dishes still to print, or none the first time: a printer connected in a rush starts with the next order. */
export function waitingToPrint(board: KitchenBoard): readonly TicketToPrint[] {
  const printed = parsed(printedIds, read(printedKey(board)));
  if (printed) return toPrint(board, printed);
  window.localStorage.setItem(printedKey(board), JSON.stringify(startFrom(board)));
  return [];
}

export function markPrinted(board: KitchenBoard, lines: readonly BoardLine[]): void {
  window.localStorage.setItem(printedKey(board), JSON.stringify(withPrinted(parsed(printedIds, read(printedKey(board))) ?? [], lines, board)));
}

/** Prints each new ticket and notes it down before the next one, asking again once it has the printer: another tab may have printed them. */
export const printTickets = (printer: Printer, board: KitchenBoard, rowsOf: (ticket: TicketToPrint) => readonly SlipRow[]): Promise<void> =>
  alone(async () => {
    for (const ticket of waitingToPrint(board)) {
      await send(printer, rowsOf(ticket));
      markPrinted(board, ticket.lines);
    }
  });
