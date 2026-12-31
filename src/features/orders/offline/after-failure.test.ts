// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterFailure } from './after-failure';

let isUp: boolean;
let hasPage: boolean;
const at = (path: string): void => window.history.replaceState(null, '', path);

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-31T13:05:00+05:30') });
  isUp = true;
  hasPage = true;
  sessionStorage.clear();
  at('/studio/orders');
  vi.stubGlobal('fetch', async () => {
    if (!isUp) throw new TypeError('Failed to fetch');
    return new Response();
  });
  vi.stubGlobal('caches', { match: async () => (hasPage ? new Response('the page') : undefined) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Lets the second look at the line happen. */
async function next(): ReturnType<typeof afterFailure> {
  const outcome = afterFailure();
  await vi.advanceTimersByTimeAsync(10_000);
  return outcome;
}

describe('what a page that broke does by itself', () => {
  it('goes to the page for a cut when the line is down', async () => {
    isUp = false;
    expect(await next()).toBe('offline');
  });

  it('goes there each time, also just after it loaded again', async () => {
    expect(await next()).toBe('again');
    isUp = false;
    expect([await next(), await next()]).toEqual(['offline', 'offline']);
  });

  it('loads again when the line is back', async () => {
    expect(await next()).toBe('again');
  });

  it('stops at its message when it breaks again', async () => {
    await next();
    expect([await next(), await next()]).toEqual(['stay', 'stay']);
  });

  it('may load again by itself for another failure much later', async () => {
    await next();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(await next()).toBe('again');
  });

  it('stops when the browser keeps nothing, as it could not count', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    expect(await next()).toBe('stay');
  });

  it('stays without internet when this device has no page for a cut', async () => {
    isUp = false;
    hasPage = false;
    expect(await next()).toBe('stay');
  });

  it('stays when the page for a cut is the one that broke', async () => {
    isUp = false;
    at('/studio/offline');
    expect(await next()).toBe('stay');
  });

  it.each(['/o/secret', '/kiosk/token', '/', '/studios'])('never sends %s to the counter', async (path) => {
    isUp = false;
    at(path);
    expect(await next()).toBe('stay');
  });
});
