import { describe, expect, it } from 'vitest';
import type { Slide } from './loop';
import { createPlayCount, HOURS_PER_BEAT, type HourCount, type PlayCount } from './play-count';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** 1 pm in India: its hours start at half past the UTC hour. */
const ONE_PM = Date.parse('2027-01-01T07:30:00Z');
const TOKEN = 'a'.repeat(43);

const menu: Slide = { kind: 'menu', page: 0, pages: 1, durationMs: 18_000 };
const promo = (id: string, durationMs = 7_000): Slide => ({ kind: 'promo', promo: { id, kind: 'special', label: 'x', headline: 'x', line: 'x', emoji: 'x' }, durationMs });

function memory(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear(),
  };
}

let ids = 0;

/** A TV's browser with clocks we move. `time` is the real time, `wrongBy` how far the TV's own clock is from it. */
function tv(start = ONE_PM, { wrongBy = 0, storage = memory() }: { wrongBy?: number; storage?: Storage } = {}) {
  const state = { time: start, wrongBy, isVisible: true, isStorageBroken: false };
  const opened = { at: start };
  const device = {
    storage: () => {
      if (state.isStorageBroken) throw new Error('blocked');
      return storage;
    },
    wall: () => state.time + state.wrongBy,
    steady: () => state.time - opened.at,
    isVisible: () => state.isVisible,
    newId: () => String((ids += 1)).padStart(32, '0'),
  };
  const open = (token = TOKEN): PlayCount => {
    opened.at = state.time;
    return createPlayCount(token, device);
  };
  /** Plays slides one after another in one zone, each from start to end, then shows one more. */
  const play = (plays: PlayCount, ...slides: readonly Slide[]): void => {
    for (const slide of slides) {
      plays.shown([{ slide, endsAt: state.time + slide.durationMs }]);
      state.time += slide.durationMs;
    }
    plays.shown([{ slide: menu, endsAt: state.time + menu.durationMs + 1 }]);
  };
  const beat = (plays: PlayCount, isCounted = true): readonly HourCount[] => {
    const sent = plays.unsent();
    // The server read its clock a moment before its answer got here.
    plays.answered(sent, { serverNow: state.time - 40, hourStart: 30, isCounted });
    return sent;
  };
  return { state, storage, open, play, beat };
}

const totals = (hours: readonly HourCount[]) => hours.map(({ hour, slides }) => ({ hour: new Date(hour).toISOString(), slides }));

describe('counting what a TV plays', () => {
  it('counts a slide shown from start to end, in the outlet’s hour, with its own length', () => {
    const set = tv();
    const plays = set.open();
    set.beat(plays);
    set.play(plays, promo('a'), menu, promo('a'));
    expect(totals(plays.unsent())).toEqual([{ hour: '2027-01-01T07:30:00.000Z', slides: { 'promo:a': [2, 14], 'menu:0': [1, 18] } }]);
  });

  it('counts whole seconds, which is all the server takes: a special’s first showing (MT-25) can last any length', () => {
    const set = tv();
    const plays = set.open();
    set.beat(plays);
    set.play(plays, promo('special-lassi', 14_320));
    expect(totals(plays.unsent())[0].slides).toEqual({ 'promo:special-lassi': [1, 14] });
  });

  it('counts a new special once, and not the slide it came up over (MT-25)', () => {
    const set = tv();
    const plays = set.open();
    set.beat(plays);
    plays.shown([{ slide: promo('one'), endsAt: set.state.time + 7_000 }]);
    set.state.time += 2_000;
    set.play(plays, promo('special', 11_000), promo('two'));
    expect(totals(plays.unsent())[0].slides).toEqual({ 'promo:special': [1, 11], 'promo:two': [1, 7] });
  });

  it('does not count a slide joined or left half-way, as when the TV reloads', () => {
    const set = tv();
    const plays = set.open();
    set.beat(plays);
    plays.shown([{ slide: promo('joined'), endsAt: set.state.time + 3_000 }]);
    set.state.time += 3_000;
    plays.shown([{ slide: promo('cut'), endsAt: set.state.time + 7_000 }]);
    set.state.time += 4_000;
    plays.shown([{ slide: menu, endsAt: set.state.time + 18_000 }]);
    expect(plays.unsent()).toEqual([]);
  });

  it('counts both zones, each when its own slide ends', () => {
    const set = tv();
    const plays = set.open();
    set.beat(plays);
    const page = { slide: menu, endsAt: set.state.time + 18_000 };
    for (let shown = 0; shown < 2; shown += 1) {
      plays.shown([page, { slide: promo('a'), endsAt: set.state.time + 7_000 }]);
      set.state.time += 7_000;
    }
    plays.shown([page, { slide: promo('b'), endsAt: set.state.time + 7_000 }]);
    expect(plays.unsent()[0].slides).toEqual({ 'promo:a': [2, 14] });
    set.state.time += 4_000;
    plays.shown([{ slide: menu, endsAt: set.state.time + 18_000 }, { slide: promo('b'), endsAt: set.state.time + 3_000 }]);
    expect(plays.unsent()[0].slides).toEqual({ 'promo:a': [2, 14], 'menu:0': [1, 18] });
  });

  it('does not count what nobody could see, nor the welcome card', () => {
    const set = tv();
    const plays = set.open();
    set.beat(plays);
    plays.shown([{ slide: promo('a'), endsAt: set.state.time + 7_000 }]);
    plays.hidden();
    set.state.time += 7_000;
    set.play(plays, promo('welcome'));
    set.state.isVisible = false;
    set.play(plays, promo('b'));
    expect(plays.unsent()).toEqual([]);
  });
});

describe('sending the counts', () => {
  it('sends the whole hour so far each time, and drops it once it is over and saved', () => {
    const set = tv(ONE_PM + 58 * MINUTE);
    const plays = set.open();
    set.beat(plays);
    set.play(plays, promo('a'));
    expect(set.beat(plays)[0].slides).toEqual({ 'promo:a': [1, 7] });
    set.play(plays, promo('a'));
    expect(set.beat(plays)[0].slides).toEqual({ 'promo:a': [2, 14] });
    set.state.time += 2 * MINUTE;
    expect(set.beat(plays)).toHaveLength(1);
    expect(plays.unsent()).toEqual([]);
  });

  it('sends an hour that is still running again even when the server answered for it, so a refusal can’t lose it', () => {
    const set = tv(ONE_PM + 1_000);
    const plays = set.open();
    set.beat(plays);
    set.play(plays, promo('a'));
    const [first] = set.beat(plays);
    expect(plays.unsent()).toEqual([first]);
  });

  it('keeps an hour that grew while the beat was on its way', () => {
    const set = tv(ONE_PM + 59 * MINUTE);
    const plays = set.open();
    set.beat(plays);
    set.play(plays, promo('a'));
    const sent = plays.unsent();
    set.play(plays, promo('a'));
    set.state.time += MINUTE;
    plays.answered(sent, { serverNow: set.state.time, hourStart: 30, isCounted: true });
    expect(plays.unsent()[0].slides).toEqual({ 'promo:a': [2, 14] });
  });

  it('keeps everything while the server can’t save, then sends the oldest hours first, a day at a time', () => {
    const set = tv();
    const plays = set.open();
    set.beat(plays);
    for (let hour = 0; hour < 30; hour += 1) {
      set.play(plays, promo('a'));
      set.state.time += HOUR - 7_000;
    }
    const sent = set.beat(plays, false);
    expect(sent).toHaveLength(HOURS_PER_BEAT);
    expect(sent[0].hour).toBe(ONE_PM);
    expect(set.beat(plays)).toEqual(sent);
    expect(plays.unsent()).toHaveLength(6);
  });

  it('keeps 7 days', () => {
    const set = tv();
    const plays = set.open();
    set.beat(plays);
    set.play(plays, promo('old'));
    set.state.time += 7 * 24 * HOUR + HOUR;
    set.play(plays, promo('new'));
    expect(plays.unsent().map(({ slides }) => slides)).toEqual([{ 'promo:new': [1, 7] }]);
  });
});

describe('a TV that restarts', () => {
  it('sends what the page before it had left, under that page’s id, and counts from zero under its own', () => {
    const set = tv();
    const before = set.open();
    set.beat(before);
    set.play(before, promo('a'), promo('a'));
    before.save();
    const after = set.open();
    set.beat(after);
    set.play(after, promo('a'));
    const hours = after.unsent();
    expect(hours.map(({ slides }) => slides)).toEqual([{ 'promo:a': [2, 14] }, { 'promo:a': [1, 7] }]);
    expect(new Set(hours.map(({ run }) => run)).size).toBe(2);
  });

  it('never sends one link’s counts for another, and forgets them when the link is gone', () => {
    const set = tv();
    const first = set.open();
    set.beat(first);
    set.play(first, promo('a'));
    first.save();
    const other = set.open('b'.repeat(43));
    set.beat(other);
    expect(other.unsent()).toEqual([]);
    expect(set.storage.length).toBe(1);
    first.forget();
    expect(set.storage.length).toBe(0);
  });

  it('keeps the newest 50 page loads, and lets go of anything it didn’t write', () => {
    const set = tv();
    for (let load = 0; load < 55; load += 1) {
      const plays = set.open();
      plays.answered([], { serverNow: set.state.time, hourStart: 30, isCounted: false });
      set.play(plays, promo(`p${load}`));
      plays.save();
      set.state.time += HOUR;
    }
    set.storage.setItem(`menuontv-plays:${TOKEN.slice(0, 8)}:x`, '{"hours":{"1":{"menu:0":["a"]}}}');
    set.open();
    expect(set.storage.length).toBe(50);
  });
});

describe('a TV with a wrong clock', () => {
  it('and one with a right clock: what it played without internet stays in its hour, for this page and the one before', () => {
    const set = tv(ONE_PM + 5 * MINUTE);
    const before = set.open();
    set.play(before, promo('a'));
    before.save();
    const plays = set.open();
    set.play(plays, promo('b'));
    set.state.time += 2 * HOUR;
    set.beat(plays);
    expect(totals(plays.unsent())).toEqual([
      { hour: '2027-01-01T07:30:00.000Z', slides: { 'promo:a': [1, 7] } },
      { hour: '2027-01-01T07:30:00.000Z', slides: { 'promo:b': [1, 7] } },
    ]);
  });

  it('moves what it counted before it reached us to the real hours, and goes on under a new id', () => {
    const set = tv(ONE_PM + 50 * MINUTE, { wrongBy: -400 * 24 * HOUR - 23 * MINUTE });
    const plays = set.open();
    set.play(plays, promo('a'));
    set.state.time += 20 * MINUTE;
    set.play(plays, promo('b'));
    expect(plays.unsent()).toEqual([]);
    set.beat(plays);
    set.play(plays, promo('b'));
    const hours = plays.unsent();
    expect(totals(hours)).toEqual([
      { hour: '2027-01-01T07:30:00.000Z', slides: { 'promo:a': [1, 7] } },
      { hour: '2027-01-01T08:30:00.000Z', slides: { 'promo:b': [1, 7] } },
      { hour: '2027-01-01T08:30:00.000Z', slides: { 'promo:b': [1, 7] } },
    ]);
    expect(hours[1].run).not.toBe(hours[2].run);
  });

  it('still knows the real hours when the TV corrects its own clock before we hear from it', () => {
    const set = tv(ONE_PM + 10 * MINUTE, { wrongBy: -400 * 24 * HOUR });
    const plays = set.open();
    set.play(plays, promo('a'));
    set.state.wrongBy = 0;
    set.state.time += 5 * MINUTE;
    set.beat(plays);
    expect(totals(plays.unsent())).toEqual([{ hour: '2027-01-01T07:30:00.000Z', slides: { 'promo:a': [1, 7] } }]);
  });

  it('counts on through the TV’s clock being changed', () => {
    const set = tv();
    const plays = set.open();
    set.beat(plays);
    plays.shown([{ slide: promo('a'), endsAt: 1 }]);
    set.state.time += 7_000;
    set.state.wrongBy = 3 * HOUR;
    plays.shown([{ slide: menu, endsAt: 2 }]);
    expect(totals(plays.unsent())).toEqual([{ hour: '2027-01-01T07:30:00.000Z', slides: { 'promo:a': [1, 7] } }]);
  });
});

describe('counting never stops a TV', () => {
  it('counts and sends without storage', () => {
    const set = tv();
    set.state.isStorageBroken = true;
    const plays = set.open();
    set.beat(plays);
    set.play(plays, promo('a'));
    expect(plays.unsent()).toHaveLength(1);
    expect(() => {
      plays.save();
      plays.hidden();
      plays.forget();
    }).not.toThrow();
  });

  it('stays quiet when the browser gives it nothing', () => {
    const broken = () => {
      throw new Error('not here');
    };
    const plays = createPlayCount(TOKEN, { storage: broken, wall: broken, steady: broken, isVisible: broken, newId: broken });
    plays.shown([{ slide: menu, endsAt: 1 }]);
    plays.answered(plays.unsent(), { serverNow: 1, hourStart: 30, isCounted: true });
    expect(plays.unsent()).toEqual([]);
  });

  it('goes on counting when an older server says nothing about hours', () => {
    const set = tv();
    const plays = set.open();
    set.play(plays, promo('a'));
    plays.answered(plays.unsent(), { serverNow: set.state.time, hourStart: undefined as unknown as number, isCounted: false });
    set.beat(plays);
    expect(plays.unsent()).toHaveLength(1);
  });
});
