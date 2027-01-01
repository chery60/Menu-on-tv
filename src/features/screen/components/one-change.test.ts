// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ScreenBundle } from '@/features/screens/bundle';
import { PROMO_SLIDE_MS } from '../loop';
import { LivePlayer } from './live-player';

/** New content that changes the side zone's slides comes in with one slide change, never by way of the old content's next slide (MT-23). */
const START = Math.ceil(Date.parse('2027-01-01T07:31:00Z') / 1_260_000) * 1_260_000;
const bundle = (version: string, promos: readonly string[]): ScreenBundle => ({
  version,
  name: 'Counter TV',
  layout: 'split',
  theme: 'paper',
  language: 'en',
  timing: { menuSeconds: 18, promoSeconds: 7 },
  qrCodes: {},
  servedAt: Date.now(),
  restaurant: {
    name: 'Chai Point',
    tagline: '',
    categories: [{ id: 'chai', name: 'Chai', items: [{ id: 'ginger', name: 'Ginger chai', price: 35, diet: 'veg', emoji: 'x' }] }],
    promos: promos.map((id) => ({ id, kind: 'combo', label: 'Combo', headline: `Deal ${id}`, line: '', emoji: 'x' })),
    ads: [],
    ticker: [],
  },
});

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

// React works as it does on a TV here, in turns, with no act(): what a turn leaves on the page is what the TV can paint.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
});
afterEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('goes straight to the new content’s slide when a dish sells out', async () => {
  vi.setSystemTime(START - 3_000);
  let served = bundle('v1', ['a', 'b', 'c', 'd']);
  vi.stubGlobal('fetch', async (url: string) => Response.json({ success: true, data: url.endsWith('/bundle') ? served : { version: served.version, serverNow: Date.now() } }));
  render(createElement(LivePlayer, { token: 'a'.repeat(43), initialBundle: served, pairUrl: 'menu/pair' }));
  globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  const until = async (seconds: number): Promise<void> => {
    while (Date.now() < START + seconds * 1_000) {
      await vi.advanceTimersByTimeAsync(10);
      await settle();
    }
  };
  // Late enough that the slide ends before the change has waited its 4 seconds.
  await until(PROMO_SLIDE_MS / 1_000 + 4);
  served = bundle('v2', ['a', 'c', 'd']);
  window.dispatchEvent(new Event('online'));

  const painted: string[] = [];
  const observer = new MutationObserver(() => {
    const deal = /Deal \w/.exec(document.querySelector('.scr-zone-side')!.textContent!)![0];
    if (painted.at(-1) !== deal) painted.push(deal);
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  await until((2 * PROMO_SLIDE_MS) / 1_000 + 2);
  observer.disconnect();
  expect(document.querySelector('[data-version]')!.getAttribute('data-version')).toBe('v2');
  expect(painted).toHaveLength(1);
}, 30_000);
