import type { Order } from './schema';

/** How long orders really take (MT-41), from times they already have. Pure. */

const MINUTE = 60_000;
/** Only what happened lately says how long the next one takes. */
export const RECENT_MS = 2 * 60 * MINUTE;
const LAST = 20;
/** Fewer than this and we can't say. */
const ENOUGH = 5;
/** Longer than this, somebody forgot to tap Ready. */
const FORGOTTEN_MS = 90 * MINUTE;

/** The kitchen has it and hasn't finished it. */
export const isInKitchen = (order: Order): boolean => order.queuedAt !== null && (order.state === 'placed' || order.state === 'preparing');

/** When its last dish was done. Not `readyAt`: that starts again when a collected order is taken back. */
function cooked(order: Order): { readonly at: number; readonly took: number } | null {
  if (order.test || order.offline || order.queuedAt === null || (order.state !== 'ready' && order.state !== 'completed')) return null;
  const at = Math.max(...order.lines.map((line) => (line.state === 'done' && line.doneAt ? Date.parse(line.doneAt) : 0)));
  return { at, took: at - Date.parse(order.queuedAt) };
}

/** Whole minutes from the kitchen getting an order to it being ready, on average over the last 20 in two hours. Null when we can't say. */
export function averageMinutes(orders: readonly Order[], now: Date): number | null {
  const last = orders
    .flatMap((order) => cooked(order) ?? [])
    // Nothing, or less: it was handed over at once, or sold before it was sent here.
    .filter(({ at, took }) => now.getTime() - at <= RECENT_MS && took > 0 && took <= FORGOTTEN_MS)
    .sort((a, b) => b.at - a.at)
    .slice(0, LAST);
  if (last.length < ENOUGH) return null;
  return Math.max(1, Math.round(last.reduce((sum, { took }) => sum + took, 0) / last.length / MINUTE));
}
