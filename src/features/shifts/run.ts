import 'server-only';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { DoneBy } from '@/features/orders/done-by';
import { getOrdersRepository } from '@/features/orders/orders-store';
import type { Addition, Saved } from './repository';
import type { countShiftSchema, endShiftSchema, moveCashSchema, startShiftSchema, Shift } from './schema';
import { countsOf, endOf, notBefore, recordOf, ShiftError, spanOf } from './shift';
import { getShiftsRepository } from './store';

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
function current(latest: Shift | null, shiftId: string): Shift {
  if (latest?.id !== shiftId || endOf(latest)) throw stale(GONE);
  return latest;
}

export const startShift = (restaurantId: string, { key, cashPaise }: z.infer<typeof startShiftSchema>, by: DoneBy): Promise<void> =>
  add(restaurantId, key, { kind: 'start', paise: cashPaise }, (latest, now) => {
    const last = latest && countsOf(latest).at(-1);
    if (latest && !last) throw stale(ALREADY_OPEN);
    return { kind: 'start', id: randomUUID(), paise: cashPaise, at: notBefore(now, last?.at), key, by };
  });

export const moveCash = (restaurantId: string, { key, shiftId, kind, paise, reason }: z.infer<typeof moveCashSchema>, by: DoneBy): Promise<void> =>
  add(restaurantId, key, { kind, paise }, (latest, now) => {
    const shift = current(latest, shiftId);
    if (countsOf(shift).length > 0) throw stale(COUNTED);
    return { kind, shiftId, paise, note: reason, at: notBefore(now, shift.entries.at(-1)?.at ?? shift.startedAt), key, by };
  });

export async function countShift(restaurantId: string, { key, shiftId, countedPaise, onDevice, again }: z.infer<typeof countShiftSchema>, by: DoneBy): Promise<void> {
  // Before anything else, and with nothing about the cash: what is on the device isn't in it yet.
  if (onDevice.waiting > 0) throw new ShiftError('A sale on this device hasn’t reached us yet. Wait until it’s sent, then count.');
  if (onDevice.needsLook > 0) throw new ShiftError('A sale on this device needs a look. Sort it out first, then count.');
  await add(restaurantId, key, { kind: 'count', paise: countedPaise }, async (latest, now) => {
    const shift = current(latest, shiftId);
    const [first, second] = countsOf(shift);
    if (second || Boolean(first) !== Boolean(again)) throw stale(COUNTED);
    const at = notBefore(now, shift.entries.at(-1)?.at ?? shift.startedAt);
    const record = recordOf(shift, await getOrdersRepository().during(restaurantId, spanOf(shift, at)));
    return { kind: 'count', shiftId, paise: countedPaise, note: (again && noteOn(first, again.why)) ?? null, turn: first ? 2 : 1, record, at, key, by };
  });
}

export const endShift = (restaurantId: string, { key, shiftId, count, staysPaise, why }: z.infer<typeof endShiftSchema>, by: DoneBy): Promise<void> =>
  add(restaurantId, key, { kind: 'end', paise: staysPaise }, (latest, now) => {
    const shift = current(latest, shiftId);
    const last = countsOf(shift).at(-1);
    if (last?.turn !== count) throw stale(GONE);
    if (staysPaise > last.paise) throw new ShiftError('That’s more than you counted. Check the amount.');
    return { kind: 'end', shiftId, paise: staysPaise, note: noteOn(last, why), at: notBefore(now, last.at), key, by };
  });

/** Kept only for a count that didn't match. */
const noteOn = (count: { readonly paise: number; readonly record: { readonly expectedPaise: number } }, why: string): string | null => (why && count.paise !== count.record.expectedPaise ? why : null);
