import { describe, expect, it } from 'vitest';
import { groupsOf, NEW_MS, ROOM, stripAt, WAIT } from './strip';

const NOW = 1_000_000_000_000;
/** Called long enough ago not to stand out. */
const up = (...numbers: number[]) => numbers.map((number) => ({ number, readyAt: NOW - 60_000 }));
const strip = (numbers: ReturnType<typeof up>, now = NOW, room: number = ROOM.wide, waitMinutes: number | null = null) => stripAt({ numbers, waitMinutes }, room, WAIT.one, now);
const shown = (...args: Parameters<typeof strip>) => strip(...args).numbers.map(({ number }) => number);

describe('ready numbers on a TV (MT-40)', () => {
  it('shows every number at once while they fit', () => {
    expect(groupsOf(up(57, 520, 43), ROOM.wide, NOW).groups).toHaveLength(1);
    expect(strip(up(57, 520, 43))).toMatchObject({ group: 1, groups: 1, until: null });
  });

  it.each([['wide', ROOM.wide], ['tall', ROOM.tall]] as const)('shows each of 15 numbers within 20 seconds, on a %s TV', (_, room) => {
    const numbers = up(...Array.from({ length: 15 }, (__, index) => 101 + index));
    const seen = new Set<number>();
    for (let at = 0; at < 20_000; at += 100) for (const number of shown(numbers, NOW + at, room)) seen.add(number);
    expect(seen.size).toBe(15);
  });

  it('shows each of up to 15 numbers called at once within 20 seconds, whenever they come', () => {
    for (const room of [ROOM.wide, ROOM.tall])
      for (let count = 1; count <= 15; count += 1)
        for (let start = NOW; start < NOW + 20_000; start += 1_700) {
          const numbers = Array.from({ length: count }, (_, index) => ({ number: 101 + index, readyAt: start }));
          const seen = new Set<number>();
          for (let at = 0; at < 20_000; at += 100) for (const number of shown(numbers, start + at, room)) seen.add(number);
          expect(seen.size, `${count} numbers in ${room}, from ${start - NOW}`).toBe(count);
        }
  });

  it('gives a group long enough to read, even with 50 numbers up', () => {
    const numbers = up(...Array.from({ length: 50 }, (_, index) => 1001 + index));
    const first = strip(numbers, NOW, ROOM.tall);
    expect((first.until ?? 0) - NOW).toBeLessThanOrEqual(2_500);
    const turn = strip(numbers, first.until ?? 0, ROOM.tall);
    expect((turn.until ?? 0) - (first.until ?? 0)).toBe(2_500);
    expect(turn.group).not.toBe(first.group);
  });

  it('marks a number for 10 seconds, then leaves it with the others', () => {
    const numbers = [{ number: 57, readyAt: NOW }, ...up(43)];
    expect(strip(numbers).numbers.map(({ isNew }) => isNew)).toEqual([true, false]);
    expect(strip(numbers).until).toBe(NOW + NEW_MS);
    expect(strip(numbers, NOW + NEW_MS).numbers.map(({ isNew }) => isNew)).toEqual([false, false]);
  });

  it('keeps a new number up in every group while it stands out', () => {
    const numbers = [{ number: 57, readyAt: NOW }, ...up(...Array.from({ length: 14 }, (_, index) => 101 + index))];
    for (let at = 0; at < NEW_MS; at += 500) expect(shown(numbers, NOW + at)).toContain(57);
  });

  it('never fills a group past the room it has, however many are new at once', () => {
    const numbers = Array.from({ length: 20 }, (_, index) => ({ number: 9001 + index, readyAt: NOW }));
    for (const group of groupsOf(numbers, ROOM.tall, NOW).groups) expect(group.length).toBeLessThanOrEqual(2);
    expect(new Set(groupsOf(numbers, ROOM.tall, NOW).groups.flat())).toHaveLength(20);
  });

  it('shows every number again within 20 seconds after one more is called', () => {
    for (const room of [ROOM.wide, ROOM.tall])
      for (let phase = 0; phase < 20_000; phase += 1_300) {
        const start = NOW + phase;
        const numbers = [{ number: 57, readyAt: start }, ...up(...Array.from({ length: 14 }, (_, index) => 101 + index))];
        const seen = new Set<number>();
        for (let at = 0; at < 20_000; at += 100) for (const number of shown(numbers, start + at, room)) seen.add(number);
        expect(seen.size, `in ${room}, from ${phase}`).toBe(15);
      }
  });

  it('says how long new orders take until the numbers need the room', () => {
    expect(strip(up(57), NOW, ROOM.wide, 12).waitMinutes).toBe(12);
    expect(strip(up(101, 102, 103, 104, 105, 106), NOW, ROOM.wide, 12).waitMinutes).toBeNull();
    expect(strip([], NOW, ROOM.wide, 12).waitMinutes).toBe(12);
  });
});
