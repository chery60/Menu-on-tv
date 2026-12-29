import type { CheckIns } from './board';
import type { OrderRefusal } from './contract';
import { capRefusal, nextNumber, waitingFor } from './day';
import type { PushTarget } from './push-target';
import { isOver, type Order, type OrderState } from './schema';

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
  /** Orders that finished in one of these states since a moment, newest first; a null limit gives all of them. */
  finished(restaurantId: string, since: Date, states: readonly OrderState[], limit: number | null, now: Date): Promise<readonly Order[]>;
  /** Finished orders from any day that still owe a guest money. */
  owed(restaurantId: string, now: Date): Promise<readonly Order[]>;
  /** Changes these orders together, or none if the change throws. Ids from another restaurant are skipped. */
  change(restaurantId: string, orderIds: readonly string[], change: (order: Order) => Order, now: Date): Promise<readonly Change[]>;
  /** Where to send the ready alert; null stops it. False once the order is over or unknown. */
  setPush(secretHash: string, push: PushTarget | null): Promise<boolean>;
  checkIn(restaurantId: string, deviceId: string, now: Date): Promise<void>;
  checkIns(restaurantId: string): Promise<CheckIns>;
  /** Saves what the clock did, for every restaurant: closes, cleared names and notes, and 30-day deletes. Leaves nothing due. */
  sweep(now: Date): Promise<void>;
}

export interface PlaceRequest {
  readonly order: Omit<Order, 'number'>;
  readonly secretHash: string;
  readonly startNumber: number;
  /** Orders that may wait before guests are asked to hold on. Null for staff, whose orders no limit stops. */
  readonly maxWaiting: number | null;
}

export type PlaceOutcome = { readonly ok: true; readonly order: Order } | { readonly ok: false; readonly refusal: OrderRefusal };

export interface Change {
  readonly before: Order;
  readonly after: Order;
  readonly push: PushTarget | null;
}

export interface PlacedSoFar {
  /** The restaurant's orders, with at least every open one. */
  readonly orders: readonly Order[];
  readonly highestToday: number;
  /** From the new order's own table, reception or kiosk within the rate window, cancelled ones included, test ones not. */
  readonly recent: number;
}

/** The new order with its number, or a refusal at a cap. Both kinds of storage call this while nobody else can place. */
export function admit({ order, startNumber, maxWaiting }: PlaceRequest, { orders, highestToday, recent }: PlacedSoFar): PlaceOutcome {
  const open = orders.filter((other) => !isOver(other.state));
  const refusal = maxWaiting === null || order.source === 'counter' ? null : capRefusal(order.source, { ...waitingFor(order.sourceId, open), recent: order.test ? 0 : recent }, maxWaiting);
  if (refusal) return { ok: false, refusal };
  return { ok: true, order: { ...order, number: nextNumber(startNumber, highestToday, open.map((other) => other.number)) } };
}
