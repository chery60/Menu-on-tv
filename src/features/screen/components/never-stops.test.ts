// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScreenBundle } from '@/features/screens/bundle';
import { LivePlayer } from './live-player';

/**
 * A TV plays on whatever answers in our server's place, or doesn't, and has new content within a minute of our server
 * coming back. Only our server saying that this TV was removed stops it.
 */

const bundle = (version: string): ScreenBundle => ({
  version,
  name: 'Counter TV',
  layout: 'split',
  theme: 'paper',
  language: 'en',
  timing: { menuSeconds: 18, promoSeconds: 7 },
  qrCodes: {},
  restaurant: {
    name: 'Chai Point',
    tagline: 'Fresh all day',
    categories: [{ id: 'chai', name: 'Chai', items: [{ id: 'masala', name: 'Masala chai', price: 30, diet: 'veg', emoji: 'x' }] }],
    promos: ['a', 'b'].map((id) => ({ id, kind: 'combo' as const, label: 'Combo', headline: `Deal ${id}`, line: 'Ask', price: 30, emoji: 'x' })),
    ads: [],
    ticker: [],
  },
});

const MINUTE = 60_000;
let answer: (url: string, signal?: AbortSignal | null) => Promise<Response>;
/** Requests with no answer yet. A browser opens six connections to one address, and no more. */
let waiting = 0;

const ours = (version: string) => async (url: string): Promise<Response> =>
  Response.json({ success: true, data: url.endsWith('/bundle') ? bundle(version) : { version, serverNow: Date.now() } });
const reply = (status: number, body: string, headers: Record<string, string> = {}) => async (): Promise<Response> => new Response(body, { status, headers });
const hangs = (_url: string, signal?: AbortSignal | null): Promise<Response> => new Promise((_, drop) => signal?.addEventListener('abort', () => drop(new DOMException('Aborted', 'AbortError'))));

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-01-01T07:31:00Z') });
  waiting = 0;
  answer = ours('v1');
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (waiting >= 6) return new Promise<Response>(() => undefined);
    waiting += 1;
    try {
      return await answer(url, init?.signal);
    } finally {
      waiting -= 1;
    }
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function pass(ms: number): Promise<void> {
  for (let passed = 0; passed < ms; passed += 500) await act(() => vi.advanceTimersByTimeAsync(500));
}
async function start(): Promise<void> {
  render(createElement(LivePlayer, { token: 'a'.repeat(43), initialBundle: bundle('v1'), pairUrl: 'menu/pair' }));
  await pass(5_000);
}
const playing = (): string | undefined => document.querySelector<HTMLElement>('[data-version]')?.dataset.version;
const deal = (): string | undefined => document.querySelector('.scr-zone-side')?.textContent?.match(/Deal \w/)?.[0];

it.each([
  ['another server, which doesn’t know this TV', reply(404, '{"success":false,"error":"This screen link no longer works. Open /pair on the TV to connect it again."}')],
  ['a 410', reply(410, 'Gone')],
  ['a sign-in page', reply(200, '<h1>Sign in to the Wi-Fi</h1>')],
  ['somebody else’s JSON', reply(200, '{"success":true,"data":{"version":"zz","restaurant":{}}}')],
  ['an error', reply(502, 'Bad gateway')],
  ['nothing at all', hangs],
  ['a dropped connection', async () => Promise.reject(new TypeError('Failed to fetch'))],
])('plays on through %s, for seconds or minutes, then takes new content within a minute', async (_, wrong) => {
  await start();
  for (const ms of [8_000, 8 * MINUTE]) {
    const next = `v${ms}`;
    answer = wrong;
    window.dispatchEvent(new Event('online'));
    const seen = new Set<string | undefined>();
    for (let passed = 0; passed < ms; passed += 1_000) {
      await pass(1_000);
      seen.add(deal());
      expect(waiting).toBeLessThanOrEqual(2);
    }
    expect(seen).not.toContain(undefined);
    if (ms > MINUTE) expect(seen.size).toBe(2);
    answer = ours(next);
    await pass(MINUTE);
    expect(playing()).toBe(next);
  }
});

it.each([
  ['in the header', reply(404, '{"success":false}', { 'X-MenuOnTV-Screen': 'removed' })],
  ['in the body alone, when something on the way drops our header', reply(404, '{"success":false,"details":["menuontv: this screen was removed"]}')],
])('stops when our server says that it was removed, %s', async (_, removed) => {
  await start();
  answer = removed;
  await pass(MINUTE);
  expect(playing()).toBeUndefined();
  expect(document.body.textContent).toContain('This screen link no longer works.');
});

describe('when our server says that it doesn’t know this TV', () => {
  const unknown = reply(404, '{"success":false,"details":["menuontv: this screen is not known here"]}');
  const card = (): boolean => document.body.textContent!.includes('This screen link no longer works.');

  it('plays on for minutes, then says that the link no longer works, and plays again by itself once it is known', async () => {
    await start();
    answer = unknown;
    await pass(4 * MINUTE);
    expect([playing(), card()]).toEqual(['v1', false]);
    await pass(2 * MINUTE);
    expect([playing(), card()]).toEqual([undefined, true]);
    // Nobody answering changes nothing.
    answer = hangs;
    await pass(3 * MINUTE);
    expect(card()).toBe(true);
    answer = ours('v2');
    await pass(MINUTE);
    expect([playing(), card()]).toEqual(['v2', false]);
  });

  it('counts only minutes without a break', async () => {
    await start();
    for (const between of [ours('v1'), reply(502, 'Bad gateway'), ours('v1')]) {
      answer = unknown;
      await pass(4 * MINUTE);
      answer = between;
      await pass(MINUTE);
    }
    expect([playing(), card()]).toEqual(['v1', false]);
  });
});

it('fetches again when the menu changes while a fetch is on its way', async () => {
  await start();
  let release = (): void => undefined;
  const slow = ours('v2')('/bundle');
  answer = (url) => (url.endsWith('/bundle') ? new Promise((done) => (release = () => done(slow))) : ours('v2')(url));
  await act(async () => window.dispatchEvent(new Event('online')));
  await pass(1_000);
  answer = ours('v3');
  await act(async () => window.dispatchEvent(new Event('online')));
  release();
  await pass(20_000);
  expect(playing()).toBe('v3');
});

it('still hears of new content on an old TV whose browser can’t cancel a request, also after one never got an answer', async () => {
  vi.stubGlobal('AbortController', undefined);
  await start();
  answer = ours('v2');
  await pass(MINUTE + 20_000);
  expect(playing()).toBe('v2');
  answer = hangs;
  await pass(MINUTE);
  answer = ours('v3');
  await pass(MINUTE);
  expect(playing()).toBe('v3');
});
