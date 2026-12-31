import { describe, expect, it } from 'vitest';
import type { SlideCounts } from '@/features/screen/play-count';
import { checkCounts } from './checks';

const ZONE = 'Asia/Kolkata';
/** 1:20 pm on Friday 1 January 2027 in India. The hour began at 07:30 UTC. */
const NOW = new Date('2027-01-01T07:50:00Z');
const HOUR = Date.parse('2027-01-01T07:30:00Z');
const RUN = 'a'.repeat(32);
const hours = (count: number): number => count * 3_600_000;

const check = (slides: unknown, hour: number = HOUR, now: Date = NOW, timeZone = ZONE) => checkCounts([{ run: RUN, hour, slides }], now, timeZone);

describe('what a TV may say it played', () => {
  it('takes an hour that could be true', () => {
    const slides: SlideCounts = { 'menu:0': [40, 720], 'promo:promo-1': [60, 420] };
    expect(check(slides, HOUR - hours(1))).toEqual({ counts: [{ run: RUN, hour: HOUR - hours(1), slides }], refused: [] });
  });

  it.each<[string, SlideCounts, number, string]>([
    ['5,000 plays in an hour', { 'promo:promo-1': [5000, 35_000] }, HOUR - hours(1), 'too-many'],
    ['one slide on for longer than the hour', { 'promo:promo-1': [750, 3_750] }, HOUR - hours(1), 'too-many'],
    ['more than two zones could show', { 'menu:0': [200, 3_600], 'promo:a': [500, 3_500], 'promo:b': [100, 700] }, HOUR - hours(1), 'too-many'],
    ['a whole hour of plays 20 minutes into it', { 'promo:promo-1': [400, 2_800] }, HOUR, 'too-many'],
    ['plays shorter than any slide', { 'promo:promo-1': [100, 100] }, HOUR, 'slide-length'],
    ['plays longer than any slide', { 'menu:0': [1, 600] }, HOUR, 'slide-length'],
    ['an hour that has not come', { 'menu:0': [1, 18] }, HOUR + hours(1), 'future'],
    ['an hour more than 7 days old', { 'menu:0': [1, 18] }, HOUR - hours(7 * 24 + 1), 'too-old'],
    ['an hour that starts where the outlet’s does not', { 'menu:0': [1, 18] }, HOUR - hours(1.5), 'not-on-the-hour'],
    ['no plays at all', {}, HOUR, 'shape'],
    ['a slide of no known kind', { 'kiosk:1': [1, 18] }, HOUR, 'shape'],
    ['a slide with a very long id', { [`promo:${'x'.repeat(81)}`]: [1, 7] }, HOUR, 'shape'],
    ['more slides than a menu could have', Object.fromEntries(Array.from({ length: 301 }, (_, index) => [`spotlight:${index}`, [1, 6] as const])), HOUR - hours(1), 'shape'],
    ['half a play', { 'menu:0': [0.5, 9] }, HOUR, 'shape'],
  ])('refuses %s', (_, slides, hour, reason) => {
    expect(check(slides, hour)).toEqual({ counts: [], refused: [reason] });
  });

  it('takes the new hour from a TV whose clock is a little fast', () => {
    const justBefore = new Date(HOUR - 1_500);
    expect(check({ 'menu:0': [1, 18] }, HOUR, justBefore).refused).toEqual([]);
    expect(check({ 'menu:0': [1, 18] }, HOUR, new Date(HOUR - 121_000)).refused).toEqual(['future']);
  });

  it('takes the hour 7 days ago, for a TV that was cut off that long', () => {
    expect(check({ 'menu:0': [1, 18] }, HOUR - hours(7 * 24)).refused).toEqual([]);
  });

  it('goes by the outlet’s own hours', () => {
    expect(check({ 'menu:0': [1, 18] }, Date.parse('2027-01-01T07:15:00Z'), NOW, 'Asia/Kathmandu').refused).toEqual([]);
    expect(check({ 'menu:0': [1, 18] }, HOUR, NOW, 'Asia/Dubai').refused).toEqual(['not-on-the-hour']);
  });

  it('checks each hour by itself', () => {
    const good = { run: RUN, hour: HOUR, slides: { 'menu:0': [1, 18] } };
    const { counts, refused } = checkCounts([null, 'x', { ...good, hour: 9e99 }, { ...good, run: '../x' }, good], NOW, ZONE);
    expect(counts).toEqual([good]);
    expect(refused).toEqual(['shape', 'shape', 'shape', 'shape']);
  });
});
