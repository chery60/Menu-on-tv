// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScreenBundle } from '@/features/screens/bundle';
import type { HourCount } from '../play-count';
import type { LayoutId, Restaurant } from '../types';
import { LivePlayer } from './live-player';

/** A whole TV, stage and all: content that changes while slides are on (MT-25, MT-31). Menu pages last 18 s and promos 7 s. */

const promo = (id: string, headline: string) => ({ id, kind: 'combo' as const, label: 'Combo', headline, line: 'x', emoji: 'x' });
const restaurant = (headline: string): Restaurant => ({
  name: 'Chai Point',
  tagline: '',
  categories: [{ id: 'chai', name: 'Chai', items: [{ id: 'masala', name: 'Masala chai', price: 30, diet: 'veg', emoji: 'x' }] }],
  promos: [promo('promo-a', headline), promo('promo-b', headline)],
  ads: [],
  ticker: [],
});
const bundle = (version: string, layout: LayoutId = 'split'): ScreenBundle => ({ version, name: 'Counter TV', layout, theme: 'paper', language: 'en', timing: { menuSeconds: 18, promoSeconds: 7 }, qrCodes: {}, restaurant: restaurant(`Deal ${version}`) });

/** Both loops start a new slide here: a multiple of 18 s and of the two promos' 14 s, just into an hour in India. */
const START = Math.ceil(Date.parse('2027-01-01T07:31:00Z') / 126_000) * 126_000;

let served: ScreenBundle;
let beats: { counts: HourCount[] }[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START - 5_000);
  beats = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/bundle')) return Response.json({ success: true, data: served });
    beats.push(JSON.parse(String(init?.body)) as { counts: HourCount[] });
    return Response.json({ success: true, data: { version: served.version, serverNow: Date.now(), hourStart: 30, counts: { saved: 1, refused: 0 } } });
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const version = (): string | null => document.querySelector('[data-version]')?.getAttribute('data-version') ?? null;

/** Lets `seconds` go by, one at a time, and tells when the content on screen changed. */
async function watch(seconds: number): Promise<readonly number[]> {
  const swaps: number[] = [];
  for (let second = 0; second < seconds; second += 1) {
    const before = version();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    if (version() !== before) swaps.push(Math.round((Date.now() - START) / 1_000));
  }
  return swaps;
}

async function open(layout: LayoutId): Promise<void> {
  served = bundle('v1', layout);
  render(createElement(LivePlayer, { token: 'a'.repeat(43), initialBundle: served, pairUrl: 'menu/pair' }));
  await watch(5);
}

/** The heartbeat that goes out when a TV is back online: it finds the new version. */
const goOnline = () => act(async () => void window.dispatchEvent(new Event('online')));

describe('content that changes while slides are on', () => {
  it('swaps once, at the next slide change, and counts each slide once, the one in progress too', async () => {
    await open('split');
    // Late enough that the slide ends before the change has waited its 4 seconds.
    await watch(5);
    served = bundle('v2');
    await goOnline();
    // The first promo ends at 7 s, while the menu page is up until 18 s.
    expect(await watch(14)).toEqual([8]);
    expect(document.body.textContent).toContain('Deal v2');
    await goOnline();
    expect(beats.at(-1)?.counts.map(({ slides }) => slides)).toEqual([{ 'promo:promo-a': [1, 7], 'promo:promo-b': [1, 7], 'menu:0': [1, 18] }]);
  });

  it('swaps within 4 seconds when no slide ends sooner, and still counts each slide once (MT-23)', async () => {
    await open('split');
    await watch(4);
    served = bundle('v2');
    await goOnline();
    expect(await watch(4)).toEqual([8]);
    served = bundle('v3');
    await goOnline();
    // The second promo is up until 14 s: its words change in place.
    expect(await watch(11)).toEqual([12]);
    expect(version()).toBe('v3');
    await goOnline();
    expect(beats.at(-1)?.counts.map(({ slides }) => slides)).toEqual([{ 'promo:promo-a': [1, 7], 'promo:promo-b': [1, 7], 'menu:0': [1, 18] }]);
  });

  it.each<[LayoutId, object]>([
    ['split', { 'menu:0': [2, 36], 'promo:promo-a': [3, 21], 'promo:promo-b': [2, 14] }],
    ['lbar', { 'menu:0': [2, 36], 'promo:promo-a': [3, 21], 'promo:promo-b': [2, 14] }],
    ['portrait', { 'menu:0': [2, 36], 'promo:promo-a': [3, 21], 'promo:promo-b': [2, 14] }],
    ['ticker', { 'menu:0': [2, 36] }],
    // The dish and the promos take turns on the whole screen: a page, a promo, a page, a promo.
    ['board', { 'menu:0': [1, 18], 'promo:promo-a': [1, 7] }],
    ['spotlight', { 'spotlight:masala': [4, 36] }],
  ])('counts on %s only what it draws', async (layout, slides) => {
    // The Full board's loop is 50 s long, so it starts at another moment.
    if (layout === 'board') vi.setSystemTime(Math.ceil(START / 50_000) * 50_000 - 5_000);
    await open(layout);
    await watch(37);
    await goOnline();
    expect(beats.at(-1)?.counts.map((hour) => hour.slides)).toEqual([slides]);
  });
});
