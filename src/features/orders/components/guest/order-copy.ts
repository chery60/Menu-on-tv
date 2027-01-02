import type { GuestOrder } from '../../contract';
import { isOver } from '../../schema';
import { plural, rupees } from './cart';

/** What the status page says for each state of an order. */

export type OrderTone = 'pay' | 'waiting' | 'cooking' | 'ready' | 'over';

export interface OrderWords {
  readonly tone: OrderTone;
  readonly headline: string;
  readonly line: string;
  /** The browser tab. */
  readonly title: string;
}

/** Rings when the kitchen finishes, not when an order that is already ready is opened, or brought back after it was collected. */
export const shouldRing = (before: GuestOrder | null, after: GuestOrder): boolean => (before?.state === 'placed' || before?.state === 'preparing') && after.state === 'ready';

/** The kitchen took a Ready order back to finish something. */
export const wasBroughtBack = (before: GuestOrder | null, after: GuestOrder): boolean => before?.state === 'ready' && (after.state === 'preparing' || after.state === 'placed');

function queueLine(ahead: number | null): string {
  if (!ahead) return 'You’re next.';
  return `${plural(ahead, 'order', 'orders')} ahead of yours.`;
}

function cookingLine(order: GuestOrder): string {
  const wanted = order.lines.filter((line) => line.state !== 'unavailable');
  const done = wanted.filter((line) => line.state === 'done').length;
  return done > 0 ? `${done} of ${wanted.length} done.` : 'The kitchen has started.';
}

function words(order: GuestOrder, broughtBack: boolean): Omit<OrderWords, 'title'> {
  switch (order.state) {
    case 'placed':
      if (order.awaitingPayment && order.upi) return { tone: 'pay', headline: `Pay ${rupees(order.totalPaise)} now.`, line: 'By UPI here, or at the counter. The kitchen starts once the staff mark it paid.' };
      if (order.awaitingPayment) return { tone: 'pay', headline: `Pay ${rupees(order.totalPaise)} at the counter.`, line: 'Show this number. The kitchen starts once it’s paid.' };
      return broughtBack ? { tone: 'cooking', headline: 'Nearly there.', line: 'The kitchen is finishing one more thing.' } : { tone: 'waiting', headline: 'In the queue.', line: queueLine(order.ahead) };
    case 'preparing':
      return broughtBack ? { tone: 'cooking', headline: 'Nearly there.', line: 'The kitchen is finishing one more thing.' } : { tone: 'cooking', headline: 'Being made.', line: cookingLine(order) };
    case 'ready':
      return { tone: 'ready', headline: 'Ready.', line: order.service === 'takeaway' ? 'Collect it at the counter.' : `It’s on its way to ${order.table ?? 'your table'}.` };
    case 'completed':
      // The clock finished it (after 6 hours), and nobody said it was made.
      if (order.lines.some(({ state }) => state === 'waiting' || state === 'cooking')) return { tone: 'over', headline: 'This order is finished.', line: 'Ask the staff if something is missing.' };
      return { tone: 'over', headline: 'Enjoy your meal.', line: order.service === 'takeaway' ? 'You’ve collected this order.' : 'This order has been served.' };
    case 'cancelled':
      return { tone: 'over', headline: 'Order cancelled.', line: order.reason ?? 'The kitchen won’t make this order.' };
    case 'closed':
      return { tone: 'over', headline: 'Order closed.', line: order.reason ?? 'Ask the staff if you need help.' };
  }
}

const TITLE: Readonly<Record<GuestOrder['state'], string>> = { placed: 'In the queue', preparing: 'Being made', ready: 'Ready', completed: 'Served', cancelled: 'Cancelled', closed: 'Closed' };

export function orderWords(order: GuestOrder, broughtBack = false): OrderWords {
  return { ...words(order, broughtBack), title: `${order.awaitingPayment ? (order.upi ? 'Pay now' : 'Pay at the counter') : TITLE[order.state]}: order ${order.number}` };
}

const MINUTE = 60_000;

/** About how long until it's ready. `isLong`: a sentence instead of a time. Null when there is nothing to say, also when "Nearly there." says it. */
export function waitLine({ readyAround }: GuestOrder, now: number, broughtBack = false): { readonly text: string; readonly isLong: boolean } | null {
  if (readyAround === undefined || broughtBack) return null;
  if (readyAround === null) return { text: 'We can’t say how long yet.', isLong: true };
  const left = Date.parse(readyAround) - now;
  const minutes = Math.max(1, Math.round(left / MINUTE));
  return left > 0 ? { text: `About ${plural(minutes, 'minute', 'minutes')}.`, isLong: false } : { text: 'Taking a little longer than usual.', isLong: true };
}

/** Where to pay, under the total; null when it is paid, free or won't be made, and with Pay first, which says so at the top. */
export function payLine(order: GuestOrder): string | null {
  if (order.paid || order.awaitingPayment || order.totalPaise === 0 || order.state === 'cancelled' || order.state === 'closed') return null;
  if (order.upi) return order.service === 'takeaway' ? 'Pay here, or at the counter.' : 'Pay here, or pay the staff when you’re ready.';
  return order.service === 'takeaway' ? 'Pay at the counter.' : 'Pay the staff when you’re ready.';
}

/** Dishes the kitchen ran out of, as one sentence; null when there are none or the whole order is over. */
export function ranOutLine(order: GuestOrder): string | null {
  const names = order.lines.filter((line) => line.state === 'unavailable').map((line) => line.name);
  if (names.length === 0 || isOver(order.state)) return null;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `The kitchen ran out of ${list}. Your total is now ${rupees(order.totalPaise)}.`;
}
