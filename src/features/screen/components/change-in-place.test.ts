// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScreenBundle } from '@/features/screens/bundle';
import { mainSlides, slideAt, slideLabel, type SlideAt } from '../loop';
import type { LayoutId, Restaurant } from '../types';
import { LivePlayer } from './live-player';

/** A whole TV when a dish sells out or a price changes in the middle of a slide (MT-23, MT-25). */

const LAYOUTS: readonly LayoutId[] = ['board', 'split', 'spotlight', 'lbar', 'ticker', 'portrait'];
const START = Math.ceil(Date.parse('2027-01-01T07:31:00Z') / 1_260_000) * 1_260_000;
const at = (seconds: number): number => START + seconds * 1_000;

let version = 0;
interface Change {
  readonly layout?: LayoutId;
  readonly price?: number;
  readonly soldOut?: boolean;
  readonly promos?: readonly string[];
  /** Fills this many menu pages on Ticker. */
  readonly pages?: number;
  readonly timing?: ScreenBundle['timing'];
}
const restaurant = ({ price = 30, soldOut = false, promos = ['a', 'b', 'c', 'd'], pages = 0 }: Change = {}): Restaurant => ({
  name: 'Chai Point',
  tagline: '',
  categories: [{ id: 'chai', name: 'Chai', items: [{ id: 'masala', name: 'Masala chai', price, diet: 'veg', emoji: 'x' }, { id: 'ginger', name: 'Ginger chai', price: 40, diet: 'veg', emoji: 'x', ...(soldOut ? { soldOut } : {}) }] }, ...Array.from({ length: pages * 3 }, (_, page) => ({ id: `more-${page}`, name: `More ${page}`, items: Array.from({ length: 9 }, (_unused, dish) => ({ id: `dish-${page}-${dish}`, name: `Dish ${dish}`, price, diet: 'veg' as const, emoji: 'x' })) }))],
  promos: promos.map((id) => ({ id, kind: 'combo', label: 'Combo', headline: `Deal ${id}`, line: 'x', price, emoji: 'x' })),
  ads: [],
  ticker: [],
});
/** Slides long enough that nothing ends while a change waits. */
const LONG = { menuSeconds: 60, promoSeconds: 15 };
const bundle = (change: Change = {}): ScreenBundle => ({ version: `v${(version += 1)}`, name: 'TV', layout: change.layout ?? 'split', theme: 'paper', language: 'en', timing: change.timing ?? LONG, qrCodes: {}, servedAt: Date.now(), restaurant: restaurant(change) });

let served: ScreenBundle;
let announce: (version: string) => void;

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('/bundle')) return Response.json({ success: true, data: { version: served.version, serverNow: Date.now() } });
    const has = (init?.headers as Record<string, string>)['If-None-Match'];
    return has === `"${served.version}"` ? new Response(null, { status: 304 }) : Response.json({ success: true, data: { ...served, servedAt: Date.now() } });
  });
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
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const playing = (): string => document.querySelector('[data-version]')!.getAttribute('data-version')!;
const slides = () => [...document.querySelectorAll('.scr-slide')];
const bars = () => [...document.querySelectorAll('.scr-progress')];
const until = async (seconds: number): Promise<void> => {
  while (Date.now() < at(seconds)) await act(() => vi.advanceTimersByTimeAsync(Math.min(100, at(seconds) - Date.now())));
};
async function open(first: ScreenBundle, seconds: number): Promise<void> {
  vi.setSystemTime(at(seconds - 1));
  served = first;
  render(createElement(LivePlayer, { token: 'a'.repeat(43), initialBundle: first, pairUrl: 'menu/pair' }));
  await until(seconds);
}
/** The live stream tells the TV what the server now has. */
const hear = (next: ScreenBundle) =>
  act(async () => {
    served = next;
    announce(next.version);
    await vi.advanceTimersByTimeAsync(20);
  });

describe('a change in the middle of a slide', () => {
  it.each(LAYOUTS)('comes in place on %s within 4 seconds: nothing comes in again, and the time bars carry on', async (layout) => {
    await open(bundle({ layout }), 2);
    const before = { slides: slides(), bars: bars(), styles: bars().map((bar) => bar.getAttribute('style')) };
    const next = bundle({ layout, price: 35 });
    await hear(next);
    await until(6.2);
    expect(playing()).toBe(next.version);
    expect(document.body.textContent).toContain('35');
    // On every part of the screen: the dish and the promos all cost 30 before.
    expect(document.body.textContent).not.toContain('30');
    expect(slides()).toEqual(before.slides);
    expect(slides().every((slide, index) => slide === before.slides[index])).toBe(true);
    expect(bars().every((bar, index) => bar === before.bars[index])).toBe(true);
    expect(bars().map((bar) => bar.getAttribute('style'))).toEqual(before.styles);
  });

  it('shows a dish sold out where it was, and no other row moves', async () => {
    await open(bundle(), 2);
    const rows = [...document.querySelectorAll('.scr-row')];
    await hear(bundle({ soldOut: true }));
    await until(6.2);
    expect([...document.querySelectorAll('.scr-row')].every((row, index) => row === rows[index])).toBe(true);
    expect(rows.map((row) => row.classList.contains('is-sold-out'))).toEqual([false, true]);
  });

  describe('that changes which slides there are', () => {
    const TIMING = { menuSeconds: 18, promoSeconds: 7 };
    /** Makes the change so that it comes up while no slide ends and `isRight` holds for the slides in play, and tells what came of it. */
    async function swap(layout: LayoutId, before: Change, after: Change, isRight: (old: SlideAt, stale: SlideAt, next: SlideAt) => boolean) {
      const [old, next] = [before, after].map((change) => mainSlides(layout, restaurant(change), 1, TIMING));
      const second = Array.from({ length: 2_000 }, (_, index) => index + 10).find((candidate) => {
        const comesUp = at(candidate) + 4_020;
        // The TV last looked at its clock when the side zone changed, seen or not.
        const lastLook = Math.floor(comesUp / 7_000) * 7_000 + 30;
        const [oldSlide, nextSlide] = [slideAt(old, comesUp), slideAt(next, comesUp)];
        const isQuiet = lastLook < at(candidate) - 100 && oldSlide.elapsedMs > comesUp - lastLook && nextSlide.endsAt - comesUp > 500;
        return isQuiet && isRight(oldSlide, slideAt(next, lastLook), nextSlide);
      });
      if (second === undefined) throw new Error('No moment like that.');
      await open(bundle({ ...before, layout, timing: TIMING }), second);
      const slide = slides()[0];
      const added = new Set<Element>();
      const observer = new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach((node) => node instanceof Element && [node, ...node.querySelectorAll('*')].filter((entry) => entry.matches('.scr-slide')).forEach((entry) => added.add(entry)))));
      observer.observe(document.body, { subtree: true, childList: true });
      await hear(bundle({ ...after, layout, timing: TIMING }));
      await until(second + 4.2);
      observer.disconnect();
      return { slidesAdded: added.size, isNew: slides()[0] !== slide, shows: document.querySelector<HTMLElement>('[data-slide]')!.dataset.slide, shouldShow: slideLabel(slideAt(next, Date.now()).slide) };
    }

    it('goes to the right slide in one step, never by way of where the loop was a moment ago', async () => {
      const { shouldShow, ...result } = await swap('ticker', { pages: 2 }, { pages: 3 }, (...three) => new Set(three.map(({ index }) => index)).size === 3);
      expect(result).toEqual({ slidesAdded: 1, isNew: true, shows: shouldShow });
    });

    it('plays the usual change when another slide has the same place in the loop', async () => {
      const { shouldShow, ...result } = await swap('board', {}, { promos: ['b', 'c', 'd'] }, (old, _stale, next) => old.index === next.index && slideLabel(old.slide) !== slideLabel(next.slide));
      expect(result).toEqual({ slidesAdded: 1, isNew: true, shows: shouldShow });
    });
  });

  it('puts several changes in a row on the TV, each within 4 seconds of landing', async () => {
    await open(bundle(), 2);
    const first = bundle({ price: 31 });
    await hear(first);
    await until(5);
    const second = bundle({ price: 32 });
    await hear(second);
    // The first one's time is up; the second had landed by then, so both are on.
    await until(6.2);
    expect(playing()).toBe(second.version);
    await until(7);
    const third = bundle({ price: 33 });
    await hear(third);
    await until(11.2);
    expect(playing()).toBe(third.version);
  });

  it('drops a change that was taken back before it came up', async () => {
    const before = bundle();
    await open(before, 2);
    await hear(bundle({ soldOut: true }));
    await until(3);
    await hear(before);
    await until(14);
    expect(playing()).toBe(before.version);
  });

  it('never puts up a price that was taken back while the TV was still fetching it', async () => {
    const before = bundle();
    await open(before, 2);
    const quick = fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const response = await quick(url, init);
      if (url.endsWith('/bundle')) await new Promise((resolve) => setTimeout(resolve, 500));
      return response;
    });
    await hear(bundle({ price: 35 }));
    await hear(before);
    const seen = new Set<string>();
    for (let second = 3; second < 14; second += 1) {
      await until(second);
      seen.add(playing());
    }
    expect([...seen]).toEqual([before.version]);
  });

  describe('taken back on a slow line', () => {
    /** Every answer about the content reaches the TV this much later. */
    const slowDown = (ms: number): void => {
      const quick = fetch;
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const response = await quick(url, init);
        if (url.endsWith('/bundle')) await new Promise((resolve) => setTimeout(resolve, ms));
        return response;
      });
    };

    it('never comes up when a slide ends while the TV is asking again', async () => {
      const before = bundle();
      await open(before, 2);
      slowDown(2_500);
      await until(10.5);
      await hear(bundle({ price: 35 }));
      await until(11.5);
      await hear(before);
      const seen = new Set<string>();
      // The new price is here at 13 s, the side zone changes at 15 s, and the TV knows better at 15.5 s.
      for (let second = 12; second < 40; second += 0.5) {
        await until(second);
        seen.add(playing());
      }
      expect([...seen]).toEqual([before.version]);
    });

    it('goes again within 4 seconds of the answer when it did come up', async () => {
      const before = bundle();
      await open(before, 2);
      slowDown(5_000);
      await hear(bundle({ price: 35 }));
      await until(3);
      await hear(before);
      await until(16.5);
      expect(playing()).toBe(before.version);
      expect(document.body.textContent).not.toContain('35');
    });
  });

  it('fetches the content on screen again when a change was taken back, so the offline copy isn’t the change', async () => {
    const before = bundle();
    await open(before, 2);
    const quick = fetch;
    const saved: string[] = [];
    // The service worker saves whole answers only, never a "nothing new".
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const response = await quick(url, init);
      if (url.endsWith('/bundle') && response.status === 200) saved.push((await response.clone().json()).data.version);
      return response;
    });
    const change = bundle({ price: 35 });
    await hear(change);
    await until(3);
    await hear(before);
    await until(5);
    expect(saved).toEqual([change.version, before.version]);
  });

  it('never puts up the service worker’s saved copy of a change that was taken back', async () => {
    const before = bundle();
    await open(before, 2);
    const quick = fetch;
    let saved: unknown;
    let isDown = false;
    // With no answer from the server, the service worker hands over the last content it saved, as it was.
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!url.endsWith('/bundle')) return quick(url, init);
      if (isDown) return Response.json(saved);
      const response = await quick(url, init);
      if (response.status === 200) saved = await response.clone().json();
      return response;
    });
    await hear(bundle({ price: 35 }));
    await until(3);
    isDown = true;
    await hear(before);
    await until(12);
    expect(playing()).toBe(before.version);
  });

  it('brings a change up that was made again when something on the way always sends the whole answer', async () => {
    const before = bundle();
    await open(before, 2);
    const quick = fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => quick(url, url.endsWith('/bundle') ? { ...init, headers: { 'If-None-Match': '' } } : init));
    const change = bundle({ price: 35 });
    await hear(change);
    // Not at 3 s, when the heartbeat asks: two answers never leave the server at the same millisecond.
    await until(3.5);
    await act(async () => announce(before.version));
    await hear(change);
    await until(8);
    expect(playing()).toBe(change.version);
  });

  it('brings a change up that was taken back and then made again', async () => {
    const before = bundle();
    await open(before, 2);
    const change = bundle({ price: 35 });
    await hear(change);
    await hear(before);
    await hear(change);
    await until(6.5);
    expect(playing()).toBe(change.version);
  });
});

it('runs each zone’s time bar once from start to end, whatever the other zone does', async () => {
  await open(bundle({ timing: { menuSeconds: 18, promoSeconds: 7 } }), 1);
  const [menuBar] = bars();
  const style = menuBar.getAttribute('style');
  // The side zone changes at 7 s and 14 s.
  await until(15);
  expect(bars()[0]).toBe(menuBar);
  expect(menuBar.getAttribute('style')).toBe(style);
});
