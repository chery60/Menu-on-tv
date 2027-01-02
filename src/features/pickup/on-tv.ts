import { READY_SHOWS_MS, WAIT_HOLDS_MS, type PickupMessage, type ReadyNumber } from './message';

/** What a TV shows for pickup and until when, by its own clock, so nothing old stays up in an internet cut. Pure. No zod here: it runs on old TV browsers. */

export interface Pickup {
  /** Newest first. One stands out for its first 10 seconds: compare `readyAt` with `Date.now()`. */
  readonly numbers: readonly ReadyNumber[];
  readonly waitMinutes: number | null;
  readonly heardAt: number;
}

export const NO_PICKUP: Pickup = { numbers: [], waitMinutes: null, heardAt: 0 };

/** A message can be this late and still be about the same call. */
const SAME_CALL_MS = 5_000;

const isNumber = (value: unknown): value is number => typeof value === 'number' && isFinite(value);

/** Null for a message it can't read: what is on the screen stays, and leaves by the clock. */
export function readPickup(data: string, heardAt: number): Pickup | null {
  try {
    const { numbers, waitMinutes, now } = JSON.parse(data) as PickupMessage;
    if (!isNumber(now) || !numbers.every(({ number, readyAt }) => isNumber(number) && isNumber(readyAt))) return null;
    const pickup = { numbers: numbers.map(({ number, readyAt }) => ({ number, readyAt: heardAt - (now - readyAt) })), waitMinutes: isNumber(waitMinutes) ? waitMinutes : null, heardAt };
    return pickupAt(pickup, heardAt);
  } catch {
    return null;
  }
}

/** Each message works a number's time out again and lands a little off: a number already up keeps the time it had. Called again, it's new again. */
export const keepTimes = (next: Pickup, before: Pickup): Pickup => ({
  ...next,
  numbers: next.numbers.map((entry) => before.numbers.find(({ number, readyAt }) => number === entry.number && Math.abs(readyAt - entry.readyAt) < SAME_CALL_MS) ?? entry),
});

/** What is still true at `now`. */
export const pickupAt = (pickup: Pickup, now: number): Pickup => ({
  ...pickup,
  numbers: pickup.numbers.filter(({ readyAt }) => now - readyAt < READY_SHOWS_MS),
  waitMinutes: now - pickup.heardAt < WAIT_HOLDS_MS ? pickup.waitMinutes : null,
});

/** How long until something here has to go; null when nothing will. */
export function nextToGo({ numbers, waitMinutes, heardAt }: Pickup, now: number): number | null {
  const ends = [...numbers.map(({ readyAt }) => readyAt + READY_SHOWS_MS), ...(waitMinutes === null ? [] : [heardAt + WAIT_HOLDS_MS])];
  return ends.length === 0 ? null : Math.max(0, Math.min(...ends) - now);
}
