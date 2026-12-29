import type { CheckIns } from './board';
import type { OrderRefusal } from './contract';
import { capRefusal, nextNumber } from './day';
import type { PushTarget } from './push-target';
import { isOver, type Order } from './schema';

/**
 * Storage boundary for orders and device check-ins (ADR-010): a table in Postgres on Netlify, a JSON file locally.
 * Every order comes back as the clock leaves it at `now` (see `tick`), whether or not a sweep has run.
 */
export interface OrdersRepository {
  /** Places an order once: the same secret again gives back the first one. Caps and the number are settled together. */
  place(request: PlaceRequest, now: Date): Promise<PlaceOutcome>;
  bySecret(secretHash: string, now: Date): Promise<Order | null>;
  /** Everything not finished, oldest first, whatever day it is from. */
  open(restaurantId: string, now: Date): Promise<readonly Order[]>;
  /** An ordering day's finished orders, newest first. */
  finished(restaurantId: string, businessDay: string, limit: number, now: Date): Promise<readonly Order[]>;
  /** Changes these orders together, or none if the change throws. Ids from another restaurant are skipped. */
  change(restaurantId: string, orderIds: readonly string[], change: (order: Order) => Order, now: Date): Promise<readonly Change[]>;
  /** Where to send the ready alert; null stops it. False once the order is over or unknown. */
  setPush(secretHash: string, push: PushTarget | null): Promise<boolean>;
  checkIn(restaurantId: string, deviceId: string, now: Date): Promise<void>;
  checkIns(restaurantId: string): Promise<CheckIns>;
  /** Saves what the clock did, for every restaurant: closes, cleared names and notes, and 30-day deletes. Runs after each order write. */
  sweep(now: Date): Promise<void>;
}

export interface PlaceRequest {
  readonly order: Omit<Order, 'number'>;
  readonly secretHash: string;
  readonly startNumber: number;
}

export type PlaceOutcome = { readonly ok: true; readonly order: Order } | { readonly ok: false; readonly refusal: OrderRefusal };

export interface Change {
  readonly before: Order;
  readonly after: Order;
  readonly push: PushTarget | null;
}

/** The new order with its number, or a refusal at a cap. Both kinds of storage call this while nobody else can place. */
export function admit({ order, startNumber }: PlaceRequest, orders: readonly Order[], highestToday: number): PlaceOutcome {
  const open = orders.filter((other) => !isOver(other.state));
  const waiting = open.filter((other) => other.state === 'placed');
  const refusal = capRefusal(order.source, { here: waiting.filter((other) => other.sourceId === order.sourceId).length, restaurant: waiting.length });
  if (refusal) return { ok: false, refusal };
  return { ok: true, order: { ...order, number: nextNumber(startNumber, highestToday, open.map((other) => other.number)) } };
}
