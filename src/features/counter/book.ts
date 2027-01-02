import { LOCK_AFTER_MS, type CutDiscount } from './contract';
import type { Book, Counter, Lock, Pin } from './schema';

/**
 * Who gets in at a counter, as pure functions on one restaurant's book (MT-118). A PIN is four digits, so counting the
 * wrong ones is what protects it: each try is counted, and locks if it is one too many, before it is checked. However many
 * servers check at once, no more than the count allows are ever checked.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** In a row, for one person, on any counter. */
export const PERSON_TRIES = 5;
/** Longer each time. A right PIN doesn't start it over, only a day without a lock does: a thief can't wait for its owner to come in. */
const PERSON_LOCK_MINUTES = [5, 10, 20, 40, 60] as const;
/** In an hour, on one counter, for anyone. */
export const DEVICE_TRIES = 20;
const DEVICE_LOCK_MS = 15 * MINUTE_MS;
/** How long an owner can see that there were wrong PINs. */
const TROUBLE_MS = 7 * DAY_MS;
/** How late a sale made without internet can be. */
const CUT_MS = 7 * DAY_MS;
/** More discounts than a counter gives in a week. Once it is full, what is noted stays, and other discounts need a look. */
export const MOST_CUT = 500;
/** More payments than it takes in a day. Once it is full, what is noted stays for a day at least, and other payments aren't confirmed. */
export const MOST_PLAIN = 1_000;

export const EMPTY_BOOK: Book = { pins: {}, counters: {} };
const NEW_COUNTER: Counter = { visit: null, tappedAt: null, tries: [], locks: [], cut: [] };

const iso = (ms: number): string => new Date(ms).toISOString();
const ago = (now: Date, ms: number): string => iso(now.getTime() - ms);

const counterIn = (book: Book, counterId: string): Counter => book.counters[counterId] ?? NEW_COUNTER;
const withCounter = (book: Book, counterId: string, change: Partial<Counter>): Book => ({ ...book, counters: { ...book.counters, [counterId]: { ...counterIn(book, counterId), ...change } } });
const withPin = (book: Book, userId: string, pin: Pin): Book => ({ ...book, pins: { ...book.pins, [userId]: pin } });

/** Someone's PIN, while they are still the person it was made for. */
export const pinOf = (book: Book, userId: string, since: string | undefined): Pin | null => (Object.hasOwn(book.pins, userId) && book.pins[userId].since === since ? book.pins[userId] : null);

const isOn = (lock: Lock | null | undefined, now: Date): lock is Lock => Boolean(lock && lock.until > now.toISOString());

/** The last time there were too many wrong ones, for one person or at one counter, for the owner. */
export function troubleOf({ locks }: Pick<Pin | Counter, 'locks'>, now: Date): { readonly at: string; readonly lockedUntil: string | null } | null {
  const last = locks.at(-1);
  if (!last || last.at <= ago(now, TROUBLE_MS)) return null;
  return { at: last.at, lockedUntil: isOn(last, now) ? last.until : null };
}

export interface Try {
  readonly id: string;
  readonly counterId: string;
  readonly userId: string;
}

export type Claim =
  | { readonly kind: 'locked' | 'device-locked'; readonly until: string }
  /** It may be checked, once. `ifWrong` is what to answer then. */
  | { readonly kind: 'check'; readonly pin: Pin | null; readonly ifWrong: { readonly kind: 'wrong'; readonly oneLeft: boolean } | { readonly kind: 'locked' | 'device-locked'; readonly until: string } };

/** Counts a try before it is checked. Someone who isn't there or has no PIN counts for the counter alone, and hears the same as after a wrong one. */
export function claim(book: Book, { id, counterId, userId }: Try, since: string | undefined, now: Date): readonly [Book, Claim] {
  const counter = counterIn(book, counterId);
  const lastHere = counter.locks.at(-1);
  if (isOn(lastHere, now)) return [book, { kind: 'device-locked', until: lastHere.until }];
  const pin = pinOf(book, userId, since);
  const last = pin?.locks.at(-1);
  if (isOn(last, now)) return [book, { kind: 'locked', until: last.until }];

  const at = now.toISOString();
  const tries = [...counter.tries.filter((one) => one.at > ago(now, HOUR_MS)), { id, at }];
  const deviceLock = tries.length >= DEVICE_TRIES ? { by: id, at, until: iso(now.getTime() + DEVICE_LOCK_MS) } : null;
  const counted = withCounter(book, counterId, { tries, locks: keptLocks(counter, deviceLock, now) });
  if (!pin) return [counted, { kind: 'check', pin, ifWrong: deviceLock ? { kind: 'device-locked', until: deviceLock.until } : { kind: 'wrong', oneLeft: false } }];

  const wrong = pin.wrong + 1;
  const lock = wrong >= PERSON_TRIES ? nextLock(pin, id, now) : null;
  const after = withPin(counted, userId, { ...pin, wrong: lock ? 0 : wrong, locks: keptLocks(pin, lock, now) });
  if (deviceLock) return [after, { kind: 'check', pin, ifWrong: { kind: 'device-locked', until: deviceLock.until } }];
  return [after, { kind: 'check', pin, ifWrong: lock ? { kind: 'locked', until: lock.until } : { kind: 'wrong', oneLeft: wrong === PERSON_TRIES - 1 } }];
}

const keptLocks = ({ locks }: Pick<Pin | Counter, 'locks'>, fresh: Lock | null, now: Date): Lock[] => [...locks.filter((one) => one.at > ago(now, TROUBLE_MS)), ...(fresh ? [fresh] : [])];

function nextLock({ locks }: Pin, by: string, now: Date): Lock {
  const lately = locks.filter((one) => one.at > ago(now, DAY_MS)).length;
  const minutes = PERSON_LOCK_MINUTES[Math.min(lately, PERSON_LOCK_MINUTES.length - 1)];
  return { by, at: now.toISOString(), until: iso(now.getTime() + minutes * MINUTE_MS) };
}

/** The try was right: they are in, or may pick their own, and the try is taken back. Null when an owner made them a new PIN meanwhile. */
export function admit(book: Book, { id, counterId, userId }: Try, pinId: string, now: Date): readonly [Book, 'in' | 'pick-own' | null] {
  const pin = book.pins[userId];
  if (pin?.id !== pinId) return [book, null];
  const { tries, locks } = counterIn(book, counterId);
  const free = withPin(book, userId, { ...pin, wrong: 0, locks: pin.locks.filter(({ by }) => by !== id) });
  const after = withCounter(free, counterId, {
    visit: { userId, pinId, isPicking: pin.isFirst },
    tappedAt: now.toISOString(),
    tries: tries.filter((one) => one.id !== id),
    locks: locks.filter(({ by }) => by !== id),
  });
  return [after, pin.isFirst ? 'pick-own' : 'in'];
}

/** The visit at a counter, unless it went without a tap for too long or its PIN isn't theirs any more. */
function visitAt(book: Book, counterId: string, now: Date): { readonly userId: string; readonly isPicking: boolean; readonly pin: Pin } | null {
  const { visit, tappedAt } = counterIn(book, counterId);
  const pin = visit && book.pins[visit.userId];
  if (!visit || !pin || pin.id !== visit.pinId || !tappedAt || tappedAt <= ago(now, LOCK_AFTER_MS)) return null;
  return { userId: visit.userId, isPicking: visit.isPicking, pin };
}

export function whoIsAt(book: Book, counterId: string, now: Date): { readonly userId: string; readonly since: string } | null {
  const visit = visitAt(book, counterId, now);
  return visit && !visit.isPicking ? { userId: visit.userId, since: visit.pin.since } : null;
}

/** The first PIN of whoever may pick their own at this counter now. */
export function pickingAt(book: Book, counterId: string, userId: string, now: Date): Pin | null {
  const visit = visitAt(book, counterId, now);
  return visit?.isPicking && visit.userId === userId ? visit.pin : null;
}

/** Keeps whoever is in. It never brings back someone who isn't. */
export const tap = (book: Book, counterId: string, now: Date): Book => (whoIsAt(book, counterId, now) ? withCounter(book, counterId, { tappedAt: now.toISOString() }) : book);

export const leave = (book: Book, counterId: string): Book => (counterIn(book, counterId).visit ? withCounter(book, counterId, { visit: null }) : book);

/** The counter locked while we could hear it, so whoever was in isn't any more, also for a cut that comes later. */
export const lockOver = (book: Book, counterId: string, now: Date): Book => (visitAt(book, counterId, now) ? book : leave(book, counterId));

/** Whose visit it is, also once it went without a tap for too long: in a cut we can't hear any, and the page doesn't lock. */
function lastIn(book: Book, counterId: string): string | null {
  const { visit } = counterIn(book, counterId);
  return visit && !visit.isPicking && book.pins[visit.userId]?.id === visit.pinId ? visit.userId : null;
}

const stillCounts = ({ at }: Counter['cut'][number], now: Date): boolean => at > ago(now, CUT_MS);

/**
 * The first we hear from a counter after a cut: the payments taken and the orders cancelled in it, before anyone comes in or goes out. Each is
 * put to whoever was last in with a PIN. What is noted stays, so it can't be given to anyone who comes in later.
 */
export function noteCut(book: Book, counterId: string, discounts: readonly CutDiscount[], now: Date): Book {
  const { cut } = counterIn(book, counterId);
  const fresh = [...new Map(discounts.map((one) => [one.key, one])).values()].filter(({ key }) => !cut.some((one) => one.key === key));
  if (fresh.length === 0) return book;
  const userId = lastIn(book, counterId);
  const all = [...cut, ...fresh.map(({ key, offPaise }) => ({ key, offPaise, userId, at: now.toISOString() }))];
  // Apart, so that a day's payments never push out a discount.
  const kept = all.filter((one) => stillCounts(one, now));
  const given = kept.filter(({ offPaise }) => offPaise > 0).slice(0, MOST_CUT);
  const plain = kept.filter(({ offPaise }) => offPaise === 0);
  // Only what is older than a day makes room: otherwise a made-up pile would push out what we noted today, to be noted again under the next one in.
  const room = plain.length > MOST_PLAIN ? plain.filter(({ at }) => at > ago(now, DAY_MS)) : plain;
  return withCounter(book, counterId, { cut: [...given, ...room.slice(0, MOST_PLAIN)] });
}

/** Who was last in with a PIN when the internet dropped, for this payment. Null when nobody was, or it isn't one we noted, or that was too long ago. */
export const giverOf = (book: Book, counterId: string, { key, offPaise }: CutDiscount, now: Date): string | null => counterIn(book, counterId).cut.find((one) => one.key === key && one.offPaise === offPaise && stillCounts(one, now))?.userId ?? null;

export type MadePin = Pick<Pin, 'id' | 'salt' | 'hash'>;

/** From an owner: it opens a lock, and whoever was in with the old one is out. `team`: when each person joined; the PINs of anyone else go. */
export function givePin(book: Book, userId: string, made: MadePin, isFirst: boolean, team: ReadonlyMap<string, string>): Book {
  const since = team.get(userId);
  if (since === undefined) return book;
  const pins = Object.fromEntries(Object.entries(book.pins).filter(([id, pin]) => team.get(id) === pin.since));
  return withPin({ ...book, pins }, userId, { ...made, isFirst, since, wrong: 0, locks: [] });
}

/** Their own instead of the first one, and they are in. False when that one isn't there to replace any more. */
export function pickOwn(book: Book, counterId: string, userId: string, firstId: string, made: MadePin, now: Date): readonly [Book, boolean] {
  const first = pickingAt(book, counterId, userId, now);
  if (first?.id !== firstId) return [book, false];
  const picked = withPin(book, userId, { ...first, ...made, isFirst: false });
  return [withCounter(picked, counterId, { visit: { userId, pinId: made.id, isPicking: false }, tappedAt: now.toISOString() }), true];
}

export const forgetCounter = (book: Book, counterId: string): Book => ({ ...book, counters: Object.fromEntries(Object.entries(book.counters).filter(([id]) => id !== counterId)) });
