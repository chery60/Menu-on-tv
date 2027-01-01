// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ScreenBundle } from '@/features/screens/bundle';
import { LivePlayer } from './live-player';

/** A price changed and taken back before the TV had it up (MT-23). The side zone changes every 15 seconds; new content waits 20 at most. */
const START = Math.ceil(Date.parse('2027-01-01T07:31:00Z') / 1_260_000) * 1_260_000;
const bundle = (version: string, price: number): ScreenBundle => ({
  version,
  name: 'Counter TV',
  layout: 'split',
  theme: 'paper',
  language: 'en',
  timing: { menuSeconds: 60, promoSeconds: 15 },
  qrCodes: {},
  servedAt: START,
  restaurant: {
    name: 'Chai Point',
    tagline: '',
    categories: [{ id: 'chai', name: 'Chai', items: [{ id: 'masala', name: 'Masala chai', price, diet: 'veg', emoji: 'x' }] }],
    promos: ['a', 'b', 'c', 'd'].map((id) => ({ id, kind: 'combo', label: 'Combo', headline: `Deal ${id}`, line: '', emoji: 'x' })),
    ads: [],
    ticker: [],
  },
});
const BEFORE = bundle('before', 30);
const CHANGE = bundle('change', 777);

let served: ScreenBundle;
let announce: (version: string) => void;
let answersAfterMs: number;
/** What the service worker keeps: whole answers only, never a "nothing new". */
let saved: ScreenBundle | undefined;
/** No answer from the server to a request for content, so the service worker hands over what it kept, as it was. */
let isDown: boolean;

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  served = BEFORE;
  answersAfterMs = 20;
  saved = undefined;
  isDown = false;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('/bundle')) return Response.json({ success: true, data: { version: served.version, serverNow: Date.now() } });
    if (isDown) return Response.json({ success: true, data: saved });
    const isSame = (init?.headers as Record<string, string>)['If-None-Match'] === `"${served.version}"`;
    const data = { ...served, servedAt: Date.now() };
    if (!isSame) saved = data;
    await new Promise((resolve) => setTimeout(resolve, answersAfterMs));
    return isSame ? new Response(null, { status: 304 }) : Response.json({ success: true, data });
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
  render(createElement(LivePlayer, { token: 'a'.repeat(43), initialBundle: BEFORE, pairUrl: 'menu/pair' }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const playing = (): string => document.querySelector('[data-version]')!.getAttribute('data-version')!;
/** Plays on until that many seconds after the start, and tells every version that was up on the way. */
async function until(seconds: number): Promise<readonly string[]> {
  const seen = new Set<string>();
  while (Date.now() < START + seconds * 1_000) {
    await act(() => vi.advanceTimersByTimeAsync(100));
    seen.add(playing());
  }
  return [...seen];
}
/** The live stream tells the TV what the server now has. */
const hear = (next: ScreenBundle) =>
  act(async () => {
    served = next;
    announce(next.version);
    await vi.advanceTimersByTimeAsync(0);
  });

it.each([20, 2_500, 5_000])('never comes up when answers take %i ms', async (ms) => {
  await until(8);
  answersAfterMs = ms;
  await hear(CHANGE);
  await until(9);
  await hear(BEFORE);
  expect(await until(58)).toEqual(['before']);
});

it('is no longer the offline copy', async () => {
  await until(8);
  await hear(CHANGE);
  await until(9);
  await hear(BEFORE);
  await until(10);
  expect(saved?.version).toBe('before');
});

it('never comes up from the service worker’s saved copy while the server is away', async () => {
  await until(8);
  await hear(CHANGE);
  await until(9);
  isDown = true;
  await hear(BEFORE);
  // Past the next slides and the 20 seconds.
  expect(await until(58)).toEqual(['before']);
});

it('comes up when the price is changed again after all', async () => {
  await until(8);
  await hear(CHANGE);
  await until(9);
  await hear(BEFORE);
  await hear(CHANGE);
  await until(16);
  expect(playing()).toBe('change');
});
