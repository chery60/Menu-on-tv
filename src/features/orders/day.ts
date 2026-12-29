import { localClock } from '@/lib/local-date';
import type { OrderRefusal } from './contract';
import { ORDER_CAPS, type OrderSource } from './schema';

/** The ordering day, order numbers and caps (D3). Pure, so both kinds of storage count the same way. */

/** The ordering day turns over at 04:00 outlet time: the small hours belong to the night before. */
const CUTOFF_MINUTE = 4 * 60;
const DAY_MS = 24 * 60 * 60_000;

export function businessDay(now: Date, timeZone: string): string {
  const { today, minute } = localClock(now, timeZone);
  return minute >= CUTOFF_MINUTE ? today : new Date(Date.parse(`${today}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

/** One past the day's highest number, from the start number, skipping numbers still open from an earlier day. */
export function nextNumber(startNumber: number, highestToday: number, stillOpen: readonly number[]): number {
  let number = Math.max(startNumber, highestToday + 1);
  while (stillOpen.includes(number)) number += 1;
  return number;
}

const BUSY: OrderRefusal = { kind: 'busy', message: 'Lots of orders are waiting right now. Please order at the counter.' };

/** `waiting` counts orders nobody has started: from the same table, reception or kiosk, and in the whole restaurant. */
export function capRefusal(source: OrderSource, waiting: { readonly here: number; readonly restaurant: number }): OrderRefusal | null {
  return waiting.here >= ORDER_CAPS[source] || waiting.restaurant >= ORDER_CAPS.restaurant ? BUSY : null;
}
