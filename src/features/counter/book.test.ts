import { describe, expect, it } from 'vitest';
import { admit, claim, EMPTY_BOOK, giverOf, givePin, leave, lockOver, MOST_CUT, MOST_PLAIN, noteCut, pickingAt, pickOwn, tap, troubleOf, whoIsAt } from './book';
import type { Book } from './schema';

/** Counting tries and who is in, as pure functions (MT-118, checks 6 and 8). */

const START = Date.parse('2027-01-01T10:00:00.000Z');
const at = (minutes: number): Date => new Date(START + minutes * 60_000);
const JOINED = '2026-12-01T00:00:00.000Z';
const TEAM = new Map([['ravi', JOINED], ['asha', JOINED]]);
const made = (id: string) => ({ id, salt: 's', hash: 'h' });
const both = givePin(givePin(EMPTY_BOOK, 'ravi', made('r1'), false, TEAM), 'asha', made('a1'), false, TEAM);

let tries = 0;
const guess = (book: Book, userId: string, minutes: number, counterId = 'till') => {
  const one = { id: `try-${(tries += 1)}`, counterId, userId };
  const [after, answer] = claim(book, one, TEAM.get(userId), at(minutes));
  return { one, after, answer, heard: answer.kind === 'check' ? answer.ifWrong : answer };
};
/** So many wrong ones, one after the other. */
const wrong = (book: Book, userId: string, times: number, minutes: number, counterId?: string) => {
  let last = guess(book, userId, minutes, counterId);
  for (let index = 1; index < times; index += 1) last = guess(last.after, userId, minutes, counterId);
  return last;
};
const right = (book: Book, userId: string, minutes: number, counterId?: string) => {
  const { one, after, answer } = guess(book, userId, minutes, counterId);
  if (answer.kind !== 'check' || !answer.pin) throw new Error(`Not checked: ${answer.kind}`);
  const [admitted, status] = admit(after, one, answer.pin.id, at(minutes));
  return { book: admitted, status };
};

describe('wrong PINs', () => {
  it('lock that person at the fifth in a row, on every counter, and nobody else', () => {
    expect(wrong(both, 'ravi', 3, 0).heard).toEqual({ kind: 'wrong', oneLeft: false });
    expect(wrong(both, 'ravi', 4, 0).heard).toEqual({ kind: 'wrong', oneLeft: true });
    const { after, heard } = wrong(both, 'ravi', 5, 0);
    expect(heard).toEqual({ kind: 'locked', until: at(5).toISOString() });
    expect(guess(after, 'ravi', 4.9, 'another').answer).toEqual({ kind: 'locked', until: at(5).toISOString() });
    expect(right(after, 'asha', 1).status).toBe('in');
    expect(right(after, 'ravi', 5).status).toBe('in');
  });

  it('lock for longer each time, up to an hour, also when they came in between', () => {
    let book = both;
    let minutes = 0;
    const lengths = [5, 10, 20, 40, 60, 60].map((length) => {
      // Each at another counter, or the twentieth would lock the counter first.
      const { after, heard } = wrong(book, 'ravi', 5, minutes, `till-${minutes}`);
      const until = 'until' in heard ? Date.parse(heard.until) : 0;
      const took = (until - at(minutes).getTime()) / 60_000;
      minutes += length;
      book = right(after, 'ravi', minutes).book;
      return took;
    });
    expect(lengths).toEqual([5, 10, 20, 40, 60, 60]);
    // A day without one starts it over.
    expect(wrong(book, 'ravi', 5, minutes + 24 * 60 + 1).heard).toEqual({ kind: 'locked', until: at(minutes + 24 * 60 + 6).toISOString() });
  });

  it('are forgotten with a right one, which isn’t held against anyone', () => {
    const { book } = right(wrong(both, 'ravi', 4, 0).after, 'ravi', 1);
    expect(book.pins.ravi).toMatchObject({ wrong: 0, locks: [] });
    expect(book.counters.till).toMatchObject({ locks: [] });
    expect(wrong(book, 'ravi', 4, 2).heard).toEqual({ kind: 'wrong', oneLeft: true });
    let busy = both;
    for (let index = 0; index < 60; index += 1) busy = right(busy, index % 2 ? 'ravi' : 'asha', index / 2).book;
    expect(busy.counters.till).toMatchObject({ tries: [], locks: [] });
  });

  it('lock the counter at the twentieth in an hour, whoever they were for', () => {
    const names = ['ravi', 'asha', 'nobody', 'nobody', 'nobody'];
    let book = both;
    for (let index = 0; index < 19; index += 1) book = guess(book, names[index % 5], index).after;
    const last = guess(book, 'nobody', 20);
    expect(last.heard).toEqual({ kind: 'device-locked', until: at(35).toISOString() });
    expect(guess(last.after, 'asha', 34).answer).toEqual({ kind: 'device-locked', until: at(35).toISOString() });
    // Another counter goes on, and so does this one after a quarter of an hour.
    expect(right(last.after, 'asha', 21, 'another').status).toBe('in');
    expect(right(last.after, 'asha', 35).status).toBe('in');
    // Spread over more than an hour they don't.
    let slow = both;
    for (let index = 0; index < 60; index += 1) slow = guess(slow, 'nobody', index * 4).after;
    expect(slow.counters.till.locks).toEqual([]);
    // An owner can see it for a week, also once the counter is used again.
    const later = right(last.after, 'asha', 35).book;
    expect(troubleOf(last.after.counters.till, at(21))).toEqual({ at: at(20).toISOString(), lockedUntil: at(35).toISOString() });
    expect(troubleOf(later.counters.till, at(36))).toEqual({ at: at(20).toISOString(), lockedUntil: null });
    expect(troubleOf(later.counters.till, at(20 + 7 * 24 * 60))).toBeNull();
  });

  it('for someone who isn’t there leave nothing about them, and sound the same', () => {
    const { after, heard, answer } = wrong(both, 'nobody', 5, 0);
    expect(heard).toEqual({ kind: 'wrong', oneLeft: false });
    expect(answer).toMatchObject({ pin: null });
    expect(after.pins).toEqual(both.pins);
  });

  it('are told to the owner for a week, until there is a new PIN', () => {
    const { after } = wrong(both, 'ravi', 5, 0);
    const later = right(after, 'ravi', 6).book;
    expect(troubleOf(after.pins.ravi, at(1))).toEqual({ at: at(0).toISOString(), lockedUntil: at(5).toISOString() });
    expect(troubleOf(later.pins.ravi, at(6))).toEqual({ at: at(0).toISOString(), lockedUntil: null });
    expect(troubleOf(later.pins.ravi, at(7 * 24 * 60))).toBeNull();
    const renewed = givePin(after, 'ravi', made('r2'), true, TEAM);
    expect(troubleOf(renewed.pins.ravi, at(1))).toBeNull();
    expect(right(renewed, 'ravi', 1).status).toBe('pick-own');
  });
});

describe('who is in', () => {
  const inside = right(both, 'ravi', 0).book;

  it('is whoever typed their PIN, until they leave or 15 minutes go by without a tap', () => {
    expect(whoIsAt(both, 'till', at(0))).toBeNull();
    expect(whoIsAt(inside, 'till', at(14.9))).toEqual({ userId: 'ravi', since: JOINED });
    expect(whoIsAt(inside, 'another', at(1))).toBeNull();
    expect(whoIsAt(inside, 'till', at(15))).toBeNull();
    const tapped = tap(inside, 'till', at(14));
    expect(whoIsAt(tapped, 'till', at(28))).not.toBeNull();
    expect(whoIsAt(leave(tapped, 'till'), 'till', at(14))).toBeNull();
  });

  it('isn’t brought back by a tap', () => {
    const gone = leave(inside, 'till');
    expect(tap(gone, 'till', at(1))).toBe(gone);
    expect(tap(inside, 'till', at(15))).toBe(inside);
    expect(tap(both, 'till', at(1))).toBe(both);
  });

  it('is nobody once there is a new PIN, or that person was removed', () => {
    expect(whoIsAt(givePin(inside, 'ravi', made('r2'), true, TEAM), 'till', at(1))).toBeNull();
    expect(whoIsAt(givePin(inside, 'asha', made('a2'), true, new Map([['asha', JOINED]])), 'till', at(1))).toBeNull();
    // Removed and added again: the old PIN isn't theirs.
    const [, answer] = claim(inside, { id: 'x', counterId: 'till', userId: 'ravi' }, '2027-01-01T00:00:00.000Z', at(1));
    expect(answer).toMatchObject({ kind: 'check', pin: null });
  });

  it('is nobody when a new PIN came between the try and its answer', () => {
    const { one, after } = guess(both, 'ravi', 0);
    const renewed = givePin(after, 'ravi', made('r2'), true, TEAM);
    expect(admit(renewed, one, 'r1', at(0))).toEqual([renewed, null]);
  });

  it('is nobody after a first PIN until they picked their own, there and then', () => {
    const first = givePin(both, 'ravi', made('f1'), true, TEAM);
    const { book, status } = right(first, 'ravi', 0);
    expect(status).toBe('pick-own');
    expect(whoIsAt(book, 'till', at(0))).toBeNull();
    expect(pickingAt(book, 'till', 'ravi', at(1))?.id).toBe('f1');
    expect(tap(book, 'till', at(10))).toBe(book);
    for (const [counterId, userId, minutes] of [['another', 'ravi', 1], ['till', 'asha', 1], ['till', 'ravi', 15]] as const) expect(pickOwn(book, counterId, userId, 'f1', made('o1'), at(minutes))).toEqual([book, false]);
    // Nobody may change the PIN of someone who has their own.
    expect(pickOwn(inside, 'till', 'ravi', 'r1', made('o1'), at(1))).toEqual([inside, false]);
    expect(pickOwn(givePin(book, 'ravi', made('f2'), true, TEAM), 'till', 'ravi', 'f1', made('o1'), at(1))[1]).toBe(false);
    const [own, picked] = pickOwn(book, 'till', 'ravi', 'f1', made('o1'), at(1));
    expect(picked).toBe(true);
    expect(own.pins.ravi).toMatchObject({ id: 'o1', isFirst: false, since: JOINED });
    expect(whoIsAt(own, 'till', at(15.9))).toEqual({ userId: 'ravi', since: JOINED });
  });
});

describe('a discount from a cut', () => {
  const off = (key: string, offPaise = 1_200) => ({ key, offPaise });
  const ashaIn = right(both, 'asha', 0).book;

  it('is given by whoever was last in with a PIN, however long the cut was and whoever comes in after', () => {
    const noted = noteCut(ashaIn, 'till', [off('k')], at(180));
    expect(giverOf(noted, 'till', off('k'), at(200))).toBe('asha');
    const later = right(leave(noted, 'till'), 'ravi', 181).book;
    expect(giverOf(later, 'till', off('k'), at(200))).toBe('asha');
    // What was noted stays, also when it is told again.
    expect(noteCut(later, 'till', [off('k')], at(182))).toBe(later);
    // Another one is another one's.
    expect(giverOf(noteCut(later, 'till', [off('k'), off('l')], at(182)), 'till', off('l'), at(200))).toBe('ravi');
  });

  it('is nobody’s when nobody was in, and stays so for a manager who comes in then', () => {
    for (const book of [both, leave(ashaIn, 'till'), lockOver(ashaIn, 'till', at(16)), givePin(ashaIn, 'asha', made('a2'), false, TEAM)]) {
      const noted = noteCut(book, 'till', [off('k')], at(20));
      expect(giverOf(noted, 'till', off('k'), at(200))).toBeNull();
      expect(giverOf(noteCut(right(noted, 'ravi', 21).book, 'till', [off('k')], at(22)), 'till', off('k'), at(200))).toBeNull();
    }
    // Someone who still had to pick a PIN wasn't in.
    const first = givePin(EMPTY_BOOK, 'ravi', made('r1'), true, TEAM);
    expect(giverOf(noteCut(right(first, 'ravi', 0).book, 'till', [off('k')], at(1)), 'till', off('k'), at(200))).toBeNull();
  });

  it('is unknown at another counter, for another amount, and when we never heard of it', () => {
    const noted = noteCut(ashaIn, 'till', [off('k')], at(1));
    expect([giverOf(noted, 'another', off('k'), at(200)), giverOf(noted, 'till', off('k', 5_000), at(200)), giverOf(noted, 'till', off('l'), at(200))]).toEqual([null, null, null]);
  });

  it('is kept for a week, and no more of them than a counter can need', () => {
    const noted = noteCut(ashaIn, 'till', [off('k')], at(1));
    const week = 7 * 24 * 60;
    expect(giverOf(noteCut(noted, 'till', [off('l')], at(week)), 'till', off('k'), at(week))).toBe('asha');
    expect(giverOf(noteCut(noted, 'till', [off('l')], at(week + 2)), 'till', off('k'), at(week + 2))).toBeNull();
    // Also when nothing came after it that would have cleared it away.
    expect(giverOf(noted, 'till', off('k'), at(week))).toBe('asha');
    expect(giverOf(noted, 'till', off('k'), at(week + 2))).toBeNull();
    const full = noteCut(noted, 'till', Array.from({ length: MOST_CUT + 50 }, (_, index) => off(`n${index}`)), at(2));
    expect(full.counters.till.cut).toHaveLength(MOST_CUT);
    // Payments without a discount never push one out. Only when there is no room do those older than a day make some.
    const both = noteCut(full, 'till', Array.from({ length: MOST_PLAIN + 50 }, (_, index) => off(`p${index}`, 0)), at(3));
    expect(both.counters.till.cut).toHaveLength(MOST_CUT + MOST_PLAIN);
    expect(giverOf(noteCut(both, 'till', [off('new', 0)], at(5)), 'till', off('new', 0), at(6))).toBeNull();
    expect(noteCut(both, 'till', [off('new', 0)], at(24 * 60 + 4)).counters.till.cut).toHaveLength(MOST_CUT + 1);
    expect(giverOf(full, 'till', off('k'), at(200))).toBe('asha');
    // Told on Saturday night and sent on Monday morning.
    expect([at(2 * 24 * 60), at(week + 4)].map((then) => giverOf(both, 'till', off('p0', 0), then))).toEqual(['asha', null]);
  });

  it('can’t be put to someone whose visit locked while we could hear the counter', () => {
    expect(lockOver(ashaIn, 'till', at(14))).toBe(ashaIn);
    expect(lockOver(both, 'till', at(14))).toBe(both);
    expect(lockOver(ashaIn, 'till', at(15)).counters.till.visit).toBeNull();
  });
});
