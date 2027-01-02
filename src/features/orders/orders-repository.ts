import { z } from 'zod';
import { billPaymentSchema, billSchema, type Bill, type BillPayment } from './bill';
import type { CheckIns } from './board';
import type { OrderRefusal } from './contract';
import { capRefusal, nextNumber, waitingFor, type OrderingDay } from './day';
import { recordedBySchema } from './done-by';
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
  /** Ids from another restaurant are left out. */
  byIds(restaurantId: string, orderIds: readonly string[], now: Date): Promise<readonly Order[]>;
  /** Everything not finished, oldest first, whatever day it is from. */
  open(restaurantId: string, now: Date): Promise<readonly Order[]>;
  /** Orders that finished in one of these states since a moment, newest first; a null limit gives all of them. */
  finished(restaurantId: string, since: Date, states: readonly OrderState[], limit: number | null, now: Date): Promise<readonly Order[]>;
  /** Finished orders from any day that still owe a guest money. */
  owed(restaurantId: string, now: Date): Promise<readonly Order[]>;
  /**
   * Changes these orders together, or none if the change throws. Ids from another restaurant are skipped.
   * `no-payments`: no payment is taken meanwhile, for a change that puts an order on another table's bill.
   */
  change(restaurantId: string, orderIds: readonly string[], change: (order: Order) => Order, now: Date, during?: 'no-payments'): Promise<readonly Change[]>;
  /** Makes one bill, its payments and its paid orders together, or none of it. The same key again gives back the first bill. */
  settle(request: SettleRequest, now: Date): Promise<Bill>;
  /** Records a refund with its order, or neither. The same key again changes nothing. False when there is no such order. */
  refund(restaurantId: string, orderId: string, key: string, giveBack: (order: Order) => Refund, now: Date): Promise<boolean>;
  /** With the reference on the guest's paper as its `slip`, also when only its orders have it. So has `billDay`. */
  bill(restaurantId: string, billId: string): Promise<BillWithPayments | null>;
  /** One ordering day's bills, newest first, and the money that moved that day, for whichever day's bill. */
  billDay(restaurantId: string, day: string): Promise<BillDay>;
  /** What was sold on these ordering days and the money that moved, all as of one moment, so the two always agree. */
  sales(restaurantId: string, range: SalesRange): Promise<SalesRead>;
  /** The references kept on orders, for the bills of these ordering days. */
  slips(restaurantId: string, from: string, to: string): Promise<Slips>;
  /** These bills, whatever their day. */
  billsById(restaurantId: string, billIds: readonly string[]): Promise<readonly SoldBill[]>;
  /** Every order but tests that ended since a moment, with only what a day's total needs. Its caller adds those the clock just ended. */
  endedSince(restaurantId: string, since: string): Promise<readonly EndedOrder[]>;
  /** The orders but tests that count on one ordering day, which runs from `start` to before `end` (see `countsOn`). */
  endedOn(restaurantId: string, day: OrderingDay, now: Date): Promise<readonly Order[]>;
  /** Everything a shift is made of, as of one moment (MT-118). Test orders aren't in it. */
  during(restaurantId: string, span: Span): Promise<MoneyDuring>;
  /** Only the cash that moved, for a span of any length. */
  cashDuring(restaurantId: string, span: Span): Promise<readonly CashMoved[]>;
  tookCashSince(restaurantId: string, after: string): Promise<boolean>;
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

/** A bill without what is printed at its top and bottom. */
export const soldBillSchema = billSchema.omit({ restaurantId: true, restaurant: true });
export type SoldBill = z.infer<typeof soldBillSchema>;

export const movedPaymentSchema = billPaymentSchema.pick({ billId: true, kind: true, method: true, paise: true, businessDay: true, at: true });
export type MovedPayment = z.infer<typeof movedPaymentSchema>;

export interface SalesRange {
  /** Ordering days, both included. */
  readonly from: string;
  readonly to: string;
  /** Payments from this day on come too, to compare with. */
  readonly paymentsFrom: string;
}

export interface SalesRead {
  readonly bills: readonly SoldBill[];
  readonly payments: readonly MovedPayment[];
  /** The day of the restaurant's first bill, null before there is one. */
  readonly firstDay: string | null;
}

/** After one moment, up to and including another: spans that follow each other share nothing and miss nothing. */
export interface Span {
  readonly after: string;
  readonly until: string;
}

const moment = { at: z.string().transform((at) => new Date(at).toISOString()), paise: z.number().int(), by: recordedBySchema };
const onBill = { billId: z.string(), billNumber: z.number().int() };
/** One thing that happened to money or an order in a span. */
export const happenedSchema = z.discriminatedUnion('what', [
  z.object({ what: z.literal('payment'), ...moment, ...onBill, method: billPaymentSchema.shape.method }),
  z.object({ what: z.literal('refund'), ...moment, ...onBill, method: billPaymentSchema.shape.method }),
  z.object({ what: z.literal('discount'), ...moment, ...onBill, reason: z.string() }),
  z.object({ what: z.literal('cancellation'), ...moment, orderNumber: z.number().int() }),
]);
/** Oldest first. */
export type MoneyDuring = readonly z.infer<typeof happenedSchema>[];
export type CashMoved = Pick<BillPayment, 'kind' | 'paise' | 'at'>;

export type EndedOrder = Pick<Order, 'id' | 'state' | 'totalPaise' | 'businessDay' | 'endedAt'> & { readonly isOffline: boolean };

/** The references that are kept on a bill's orders and not in the bill, by bill id. */
export type Slips = ReadonlyMap<string, string>;

export const withSlip = <Kept extends Pick<Bill, 'id' | 'slip'>>(bill: Kept, slips: Slips): Kept => {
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
