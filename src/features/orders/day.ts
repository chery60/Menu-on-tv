import { instantAt, localClock } from '@/lib/local-date';
import type { OrderRefusal } from './contract';
import { ORDER_CAPS, ORDER_RATES, type OrderSource } from './schema';

/** The ordering day, order numbers and caps (D3). Pure, so both kinds of storage count the same way. */

/** The ordering day turns over at 04:00 outlet time: the small hours belong to the night before. */
const CUTOFF_MINUTE = 4 * 60;
const DAY_MS = 24 * 60 * 60_000;

export function businessDay(now: Date, timeZone: string): string {
  const { today, minute } = localClock(now, timeZone);
  return minute >= CUTOFF_MINUTE ? today : new Date(Date.parse(`${today}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

/** When the ordering day at `now` began. An order counts in the day it ends in. */
export const dayStart = (now: Date, timeZone: string): Date => new Date(instantAt(`${businessDay(now, timeZone)}T04:00`, timeZone));

/** One past the day's highest number, from the start number, skipping numbers still open from an earlier day. */
export function nextNumber(startNumber: number, highestToday: number, stillOpen: readonly number[]): number {
  let number = Math.max(startNumber, highestToday + 1);
  while (stillOpen.includes(number)) number += 1;
  return number;
}

const BUSY: OrderRefusal = { kind: 'busy', message: 'Lots of orders are waiting right now. Please order at the counter.' };

export interface OrderCounts {
  /** Orders nobody has started, from the same table, reception or kiosk. */
  readonly here: number;
  /** Orders nobody has started in the whole restaurant. */
  readonly restaurant: number;
  /** Orders placed from the same table, reception or kiosk in the last 10 minutes, whatever became of them. */
  readonly recent: number;
}

export function capRefusal(source: OrderSource, { here, restaurant, recent }: OrderCounts): OrderRefusal | null {
  return here >= ORDER_CAPS[source] || restaurant >= ORDER_CAPS.restaurant || recent >= ORDER_RATES[source] ? BUSY : null;
}
