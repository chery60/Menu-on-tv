// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { waitForLink } from './unknown-link';

/** The card on a TV whose link our server doesn't know: it goes on asking, and never leaves a browser error on the TV. */
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('opens the page again once it has a screen in it, and through nothing else', async () => {
  const reload = vi.fn();
  let answer: () => Promise<Response> = async () => new Response('card', { status: 404 });
  const asked = vi.fn(() => answer());
  vi.stubGlobal('fetch', asked);
  waitForLink(reload);
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  for (const wrong of [async () => new Response('<h1>Sign in to the Wi-Fi</h1>'), async () => Promise.reject(new TypeError('Failed to fetch')), () => new Promise<Response>(() => undefined)]) {
    answer = wrong;
    await vi.advanceTimersByTimeAsync(2 * 60_000);
  }
  expect(reload).not.toHaveBeenCalled();
  expect(asked.mock.calls.length).toBeGreaterThan(10);
  answer = async () => new Response('<script id="screen-data">{}</script>');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(reload).toHaveBeenCalledOnce();
});
