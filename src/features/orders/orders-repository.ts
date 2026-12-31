import type { Bill, BillPayment } from './bill';
import type { CheckIns } from './board';
import type { OrderRefusal } from './contract';
import { capRefusal, nextNumber, waitingFor } from './day';
import type { PushTarget } from './push-target';
import type { Refund, Settlement } from './settle';
import { isOver, type Order, type OrderState } from './schema';

/**
 * Storage boundary for orders and device check-ins (ADR-010): a table in Postgres on Netlify, a JSON file locally.
 * Every order comes back as the clock leaves it at `now` (see `tick`), whether or not a sweep has run.
 */
export interface OrdersRepository {
  /** Places an order once: the same secret again gives back the first one. Caps and the number are settled together. */
  place(request: PlaceRequest, now: Date): Promise<PlaceOutcome>;
  bySecret(secretHash: string, now: Date): Promise<Order | null>;
  /** The hash of each of these orders' secrets, by order id. Ids from another restaurant are left out. */
  secretHashes(restaurantId: string, orderIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** Everything not finished, oldest first, whatever day it is from. */
  open(restaurantId: string, now: Date): Promise<readonly Order[]>;
  /** Orders that finished in one of these states since a moment, newest first; a null limit gives all of them. */
  finished(restaurantId: string, since: Date, states: readonly OrderState[], limit: number | null, now: Date): Promise<readonly Order[]>;
  /** Finished orders from any day that still owe a guest money. */
  owed(restaurantId: string, now: Date): Promise<readonly Order[]>;
  /** Changes these orders together, or none if the change throws. Ids from another restaurant are skipped. */
  change(restaurantId: string, orderIds: readonly string[], change: (order: Order) => Order, now: Date): Promise<readonly Change[]>;
  /** Makes one bill, its payments and its paid orders together, or none of it. The same key again gives back the first bill. */
  settle(request: SettleRequest, now: Date): Promise<Bill>;
  /** Records a refund with its order, or neither. The same key again changes nothing. False when there is no such order. */
  refund(restaurantId: string, orderId: string, key: string, giveBack: (order: Order) => Refund, now: Date): Promise<boolean>;
  /** With the reference on the guest's paper as its `slip`, also when only its orders have it. So has `billDay`. */
  bill(restaurantId: string, billId: string): Promise<BillWithPayments | null>;
  /** One ordering day's bills, newest first, and the money that moved that day, for whichever day's bill. */
  billDay(restaurantId: string, day: string): Promise<BillDay>;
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

export interface SettleRequest {
  readonly restaurantId: string;
  readonly key: string;
  readonly orderIds: readonly string[];
  /** The first order's table has its other unpaid orders held too, open or finished since then, so a new round is noticed. */
  readonly since: Date;
  /** Runs while the orders are held and nobody can place another. */
  readonly settle: (held: readonly Order[]) => Settlement;
}

export interface BillWithPayments {
  readonly bill: Bill;
  readonly payments: readonly BillPayment[];
}

export interface BillDay {
  readonly bills: readonly Bill[];
  readonly payments: readonly BillPayment[];
}

/** The references that are kept on a bill's orders and not in the bill, by bill id. */
export type Slips = ReadonlyMap<string, string>;

export const withSlip = (bill: Bill, slips: Slips): Bill => {
  const slip = bill.slip ?? slips.get(bill.id);
  return slip ? { ...bill, slip } : bill;
};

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
