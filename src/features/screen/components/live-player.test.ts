// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScreenBundle } from '@/features/screens/bundle';
import { TV_ANSWER } from '@/features/screens/tv-answer';
import type { HourCount } from '../play-count';
import { LivePlayer } from './live-player';
import type { ScreenStageProps } from './screen-stage';

/** The stage is not under test: `change` stands in for a slide change on it. */
const stage = vi.hoisted(() => ({ change: undefined as ScreenStageProps['onBoundary'] }));
vi.mock('./screen-player', () => ({
  ScreenPlayer: ({ onBoundary, restaurant }: ScreenStageProps) => {
    stage.change = onBoundary;
    return createElement('p', null, `Playing ${restaurant.name}`);
  },
}));

const bundle = { version: 'v1', name: 'Counter TV', layout: 'split', theme: 'paper', language: 'en', timing: { menuSeconds: 18, promoSeconds: 7 }, qrCodes: {}, restaurant: { name: 'Chai Point', tagline: '', categories: [], promos: [], ads: [], ticker: [] } } as unknown as ScreenBundle;
const TOKEN = 'a'.repeat(43);
const promo = { kind: 'promo', durationMs: 7_000, promo: { id: 'promo-1', kind: 'combo', label: 'Combo', headline: 'x', line: '', emoji: '' } } as const;

let answer: () => Promise<Response>;
let beats: { counts: HourCount[] }[];

/** Plays one promo from start to end. */
async function playPromo(): Promise<void> {
  const shown = (endsAt: number) => stage.change?.('menu:0', [{ slide: promo, endsAt }]);
  act(() => void shown(Date.now() + 7_000));
  await act(() => vi.advanceTimersByTimeAsync(7_000));
  act(() => void shown(Date.now() + 7_000));
}
const nextBeat = () => act(() => vi.advanceTimersByTimeAsync(60_000));
const isPlaying = (): boolean => document.body.textContent?.includes('Playing Chai Point') ?? false;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-01-01T07:40:00Z'));
  beats = [];
  answer = async () => Response.json({ success: true, data: { version: 'v1', serverNow: Date.now(), hourStart: 30, counts: { saved: 1, refused: 0 } } });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('/beat')) return new Response(null, { status: 304 });
    beats.push(JSON.parse(String(init?.body)) as { counts: HourCount[] });
    return answer();
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const open = async (): Promise<void> => {
  render(createElement(LivePlayer, { token: TOKEN, initialBundle: bundle, pairUrl: 'menu/pair' }));
  // The first heartbeat.
  await act(() => vi.advanceTimersByTimeAsync(2_000));
};

describe('a TV sends what it played with its heartbeat', () => {
  it('sends the hour so far, each minute', async () => {
    await open();
    await playPromo();
    await nextBeat();
    await playPromo();
    await nextBeat();
    expect(beats.map(({ counts }) => counts.map(({ hour, slides }) => [new Date(hour).toISOString(), slides]))).toEqual([[], [['2027-01-01T07:30:00.000Z', { 'promo:promo-1': [1, 7] }]], [['2027-01-01T07:30:00.000Z', { 'promo:promo-1': [2, 14] }]]]);
  });

  it('keeps playing, and keeps its counts, while the heartbeat fails', async () => {
    await open();
    answer = async () => {
      throw new TypeError('Failed to fetch');
    };
    await playPromo();
    await nextBeat();
    answer = async () => new Response('<html>Bad gateway</html>', { status: 502 });
    await nextBeat();
    expect(isPlaying()).toBe(true);
    expect(beats.at(-1)?.counts).toHaveLength(1);
    expect(localStorage).toHaveLength(1);
  });

  it('keeps playing when this browser can’t store or count anything', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    vi.stubGlobal('crypto', undefined);
    await open();
    await playPromo();
    await nextBeat();
    expect(isPlaying()).toBe(true);
    expect(beats).toHaveLength(2);
  });

  it('forgets its counts when its screen was removed', async () => {
    await open();
    await playPromo();
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(localStorage).toHaveLength(1);
    answer = async () => new Response(null, { status: 404, headers: { [TV_ANSWER]: 'removed' } });
    await nextBeat();
    expect(localStorage).toHaveLength(0);
    expect(document.body.textContent).toContain('This screen link no longer works.');
  });
});
