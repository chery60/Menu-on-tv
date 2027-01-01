// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScreenBundle } from '@/features/screens/bundle';
import type { LayoutId, Restaurant } from '../types';
import { LivePlayer } from './live-player';

/** A whole TV that hears of a new special (MT-25): it goes up at once in the side zone, and only for a pick. */

const promo = (id: string) => ({ id, kind: 'combo' as const, label: 'Combo', headline: id, line: 'x', emoji: 'x' });
const special = (id: string, setAt: number, promos = ['a', 'b', 'c', 'd']): Partial<Restaurant> => ({ specialId: id, specialSetAt: setAt, promos: [{ ...promo(`special-${id}`), kind: 'special' }, ...promos.map(promo)] });

let version = 0;
const bundle = (change: Partial<Restaurant> = {}, rest: Partial<ScreenBundle> = {}): ScreenBundle => ({
  version: `v${(version += 1)}`,
  name: 'Counter TV',
  layout: 'split',
  theme: 'paper',
  language: 'en',
  timing: { menuSeconds: 18, promoSeconds: 7 },
  qrCodes: {},
  servedAt: Date.now(),
  ...rest,
  restaurant: {
    name: 'Chai Point',
    tagline: '',
    categories: [{ id: 'chai', name: 'Chai', items: [{ id: 'masala', name: 'Masala chai', price: 30, diet: 'veg', emoji: 'x' }] }],
    promos: ['a', 'b', 'c', 'd'].map(promo),
    ads: [],
    ticker: [],
    ...change,
  },
});

/** Menu pages (18 s), these four promos (28 s) and five of them (35 s) all start a pass here. */
const START = Math.ceil(Date.parse('2027-01-01T07:31:00Z') / 1_260_000) * 1_260_000;
const at = (seconds: number): number => START + seconds * 1_000;

let served: ScreenBundle;
let isCut = false;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(at(-5));
  isCut = false;
  vi.stubGlobal('fetch', async (url: string) => {
    if (isCut) throw new TypeError('Failed to fetch');
    return Response.json({ success: true, data: url.endsWith('/bundle') ? served : { version: served.version, serverNow: Date.now() } });
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const side = (): string => document.querySelector<HTMLElement>('[data-side]')!.dataset.side!.replace('promo:', '');
const playing = (): string => document.querySelector('[data-version]')!.getAttribute('data-version')!;
/** The side slide's element: a new one is what plays the usual change. */
const sideSlide = () => document.querySelector('.scr-zone-side .scr-slide, .scr-zone-hero .scr-slide');

async function until(seconds: number): Promise<void> {
  while (Date.now() < at(seconds)) await act(() => vi.advanceTimersByTimeAsync(Math.min(100, at(seconds) - Date.now())));
}
async function open(first: ScreenBundle, seconds = 0.5): Promise<void> {
  served = first;
  render(createElement(LivePlayer, { token: 'a'.repeat(43), initialBundle: first, pairUrl: 'menu/pair' }));
  await until(seconds);
}
/** The TV hears that something changed, by its heartbeat. */
async function hear(next: ScreenBundle): Promise<void> {
  served = next;
  await act(async () => {
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(20);
  });
}
/** Each slide that comes up in the side zone from now on, and the second it did. */
async function watch(seconds: number): Promise<readonly [string, number][]> {
  const seen: [string, number][] = [];
  const end = Date.now() + seconds * 1_000;
  let element = sideSlide();
  while (Date.now() < end) {
    await act(() => vi.advanceTimersByTimeAsync(100));
    if (sideSlide() !== element) seen.push([side(), Math.floor((Date.now() - START) / 1_000)]);
    element = sideSlide();
  }
  return seen;
}

describe('a new special on a TV', () => {
  it.each<LayoutId>(['split', 'lbar', 'portrait'])('comes up on %s as soon as the TV hears of it, with the usual change, and once', async (layout) => {
    await open(bundle({}, { layout }));
    await until(3);
    expect(side()).toBe('a');
    const before = sideSlide();
    await hear(bundle(special('lassi', at(2)), { layout }));
    expect(side()).toBe('special-lassi');
    expect(sideSlide()).not.toBe(before);
    // The loop's own turn for it is 7 s to 14 s: it stays up, and doesn't come in again.
    expect(await watch(20)).toEqual([
      ['a', 14],
      ['b', 21],
    ]);
  });

  it('stays for a promo’s length when it lands just before a slide would have changed', async () => {
    await open(bundle());
    await until(6.5);
    await hear(bundle(special('lassi', at(6))));
    expect(side()).toBe('special-lassi');
    expect(await watch(16)).toEqual([['a', 21]]);
  });

  it('comes up when the TV hears of it late, after the loop’s own turn for it', async () => {
    await open(bundle());
    await until(50.5);
    await hear(bundle(special('lassi', at(1))));
    expect(side()).toBe('special-lassi');
    expect((await watch(14)).map(([, second]) => second)).toEqual([63]);
  });

  it('gives way at once to another pick, and at the next change when it is removed', async () => {
    await open(bundle());
    await until(3);
    await hear(bundle(special('lassi', at(2))));
    await until(5);
    const lassi = sideSlide();
    await hear(bundle(special('coffee', at(4.5))));
    expect(side()).toBe('special-coffee');
    expect(sideSlide()).not.toBe(lassi);
    await hear(bundle());
    await until(7.2);
    expect(side()).toBe('b');
  });

  it('takes a new price without coming in again', async () => {
    await open(bundle());
    await until(3);
    await hear(bundle(special('lassi', at(2))));
    const before = sideSlide();
    const { promos = [], ...rest } = special('lassi', at(2));
    await hear(bundle({ ...rest, promos: promos.map((entry) => ({ ...entry, price: 99 })) }));
    await until(13.9);
    expect(sideSlide()).toBe(before);
    expect(sideSlide()?.textContent).toContain('99');
  });

  it('waits its turn when it comes back in stock', async () => {
    await open(bundle(special('lassi', at(-20))), 8);
    await hear(bundle());
    await until(22);
    const before = [side(), playing()];
    expect(before[0]).not.toBe('special-lassi');
    await hear(bundle(special('lassi', at(-20))));
    expect([side(), playing()]).toEqual(before);
  });

  it('waits its turn on a TV that starts, even when its saved page is older than its saved menu', async () => {
    const page = bundle();
    served = bundle(special('lassi', at(-20)), { servedAt: Date.now() + 1 });
    render(createElement(LivePlayer, { token: 'a'.repeat(43), initialBundle: page, pairUrl: 'menu/pair' }));
    await until(-4);
    expect(playing()).toBe(served.version);
    expect(side()).toBe('a');
  });

  it('waits its turn on a TV that comes back after a cut, and the next pick comes up at once again', async () => {
    await open(bundle());
    await until(3);
    isCut = true;
    await act(async () => void window.dispatchEvent(new Event('offline')));
    await until(30);
    const before = [side(), playing()];
    isCut = false;
    await hear(bundle(special('lassi', at(10))));
    expect([side(), playing()]).toEqual(before);
    await until(40);
    await hear(bundle(special('coffee', at(39))));
    expect(side()).toBe('special-coffee');
  });

  it('comes up at once after one failed heartbeat, once the live stream says the TV has the latest menu', async () => {
    let announce: (version: string) => void = () => undefined;
    vi.stubGlobal(
      'EventSource',
      class {
        readonly readyState = 1;
        addEventListener(type: string, listener: (event: Event) => void): void {
          if (type === 'version') announce = (data) => listener(new MessageEvent('version', { data }));
        }
        close(): void {}
      },
    );
    await open(bundle());
    await until(2);
    isCut = true;
    await act(async () => void window.dispatchEvent(new Event('online')));
    isCut = false;
    await act(async () => announce(served.version));
    await until(3);
    served = bundle(special('lassi', at(2)));
    await act(async () => {
      announce(served.version);
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(side()).toBe('special-lassi');
  });

  it.each<LayoutId>(['board', 'ticker', 'spotlight'])('changes nothing in the middle of a slide on %s', async (layout) => {
    await open(bundle({}, { layout }));
    await until(3);
    const before = playing();
    await hear(bundle(special('lassi', at(2)), { layout }));
    expect(playing()).toBe(before);
  });
});
