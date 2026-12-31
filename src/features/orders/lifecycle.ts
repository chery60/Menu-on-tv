import { formatRupees } from '@/features/screen/loop';
import type { DoneBy } from './done-by';
import type { SaleRefusal } from './offline-contract';
import { isOver, type Order, type OrderLine, type OrderMove } from './schema';

/** How an order moves (MT-107): every tap and every clock rule, as pure functions that return a new order. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** An unpaid order from a restaurant that asks to be paid first closes after this. */
export const UNPAID_CLOSES_MS = 15 * MINUTE;
export const READY_COMPLETES_MS = 45 * MINUTE;
export const UNFINISHED_ENDS_MS = 6 * HOUR;
/** An hour early, so nothing outlives 24 hours between hourly sweeps (D3). */
export const FORGET_MS = 23 * HOUR;
/** Nobody is still waiting for food that was sold without internet longer ago than this (MT-115). */
const COOK_WITHIN_MS = 2 * HOUR;
export const DELETE_AFTER_MS = 30 * 24 * HOUR;

export const ALREADY_MOVED = 'This order has already moved.';
const NOTHING_LEFT = 'We’ve run out of what you ordered.';
const NOT_PAID = 'It wasn’t paid for in time.';

/** A problem the person who tapped can act on; its message is ready to show. */
export class OrderingError extends Error {
  /** `refusal`: the details, for a sale made without internet (MT-115). */
  constructor(
    message: string,
    readonly refusal?: SaleRefusal,
  ) {
    super(message);
    this.name = 'OrderingError';
  }
}

export const isAwaitingPayment = (order: Order): boolean => order.payFirst && order.paidAt === null && !isOver(order.state);

/** Nobody has started it, paid for it or moved it to another table, so it can go without asking anyone. */
export const isUnclaimed = (order: Order): boolean => order.state === 'placed' && order.paidAt === null && !order.firstTable;

/**
 * What the restaurant owes the guest: what was dropped or cancelled after they paid and since the last refund. An order
 * the clock ended isn't cancelled: at a counter without a kitchen display nobody marks food made (D10).
 */
export function refundPaise(order: Order): number {
  if (!order.paidAt) return 0;
  if (order.payment) return owedOf(order, order.payment);
  const settledAt = order.refundedAt ?? order.paidAt;
  const dropped = order.lines.filter((line) => line.state === 'unavailable' && line.doneAt !== null && line.doneAt > settledAt);
  const unsettled = order.state === 'cancelled' && (order.refundedAt === null || (order.endedAt ?? '') > order.refundedAt);
  return totalOf(dropped) + (unsettled ? order.totalPaise : 0);
}

/** What they paid, less what the food they still get was worth at the price they paid, less what they already have back. */
function owedOf(order: Order, { billedPaise, paidPaise, refundedPaise }: NonNullable<Order['payment']>): number {
  const kept = order.state === 'cancelled' || billedPaise === 0 ? 0 : Math.round((order.totalPaise * paidPaise) / billedPaise);
  return Math.max(0, paidPaise - kept - refundedPaise);
}

/** What it is called on paper printed without internet. */
export const refOf = (order: Order): string | undefined => order.offline?.ref ?? order.paperRef;

export const totalOf = (lines: readonly OrderLine[]): number => lines.reduce((sum, line) => sum + line.paise * line.quantity, 0);

/** The order's state, total and times after its lines changed. A line that ran out counts for nothing. */
export function withLines(order: Order, lines: readonly OrderLine[], at: string): Order {
  const left = lines.filter((line) => line.state !== 'unavailable');
  const startedAt = order.startedAt ?? (left.some((line) => line.state !== 'waiting') ? at : undefined);
  const changed = { ...order, lines: [...lines], totalPaise: totalOf(left), startedAt, updatedAt: at };
  if (left.length === 0) return { ...changed, state: 'cancelled', reason: NOTHING_LEFT, readyAt: null, endedAt: at };
  if (left.every((line) => line.state === 'done')) return { ...changed, state: 'ready', readyAt: order.readyAt ?? at };
  return { ...changed, state: startedAt ? 'preparing' : 'placed', readyAt: null };
}

function moveLine(line: OrderLine, type: 'start' | 'done' | 'undo', at: string): OrderLine {
  if (type === 'start' && line.state === 'waiting') return { ...line, state: 'cooking', startedAt: at };
  if (type === 'done' && (line.state === 'waiting' || line.state === 'cooking')) return { ...line, state: 'done', startedAt: line.startedAt ?? at, doneAt: at };
  if (type === 'undo' && line.state === 'done') return { ...line, state: 'cooking', doneAt: null };
  if (type === 'undo' && line.state === 'cooking') return { ...line, state: 'waiting', startedAt: null };
  return line;
}

function dropLine(order: Order, lineId: string, at: string, by: DoneBy | undefined): Order {
  const line = order.lines.find((entry) => entry.id === lineId);
  if (line?.state === 'unavailable') return order;
  if (!line || line.state === 'done' || isOver(order.state)) throw new OrderingError(ALREADY_MOVED);
  // The dish has run out, so it goes wherever the guest asked for it, whatever the size or note.
  const ranOut = (entry: OrderLine): boolean => entry.itemId === line.itemId && (entry.state === 'waiting' || entry.state === 'cooking');
  // `doneAt` is when the dish left the kitchen's hands, so a refund can tell whether that was after the guest paid.
  const left = withLines(order, order.lines.map((entry) => (ranOut(entry) ? { ...entry, state: 'unavailable', doneAt: at, offBy: by } : entry)), at);
  return left.state === 'cancelled' ? { ...left, cancelledBy: by } : left;
}

export const rupeesText = (paise: number): string => `₹${formatRupees(paise / 100)}`;

/** Refuses when the amount changed after staff saw it. */
export function sameAmount(what: string, seen: number, now: number, refusal?: SaleRefusal): void {
  if (seen !== now) throw new OrderingError(`${what} is now ${rupeesText(now)}. Check it, then tap again.`, refusal);
}

/**
 * One tap on one order. Start, done and undo cover many orders at once, so they leave an order they can't change as
 * it is (over, waiting for payment, or already there); the rest say the order has already moved.
 */
export function applyMove(order: Order, move: OrderMove, now: Date, by?: DoneBy): Order {
  const at = now.toISOString();
  const over = isOver(order.state);
  switch (move.type) {
    case 'start':
    case 'done':
    case 'undo': {
      if (over || isAwaitingPayment(order)) return order;
      const lines = order.lines.map((line) => (move.lineIds.includes(line.id) ? moveLine(line, move.type, at) : line));
      return lines.some((line, index) => line !== order.lines[index]) ? withLines(order, lines, at) : order;
    }
    case 'unavailable':
      return dropLine(order, move.lineId, at, by);
    case 'complete':
      if (order.state !== 'ready') throw new OrderingError(ALREADY_MOVED);
      return { ...order, state: 'completed', endedAt: at, updatedAt: at };
    case 'reopen':
      if (order.state !== 'completed') throw new OrderingError(ALREADY_MOVED);
      // Ready from now, or the 45-minute rule would complete it again at once.
      return { ...order, state: 'ready', readyAt: at, endedAt: null, updatedAt: at };
    case 'cancel':
      if (over) throw new OrderingError(ALREADY_MOVED);
      return cancelled(order, move.reason, at, by);
  }
}

const cancelled = (order: Order, reason: string, at: string, cancelledBy: DoneBy | undefined): Order => ({ ...order, state: 'cancelled', reason, cancelledBy, readyAt: null, endedAt: at, updatedAt: at });

/** The guest may cancel until the kitchen starts. */
export function cancelByGuest(order: Order, now: Date): Order {
  if (order.state !== 'placed') throw new OrderingError('The kitchen has already started your order. Ask the staff if you need to change it.');
  return cancelled(order, 'You cancelled this order.', now.toISOString(), { kind: 'guest' });
}

const hasWords = (order: Order): boolean => order.pickupName !== '' || order.lines.some((line) => line.note !== '');
const after = (time: string, ms: number): number => Date.parse(time) + ms;

interface Due {
  readonly at: number;
  readonly apply: (order: Order, at: string) => Order;
}

const end =
  (state: 'completed' | 'closed', reason: string | null) =>
  (order: Order, at: string): Order => ({ ...order, state, reason, endedAt: at, updatedAt: at });

const forget = (order: Order): Order => ({ ...order, pickupName: '', lines: order.lines.map((line) => ({ ...line, note: '' })) });

/** The next thing the clock does to this order, if any. A guest's words go by the order's age, whatever its state (D3). */
function nextDue(order: Order): Due | null {
  const ends = isOver(order.state) ? null : nextEnd(order);
  const forgets = hasWords(order) ? { at: after(order.placedAt, FORGET_MS), apply: forget } : null;
  return ends && forgets ? (ends.at <= forgets.at ? ends : forgets) : (ends ?? forgets);
}

/** How the clock ends an order that isn't over. */
function nextEnd(order: Order): Due {
  if (isAwaitingPayment(order)) return { at: after(order.placedAt, UNPAID_CLOSES_MS), apply: end('closed', NOT_PAID) };
  if (order.state === 'ready' && order.readyAt) return { at: after(order.readyAt, READY_COMPLETES_MS), apply: end('completed', null) };
  // From when the kitchen got it: a payment sent late can bring back an old order (MT-115).
  return { at: after(order.queuedAt ?? order.placedAt, UNFINISHED_ENDS_MS), apply: end(order.paidAt === null ? 'closed' : 'completed', null) };
}

/** When the clock next changes this order: what the sweep looks for. */
export function nextTickAt(order: Order): string | null {
  const due = nextDue(order);
  return due ? new Date(due.at).toISOString() : null;
}

/** The order as the clock leaves it at `now`. Applied on every read, so nothing waits for the sweep to be true. */
export function tick(order: Order, now: Date): Order {
  const due = nextDue(order);
  return due && due.at <= now.getTime() ? tick(due.apply(order, new Date(due.at).toISOString()), now) : order;
}

export const canStillCook = (soldAt: Date, now: Date): boolean => now.getTime() - soldAt.getTime() <= COOK_WITHIN_MS;

/** Handed over at `at` without a tap from the kitchen. */
export function asServed<O extends Omit<Order, 'number'>>(order: O, at: string): O {
  return {
    ...order,
    state: 'completed',
    reason: null,
    lines: order.lines.map((line) => (line.state === 'unavailable' ? line : { ...line, state: 'done', startedAt: line.startedAt ?? at, doneAt: line.doneAt ?? at })),
    queuedAt: order.queuedAt ?? at,
    startedAt: order.startedAt ?? at,
    readyAt: order.readyAt ?? at,
    endedAt: at,
    updatedAt: at,
  };
}

export interface PaidOffline {
  readonly takenAt: Date;
  readonly told: boolean;
  readonly now: Date;
}

/**
 * An order as its payment finds it when that was taken without internet and arrives later (MT-115). The clock may have
 * closed the order before it heard: the money was taken, so it isn't closed. A Pay first order reaches the kitchen now,
 * unless the kitchen was told or it is too late to cook. Anything else is as it was.
 */
export function asPaidOffline(order: Order, { takenAt, told, now }: PaidOffline): Order {
  const at = takenAt.toISOString();
  const closedUnpaid = order.state === 'closed' && order.paidAt === null;
  if (!closedUnpaid && !isAwaitingPayment(order)) return order;
  // The kitchen has had this one since it was placed. Nobody tapped it to the end.
  if (!order.payFirst) return asServed(order, order.endedAt ?? at);
  if (told) return asServed(order, at);
  return canStillCook(takenAt, now) ? { ...order, state: 'placed', reason: null, endedAt: null } : { ...asServed(order, at), servedUntold: true };
}
