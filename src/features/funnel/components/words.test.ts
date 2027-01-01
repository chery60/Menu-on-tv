import { describe, expect, it } from 'vitest';
import type { FirstScreenRow, FunnelReport } from '../sums';
import { channelName, durationText, stillAtIt, summary, toCall } from './words';

/** Friday 1 January 2027, 10:00 in India. */
const NOW = new Date('2027-01-01T04:30:00.000Z');
const row = (name: string, fields: Partial<FirstScreenRow>): FirstScreenRow => ({ restaurantId: name, name, channel: 'own', ms: null, reached: 'menu', reachedAt: '2026-12-20T04:30:00.000Z', lastUsed: null, ...fields });
const report = (restaurants: readonly FirstScreenRow[], counts: Partial<Record<string, number>> = {}): FunnelReport => ({
  steps: (['signed-up', 'set-up', 'menu', 'look', 'tv', 'on-air'] as const).map((step) => ({ step, count: counts[step] ?? 0, share: null })),
  biggestDrop: 'tv',
  medianToFirstScreenMs: null,
  restaurants,
  onAir: restaurants.filter(({ reached }) => reached === 'on-air'),
  weeks: [],
  channels: ['own'],
  tests: [],
});

describe('who to call today', () => {
  it('lists the latest to stop first, with what they got to', () => {
    const calls = toCall(report([row('Old', {}), row('New', { reached: 'set-up', reachedAt: '2026-12-30T04:00:00.000Z' })]), NOW);
    expect(calls.map(({ row: { name }, why }) => [name, why])).toEqual([
      ['New', 'Set up, no menu yet. Stopped 2 days ago'],
      ['Old', 'Has a menu, no look or TV yet. Stopped 12 days ago'],
    ]);
  });

  it('leaves someone who started less than a day ago to it, across midnight too', () => {
    const late = report([row('Last night', { reachedAt: '2026-12-31T17:00:00.000Z' })]);
    expect(toCall(late, NOW)).toEqual([]);
    expect(stillAtIt(late, NOW).map(({ name }) => name)).toEqual(['Last night']);
  });

  it('puts a restaurant on air that went quiet first, though it signed up long before the period', () => {
    const old = row('Old friend', { ms: 60_000, reached: 'on-air', lastUsed: '2026-11-01' });
    const calls = toCall({ ...report([row('New', { reachedAt: '2026-12-30T04:00:00.000Z' })]), onAir: [old] }, NOW);
    expect(calls.map(({ row: { name }, why }) => [name, why])).toEqual([
      ['Old friend', 'On air, last used 61 days ago'],
      ['New', 'Has a menu, no look or TV yet. Stopped 2 days ago'],
    ]);
  });

  it('calls a restaurant on air that nobody has used for a week, and never one with no days recorded', () => {
    const onAir = { ms: 60_000, reached: 'on-air' } as const;
    const calls = toCall(report([row('Six days', { ...onAir, lastUsed: '2026-12-26' }), row('A week', { ...onAir, lastUsed: '2026-12-25' }), row('From before', onAir)]), NOW);
    expect(calls.map(({ row: { name }, why }) => [name, why])).toEqual([['A week', 'On air, last used 7 days ago']]);
  });
});

it('leaves one that was on air before we kept times alone, and calls it once it goes quiet', () => {
  const before = report([row('Long on', { reached: 'on-air' }), row('Just on', { reached: 'on-air', reachedAt: '2027-01-01T04:00:00.000Z' })]);
  expect([toCall(before, NOW), stillAtIt(before, NOW)]).toEqual([[], []]);
  expect(toCall(report([row('Long on', { reached: 'on-air', lastUsed: '2026-12-20' })]), NOW).map(({ why }) => why)).toEqual(['On air, last used 12 days ago']);
});

describe('the page’s first words', () => {
  it('says how many are on air, where most stop, and who has no name to show', () => {
    expect(summary(report([], { 'signed-up': 9, 'set-up': 7, menu: 7, look: 6, tv: 3, 'on-air': 3 }), 30)).toEqual([
      '9 signed up in the last 30 days, and 3 have a screen on air.',
      '3 of 6 stop before connecting a TV, the most at any step.',
      '2 have no restaurant yet, so there’s no name to show below.',
    ]);
  });

  it('says so when nobody came', () => {
    expect(summary(report([]), 7)).toEqual(['No restaurants yet in this period.']);
  });
});

it('writes times so they read at a glance', () => {
  expect([20_000, 18 * 60_000, 125 * 60_000, 120 * 60_000, 26 * 3_600_000, 80 * 3_600_000].map(durationText)).toEqual(['1 min', '18 min', '2 h 5 min', '2 h', '1 day', '3 days']);
});

it('names the rep who brought a restaurant, and never shows an id (MT-35)', () => {
  expect(['own', 'rep-1', 'rep-2'].map((channel) => channelName(channel, { 'rep-1': 'Ravi' }))).toEqual(['On their own', 'Ravi', 'A former rep']);
});
