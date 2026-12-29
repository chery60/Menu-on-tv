import { instantAt, localClock } from '@/lib/local-date';
import type { OrderRefusal } from './contract';
import { ORDER_CAPS, ORDER_RATES, type Order, type OrderSource } from './schema';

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

/** An unpaid order stays in view at least this long, so a table that ate before 4 am can pay after it. Short enough that last night's dinner is never on this morning's bill. */
const PAYABLE_MS = 6 * 60 * 60_000;

/** Finished orders from then on can still be paid for. */
export const payableSince = (now: Date, timeZone: string): Date => new Date(Math.min(dayStart(now, timeZone).getTime(), now.getTime() - PAYABLE_MS));

/** One past the day's highest number, from the start number, skipping numbers still open from an earlier day. */
export function nextNumber(startNumber: number, highestToday: number, stillOpen: readonly number[]): number {
  let number = Math.max(startNumber, highestToday + 1);
  while (stillOpen.includes(number)) number += 1;
  return number;
}

const BUSY: OrderRefusal = { kind: 'busy', message: 'Lots of orders are waiting right now. You can order here again in a few minutes, or ask at the counter.' };

export interface OrderCounts {
  /** Orders nobody has started, from the same table, reception or kiosk. */
  readonly here: number;
  /** Orders nobody has started in the whole restaurant. */
  readonly restaurant: number;
  /** Orders placed from the same table, reception or kiosk in the last 10 minutes, whatever became of them. */
  readonly recent: number;
}

/** How many orders nobody has started, from one place and in all. */
export function waitingFor(sourceId: string, orders: readonly Order[]): Pick<OrderCounts, 'here' | 'restaurant'> {
  const waiting = orders.filter((order) => order.state === 'placed');
  return { here: waiting.filter((order) => order.sourceId === sourceId).length, restaurant: waiting.length };
}

/** Everywhere a guest orders from. The counter has no caps. */
export type GuestSourceKind = Exclude<OrderSource, 'counter'>;

/** `maxWaiting` is the owner's limit for the whole restaurant. */
export function capRefusal(source: GuestSourceKind, { here, restaurant, recent }: OrderCounts, maxWaiting: number): OrderRefusal | null {
  return here >= ORDER_CAPS[source] || restaurant >= maxWaiting || recent >= ORDER_RATES[source] ? BUSY : null;
}
