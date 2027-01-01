import 'server-only';
import { may } from '@/features/accounts/permissions';
import type { Restaurant } from '@/features/accounts/schema';
import type { RestaurantAccess } from '@/features/accounts/session';
import { dayStart } from '@/features/orders/day';
import { getOrdersRepository } from '@/features/orders/orders-store';
import type { CashMoved } from '@/features/orders/orders-repository';
import { readWho, type ShowWho } from '@/features/orders/who';
import { logger } from '@/lib/logger';
import { LONG_SHIFT_MS, type BeforeStart, type CashMove, type Drawer, type DrawerPage, type MoneyEvent, type PassedOver, type PassedOverPage, type ShiftPage, type ShiftRecord, type ShiftResult, type ShiftRow, type ShiftsPage } from './contract';
import type { FrozenRecord, Shift } from './schema';
import { countsOf, coversUntil, endOf, isFromBefore, isOwn, movesOf, passedOverBy, spanOf, whyOf, zoneOf, type Count, type Move } from './shift';
import { getShiftsRepository } from './store';

/** What the shift pages show. The expected cash leaves here only for a shift that was counted, whoever asks. */

const PAGE = 30;
const isLong = ({ startedAt }: Shift, now: Date): boolean => now.getTime() - Date.parse(startedAt) > LONG_SHIFT_MS;
const net = (cash: readonly Pick<CashMoved, 'kind' | 'paise'>[]): number => cash.reduce((sum, { kind, paise }) => (kind === 'payment' ? sum + paise : sum - paise), 0);

/** Cash under this shift that isn't in its count: it was sold without internet, was being saved just then, or was taken before the next shift started. */
function lateIn(shift: Shift, record: FrozenRecord, cash: readonly CashMoved[]): number {
  const until = coversUntil(shift) ?? '';
  return net(cash.filter((moved) => moved.at > shift.startedAt && moved.at <= until)) - (record.takenPaise - record.givenBackPaise);
}

/** `show` null: without names. */
const toMove = ({ id, kind, paise, note, at, by }: Move, show: ShowWho | null): CashMove => ({ id, kind, paise, reason: note, at, ...(show ? { by: show(by) } : {}) });

function toResult(shift: Shift, count: Count, cash: readonly CashMoved[], show: ShowWho | null): ShiftResult {
  const moves = movesOf(shift).map((move) => toMove(move, show));
  const { takenPaise, givenBackPaise, expectedPaise } = count.record;
  return {
    shiftId: shift.id,
    startedAt: shift.startedAt,
    endedAt: count.at,
    startPaise: shift.startPaise,
    takenPaise,
    putIn: moves.filter(({ kind }) => kind === 'in'),
    givenBackPaise,
    takenOut: moves.filter(({ kind }) => kind === 'out'),
    expectedPaise,
    countedPaise: count.paise,
    staysPaise: endOf(shift)?.paise ?? null,
    latePaise: lateIn(shift, count.record, cash),
    needsLook: count.record.needsLook ?? null,
  };
}

const readResult = async (restaurant: Restaurant, shift: Shift, count: Count, show: ShowWho | null): Promise<ShiftResult> => toResult(shift, count, await getOrdersRepository().cashDuring(restaurant.id, spanOf(shift, coversUntil(shift) ?? count.at)), show);

export async function loadDrawer({ restaurant, role, user }: RestaurantAccess, now: Date): Promise<DrawerPage> {
  const seesAll = may(role, 'shifts.see-all');
  const [latest, show] = await Promise.all([getShiftsRepository().latest(restaurant.id), seesAll ? readWho(restaurant.id) : null]);
  return { timeZone: zoneOf(restaurant), seesAll, drawer: await toDrawer(restaurant, latest, show, (shift) => seesAll || isOwn(shift, user.id), now) };
}

async function toDrawer(restaurant: Restaurant, shift: Shift | null, show: ShowWho | null, maySee: (shift: Shift) => boolean, now: Date): Promise<Drawer> {
  const count = shift && countsOf(shift).at(-1);
  if (shift && !count) {
    const { id, startedAt, startPaise, by } = shift;
    return { status: 'open', shiftId: id, startedAt, startPaise, moves: movesOf(shift).map((move) => toMove(move, show)), isLong: isLong(shift, now), isFromBefore: isFromBefore(shift, now, zoneOf(restaurant)), ...(show ? { startedBy: show(by) } : {}) };
  }
  // Without a shift before, only today: else the first start would tell of every sale there ever was.
  const since = count?.at ?? dayStart(now, zoneOf(restaurant)).toISOString();
  const [cashSince, result] = await Promise.all([getOrdersRepository().tookCashSince(restaurant.id, since), shift && count && maySee(shift) ? readResult(restaurant, shift, count, show) : null]);
  const end = shift && endOf(shift);
  const before: BeforeStart = { leftPaise: end?.paise ?? null, cashSince };
  if (!shift || !count || end) return { status: 'none', ...before, last: result };
  return { status: 'counted', ...before, shiftId: shift.id, startedAt: shift.startedAt, countedAt: count.at, count: count.turn, startPaise: shift.startPaise, countedPaise: count.paise, canCountAgain: count.turn === 1, result };
}

/** Null when there is no such shift, it isn't counted yet, or it is someone else's and this person doesn't see every one. */
export async function loadShift({ restaurant, role, user }: RestaurantAccess, shiftId: string): Promise<ShiftPage | null> {
  const seesAll = may(role, 'shifts.see-all');
  const shift = await getShiftsRepository().find(restaurant.id, shiftId);
  const count = shift && countsOf(shift).at(-1);
  if (!shift || !count || !(seesAll || isOwn(shift, user.id))) return null;
  const show = seesAll ? await readWho(restaurant.id) : null;
  return { timeZone: zoneOf(restaurant), result: await readResult(restaurant, shift, count, show), ...(show ? { record: toRecord(shift, count, show) } : {}) };
}

/** How it is made up what a shift nobody counted should have held. Null for every other shift, and for someone who doesn't see every one. */
export async function loadPassedOver({ restaurant, role }: RestaurantAccess, shiftId: string): Promise<PassedOverPage | null> {
  if (!may(role, 'shifts.see-all')) return null;
  const shift = await getShiftsRepository().find(restaurant.id, shiftId);
  const next = passedOverBy(shift);
  if (!shift || !next) return null;
  const [show, cash] = await Promise.all([readWho(restaurant.id), getOrdersRepository().cashDuring(restaurant.id, spanOf(shift, next.startedAt))]);
  const moves = movesOf(shift).map((move) => toMove(move, show));
  const record = next.passedOver;
  return {
    timeZone: zoneOf(restaurant),
    startedAt: shift.startedAt,
    startedBy: show(shift.by),
    startPaise: shift.startPaise,
    putIn: moves.filter(({ kind }) => kind === 'in'),
    takenOut: moves.filter(({ kind }) => kind === 'out'),
    passedOver: toPassedOver(shift, next, cash, show),
    record: record && { takenPaise: record.takenPaise, givenBackPaise: record.givenBackPaise, ...toMoney(record, show) },
  };
}

function toRecord(shift: Shift, { record }: Count, show: ShowWho): ShiftRecord {
  return {
    startedBy: show(shift.by),
    endedBy: show(endOf(shift)?.by),
    counts: countsOf(shift).map((count) => ({ at: count.at, by: show(count.by), expectedPaise: count.record.expectedPaise, countedPaise: count.paise, why: whyOf(shift, count) })),
    ...toMoney(record, show),
  };
}

function toMoney(record: FrozenRecord, show: ShowWho): Omit<ShiftRecord, 'startedBy' | 'endedBy' | 'counts'> {
  const named = <E extends { by?: Shift['by'] }>(entries: readonly E[]) => entries.map((entry) => ({ ...entry, by: show(entry.by) })) satisfies readonly Pick<MoneyEvent, 'by'>[];
  return {
    upiPaise: record.upiPaise,
    cardPaise: record.cardPaise,
    cashBy: named(record.cashBy),
    discounts: named(record.discounts),
    refunds: named(record.refunds),
    cancellations: named(record.cancellations),
  };
}

/** Null for someone who doesn't see every shift. */
export async function loadShifts({ restaurant, role }: RestaurantAccess, before: number | null): Promise<ShiftsPage | null> {
  if (!may(role, 'shifts.see-all')) return null;
  const found = await getShiftsRepository().list(restaurant.id, before, PAGE + 1);
  const shifts = found.slice(0, PAGE);
  const ends = shifts.flatMap((shift) => coversUntil(shift) ?? []);
  const oldest = shifts.at(-1);
  const [show, cash] = await Promise.all([readWho(restaurant.id), oldest && ends.length > 0 ? getOrdersRepository().cashDuring(restaurant.id, spanOf(oldest, ends[0])) : []]);
  return { timeZone: zoneOf(restaurant), shifts: shifts.map((shift) => toRow(shift, cash, show)), before: found.length > PAGE ? (oldest?.number ?? null) : null };
}

function toRow(shift: Shift, cash: readonly CashMoved[], show: ShowWho): ShiftRow {
  const count = countsOf(shift).at(-1);
  const next = passedOverBy(shift);
  return {
    shiftId: shift.id,
    startedAt: shift.startedAt,
    startedBy: show(shift.by),
    isOver: shift.next !== null,
    passedOver: next && toPassedOver(shift, next, cash, show),
    counted: count ? { endedAt: count.at, by: show(count.by), expectedPaise: count.record.expectedPaise, countedPaise: count.paise, latePaise: lateIn(shift, count.record, cash) } : null,
  };
}

function toPassedOver(shift: Shift, { startedAt: at, startPaise: nextStartPaise, passedOver: record, by }: NonNullable<Shift['next']>, cash: readonly CashMoved[], show: ShowWho): PassedOver {
  return { at, by: show(by), nextStartPaise, expectedPaise: record?.expectedPaise ?? null, latePaise: record ? lateIn(shift, record, cash) : 0 };
}

/** For Today, which opens whatever happens here. Null when no shift is open. */
export async function loadOpenShift(restaurant: Restaurant, now: Date): Promise<{ readonly startedAt: string; readonly isLong: boolean } | null> {
  try {
    const shift = await getShiftsRepository().latest(restaurant.id);
    return shift && countsOf(shift).length === 0 ? { startedAt: shift.startedAt, isLong: isLong(shift, now) } : null;
  } catch (error) {
    logger.error('shifts.open_failed', error, { restaurantId: restaurant.id });
    return null;
  }
}
