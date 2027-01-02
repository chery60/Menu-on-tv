// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScreenBundle } from '@/features/screens/bundle';
import type { LayoutId, Promo, Restaurant } from '../types';
import { LivePlayer } from './live-player';

/** The moving line drops a promo and its price at the promo's end, on a TV with no network too (MT-26, check 6). */
const END = Date.parse('2027-01-01T17:00:00+05:30');
const DAY_MS = 24 * 3_600_000;

const HAPPY: Promo = { id: 'happy', kind: 'happy-hour', label: 'Happy hour', headline: 'Chai hour', line: '', emoji: 'x', price: 20, endsAt: END };
const COMBO: Promo = { id: 'combo', kind: 'combo', label: 'Combo', headline: 'Chai and samosa', line: '', emoji: 'x', price: 45 };
const DISH: Promo = { id: 'item-ginger', kind: 'special', label: 'Bestseller', headline: 'Ginger chai', line: '', emoji: 'x', price: 35 };

const LINES: Readonly<Record<string, string>> = { happy: 'Happy hour: Chai hour, ₹20', combo: 'Combo: Chai and samosa, ₹45', 'item-ginger': 'Bestseller: Ginger chai, ₹35' };

const bundle = (layout: LayoutId, playing: Partial<Restaurant> & { readonly promos: readonly Promo[] }): ScreenBundle => ({
  version: 'v1',
  name: 'Counter TV',
  layout,
  theme: 'paper',
  language: 'en',
  timing: { menuSeconds: 60, promoSeconds: 15 },
  qrCodes: {},
  servedAt: Date.now(),
  restaurant: {
    name: 'Chai Point',
    tagline: 'Fresh chai all day',
    categories: [{ id: 'chai', name: 'Chai', items: [{ id: 'ginger', name: 'Ginger chai', price: 35, diet: 'veg', emoji: 'x' }] }],
    ads: [],
    ticker: playing.promos.map(({ id }) => LINES[id]),
    ...playing,
  },
});

const line = (): readonly (string | null)[] => [...document.querySelectorAll('.scr-ticker-run:not([aria-hidden]) .scr-ticker-item')].map((item) => item.textContent);

function play(from: number, layout: LayoutId, playing: Parameters<typeof bundle>[1]): void {
  vi.setSystemTime(from);
  render(createElement(LivePlayer, { token: 'a'.repeat(43), initialBundle: bundle(layout, playing), pairUrl: 'menu/pair' }));
}
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('Failed to fetch');
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the moving line on a TV with no network', () => {
  for (const layout of ['ticker', 'lbar'] as const) {
    it(`keeps a promo until its end and drops it then, and keeps the others (${layout})`, async () => {
      play(END - 9_000, layout, { promos: [HAPPY, COMBO] });
      await wait(8_900);
      expect(line()).toEqual([LINES.happy, LINES.combo]);
      await wait(200);
      expect(line()).toEqual([LINES.combo]);
    });
  }

  it('drops a promo at its end where the ready numbers and the line share the bottom', async () => {
    vi.setSystemTime(END - 1_000);
    const shared = { ...bundle('ticker', { promos: [HAPPY, COMBO] }), readyNumbers: true as const };
    render(createElement(LivePlayer, { token: 'a'.repeat(43), initialBundle: shared, pairUrl: 'menu/pair' }));
    expect(line()).toEqual([LINES.happy, LINES.combo]);
    await wait(1_100);
    expect(line()).toEqual([LINES.combo]);
  });

  it('goes on to the featured dishes when every promo has ended', async () => {
    play(END - 1_000, 'ticker', { promos: [HAPPY], featured: [DISH] });
    await wait(1_100);
    expect(line()).toEqual([LINES['item-ginger']]);
  });

  it('still names the size a price is for in the line it makes itself', async () => {
    play(END - 1_000, 'ticker', { promos: [HAPPY], featured: [{ ...DISH, headline: 'Masala chai', price: 180, size: 'Half' }] });
    await wait(1_100);
    expect(line()).toEqual(['Bestseller: Masala chai (Half), ₹180']);
  });

  it('says the restaurant’s name when nothing is left to say', async () => {
    play(END - 1_000, 'ticker', { promos: [HAPPY] });
    await wait(1_100);
    expect(line()).toEqual(['Chai Point', 'Fresh chai all day']);
  });

  it('is right at once on a TV switched on after the end', async () => {
    play(END + 3_600_000, 'ticker', { promos: [HAPPY, COMBO] });
    await wait(10);
    expect(line()).toEqual([LINES.combo]);
  });

  it('waits quietly for an end that is further off than a timer can count', async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout');
    play(END - 40 * DAY_MS, 'ticker', { promos: [HAPPY, COMBO] });
    await wait(50_000);
    expect(timers.mock.calls.length).toBeLessThan(50);
    expect(line()).toEqual([LINES.happy, LINES.combo]);
  });
});
