import { describe, expect, it } from 'vitest';
import { READY_SHOWS_MS, WAIT_HOLDS_MS } from './message';
import { keepTimes, nextToGo, NO_PICKUP, pickupAt, readPickup } from './on-tv';

const MINUTE = 60_000;
const HEARD = Date.parse('2027-01-01T07:30:00.000Z');
/** The TV's clock is two hours slow. */
const SERVER = HEARD + 120 * MINUTE;
const message = (change: object = {}): string => JSON.stringify({ numbers: [{ number: 57, readyAt: SERVER - MINUTE }, { number: 42, readyAt: SERVER - 14 * MINUTE }], waitMinutes: 12, now: SERVER, ...change });
const read = (data: string) => {
  const pickup = readPickup(data, HEARD);
  if (!pickup) throw new Error('It could not read the message.');
  return pickup;
};

describe('ready numbers on a TV', () => {
  it('counts by its own clock, however wrong that is', () => {
    expect(read(message())).toEqual({ numbers: [{ number: 57, readyAt: HEARD - MINUTE }, { number: 42, readyAt: HEARD - 14 * MINUTE }], waitMinutes: 12, heardAt: HEARD });
  });

  it('keeps the time a number had when a later message lands a little off, and takes the new one when it is called again', () => {
    const before = read(message());
    const late = readPickup(message(), HEARD + 400) ?? NO_PICKUP;
    expect(late.numbers[0].readyAt).toBe(HEARD - MINUTE + 400);
    expect(keepTimes(late, before).numbers).toEqual(before.numbers);
    expect(keepTimes(late, before).heardAt).toBe(HEARD + 400);
    const again = read(message({ numbers: [{ number: 57, readyAt: SERVER }] }));
    expect(keepTimes(again, before).numbers).toEqual([{ number: 57, readyAt: HEARD }]);
  });

  it('takes each number down after 15 minutes and the wait after 5, with nothing heard', () => {
    const pickup = read(message());
    expect(nextToGo(pickup, HEARD)).toBe(MINUTE);
    const later = pickupAt(pickup, HEARD + MINUTE);
    expect(later).toMatchObject({ numbers: [{ number: 57 }], waitMinutes: 12 });
    expect(nextToGo(later, HEARD + MINUTE)).toBe(WAIT_HOLDS_MS - MINUTE);
    const quiet = pickupAt(later, HEARD + WAIT_HOLDS_MS);
    expect(quiet).toMatchObject({ numbers: [{ number: 57 }], waitMinutes: null });
    const empty = pickupAt(quiet, HEARD - MINUTE + READY_SHOWS_MS);
    expect(empty.numbers).toEqual([]);
    expect([nextToGo(empty, HEARD + READY_SHOWS_MS), nextToGo(NO_PICKUP, HEARD)]).toEqual([null, null]);
  });

  it('keeps what is up when a message makes no sense', () => {
    for (const data of ['', 'null', '7', '{}', message({ numbers: null }), message({ numbers: [{ number: 'x', readyAt: 1 }] }), message({ numbers: [null] }), message({ now: undefined })]) expect(readPickup(data, HEARD)).toBeNull();
    expect(read(message({ waitMinutes: null })).waitMinutes).toBeNull();
  });
});
