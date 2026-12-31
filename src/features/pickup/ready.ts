import { isAwaitingPayment, refOf } from '@/features/orders/lifecycle';
import type { Order } from '@/features/orders/schema';
import type { CalledNumber } from '@/features/screens/schema';
import { READY_SHOWS_MS, type ReadyNumber } from './message';

/** Which numbers are up: takeaway orders that are ready, and numbers staff typed. Pure. */

export interface ShowingNumber extends ReadyNumber {
  /** Null for a number somebody typed. */
  readonly orderId: string | null;
}

/** An order with a paper from without internet is left out: its guest knows KTP-1 and never heard our number. */
const isForPickup = (order: Order): boolean => order.state === 'ready' && order.service === 'takeaway' && !order.test && !isAwaitingPayment(order) && !refOf(order);

/** Everything up now, newest first. The same number can be here twice: a till's and one of ours. */
export function showingNumbers(open: readonly Order[], called: readonly CalledNumber[], now: Date): readonly ShowingNumber[] {
  const ready = open.filter(isForPickup).map(({ id, number, readyAt }) => ({ number, readyAt: Date.parse(readyAt ?? ''), orderId: id }));
  const typed = called.map(({ number, at }) => ({ number, readyAt: Date.parse(at), orderId: null }));
  return [...ready, ...typed].filter(({ readyAt }) => now.getTime() - readyAt < READY_SHOWS_MS).sort((a, b) => b.readyAt - a.readyAt || b.number - a.number);
}

/** For a TV: each number once, from the last time it was called, until both are collected. */
export const numbersForTv = (showing: readonly ShowingNumber[]): readonly ReadyNumber[] =>
  showing.filter(({ number }, index) => showing.findIndex((other) => other.number === number) === index).map(({ number, readyAt }) => ({ number, readyAt }));
