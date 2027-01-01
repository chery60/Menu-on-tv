import 'server-only';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { Restaurant } from '@/features/accounts/schema';
import type { DoneBy } from '@/features/orders/done-by';
import { getOrdersRepository } from '@/features/orders/orders-store';
import type { Addition, Saved } from './repository';
import type { countShiftSchema, endShiftSchema, FrozenRecord, moveCashSchema, startShiftSchema, Shift } from './schema';
import { countsOf, endOf, isFromBefore, notBefore, passedOverBy, recordOf, ShiftError, spanOf, zoneOf } from './shift';
import { getShiftsRepository } from './store';
import { logger } from '@/lib/logger';

/**
 * Starting, counting and ending a shift (MT-118). Each is decided while nobody else can add to the restaurant's shifts,
 * and none of it is ever part of a sale: selling doesn't know there are shifts.
 */

const ALREADY_OPEN = 'A shift is already open. This page shows it now.';
const COUNTED = 'This shift was just counted by someone else. This page shows it now.';
const GONE = 'This shift changed on another device. This page shows it now.';
const stale = (message: string): ShiftError => new ShiftError(message, { isStale: true });

/** Saves it, or nothing when this key is in already. The clock is read once it is this save's turn. */
async function add(restaurantId: string, key: string, { kind, paise }: Saved, decide: (latest: Shift | null, now: Date) => Addition | Promise<Addition>): Promise<void> {
  const before = await getShiftsRepository().add(restaurantId, key, async (latest) => decide(latest, new Date()));
  if (before && (before.kind !== kind || before.paise !== paise)) throw stale('Your first try was saved. This page shows it now.');
}

/** The shift the page is about, while it is still the latest and nobody has said what stays. */
async function current(restaurant: Restaurant, latest: Shift | null, shiftId: string): Promise<Shift> {
  if (latest?.id === shiftId && !endOf(latest)) return latest;
  const next = latest && passedOverBy(await getShiftsRepository().find(restaurant.id, shiftId));
  if (!next) throw stale(GONE);
  const time = new Intl.DateTimeFormat('en-IN', { timeZone: zoneOf(restaurant), hour: 'numeric', minute: '2-digit' }).format(new Date(next.startedAt));
  throw stale(`${(next.by?.kind === 'person' && next.by.name) || 'Someone'} started the next shift at ${time}, before this one was counted. This page shows it now.`);
}

/** What the drawer should hold at `at`, and everything else a count keeps. */
const recordAt = async (restaurantId: string, shift: Shift, at: string): Promise<FrozenRecord> => recordOf(shift, await getOrdersRepository().during(restaurantId, spanOf(shift, at)));

/** The same for a shift nobody counted. The new one starts whatever happens here: nobody at the drawer waits for it, or hears of it. */
async function leftUncounted(restaurantId: string, shift: Shift, at: string): Promise<FrozenRecord | null> {
  try {
    return await recordAt(restaurantId, shift, at);
  } catch (error) {
    logger.error('shifts.passed_over_failed', error, { restaurantId, shiftId: shift.id });
    return null;
  }
}

export const startShift = (restaurant: Restaurant, { key, cashPaise, over }: z.infer<typeof startShiftSchema>, by: DoneBy): Promise<void> =>
  add(restaurant.id, key, { kind: 'start', paise: cashPaise }, async (latest, now) => {
    const last = latest && countsOf(latest).at(-1);
    // Last night's that nobody counted, named by the page, and nothing else: a shift that is running is never started over.
    const isStuck = latest !== null && !last && latest.id === over && isFromBefore(latest, now, zoneOf(restaurant));
    if (over ? !isStuck : latest && !last) throw stale(over ? GONE : ALREADY_OPEN);
    const at = notBefore(now, latest?.entries.at(-1)?.at ?? latest?.startedAt);
    return { kind: 'start', id: randomUUID(), paise: cashPaise, at, key, by, passedOver: latest && isStuck ? await leftUncounted(restaurant.id, latest, at) : null };
  });

export const moveCash = (restaurant: Restaurant, { key, shiftId, kind, paise, reason }: z.infer<typeof moveCashSchema>, by: DoneBy): Promise<void> =>
  add(restaurant.id, key, { kind, paise }, async (latest, now) => {
    const shift = await current(restaurant, latest, shiftId);
    if (countsOf(shift).length > 0) throw stale(COUNTED);
    return { kind, shiftId, paise, note: reason, at: notBefore(now, shift.entries.at(-1)?.at ?? shift.startedAt), key, by };
  });

export async function countShift(restaurant: Restaurant, { key, shiftId, countedPaise, onDevice, again }: z.infer<typeof countShiftSchema>, by: DoneBy): Promise<void> {
  // Before anything else, and with nothing about the cash: it isn't in there yet, and goes by itself in a moment.
  if (onDevice.waiting > 0) throw new ShiftError('A sale on this device hasn’t reached us yet. Wait until it’s sent, then count.');
  await add(restaurant.id, key, { kind: 'count', paise: countedPaise }, async (latest, now) => {
    const shift = await current(restaurant, latest, shiftId);
    const [first, second] = countsOf(shift);
    if (second || Boolean(first) !== Boolean(again)) throw stale(COUNTED);
    const at = notBefore(now, shift.entries.at(-1)?.at ?? shift.startedAt);
    const record = { ...(await recordAt(restaurant.id, shift, at)), ...(onDevice.needsLook.sales > 0 ? { needsLook: onDevice.needsLook } : {}) };
    return { kind: 'count', shiftId, paise: countedPaise, note: (again && noteOn(first, again.why)) ?? null, turn: first ? 2 : 1, record, at, key, by };
  });
}

export const endShift = (restaurant: Restaurant, { key, shiftId, count, staysPaise, why }: z.infer<typeof endShiftSchema>, by: DoneBy): Promise<void> =>
  add(restaurant.id, key, { kind: 'end', paise: staysPaise }, async (latest, now) => {
    const shift = await current(restaurant, latest, shiftId);
    const last = countsOf(shift).at(-1);
    if (last?.turn !== count) throw stale(GONE);
    if (staysPaise > last.paise) throw new ShiftError('That’s more than you counted. Check the amount.');
    return { kind: 'end', shiftId, paise: staysPaise, note: noteOn(last, why), at: notBefore(now, last.at), key, by };
  });

/** Kept only for a count that didn't match. */
const noteOn = (count: { readonly paise: number; readonly record: { readonly expectedPaise: number } }, why: string): string | null => (why && count.paise !== count.record.expectedPaise ? why : null);
