import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LOCK_AFTER_MS } from './contract';

/** Taps on their way to the server (MT-118, check 6). */

const sent: number[] = [];
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  sent.length = 0;
  vi.stubGlobal('fetch', async () => {
    sent.push(Date.now());
    return Response.json({ success: true, data: null });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('sends the first tap at once, and the last of many within a minute', async () => {
  const { noteTap } = await import('./client');
  const start = Date.now();
  // Someone who read for a long time taps just before they would be out.
  vi.advanceTimersByTime(LOCK_AFTER_MS - 10_000);
  noteTap();
  expect(sent).toEqual([start + LOCK_AFTER_MS - 10_000]);
  for (let second = 0; second < 30; second += 1) {
    vi.advanceTimersByTime(1_000);
    noteTap();
  }
  expect(sent).toHaveLength(1);
  vi.advanceTimersByTime(10 * 60_000);
  expect(sent).toEqual([sent[0], sent[0] + 60_000]);
  noteTap();
  expect(sent).toHaveLength(3);
});
