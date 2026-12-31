// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeLocks, keepSnapshot, newTab, order, payment } from './fixtures';

type Tab = Awaited<ReturnType<typeof newTab>>;
type Line = 'up' | 'cut' | 'hangs';

let tab: Tab;
let line: Line;
let hasPage: boolean;
const cut = new TypeError('Failed to fetch');
const never = new Promise<never>(() => undefined);

beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  fakeLocks();
  keepSnapshot();
  line = 'up';
  hasPage = true;
  vi.stubGlobal('caches', { match: async () => (hasPage ? new Response('') : undefined) });
  vi.stubGlobal('fetch', (_: string, { signal }: RequestInit) => {
    if (line === 'up') return Promise.resolve(new Response(''));
    if (line === 'cut') return Promise.reject(cut);
    return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new Error('timeout'))));
  });
  vi.stubGlobal('AbortSignal', { timeout: (ms: number) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  } });
  // The real one works outside the test's clock, so an order would be kept a moment after `outcome` has looked.
  vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(new ArrayBuffer(32));
  tab = await newTab();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What it came to within a minute, or "still waiting". */
async function outcome<T>(run: Promise<T>): Promise<T | string> {
  let ended: T | string = 'still waiting';
  run.then(
    (value) => (ended = value),
    (error: Error) => (ended = `threw ${error.message}`),
  );
  await vi.advanceTimersByTimeAsync(60_000);
  return ended;
}
const kept = (): number => tab.readSales().all.length;

it('gives back an answer, a refusal too, and keeps nothing', async () => {
  line = 'cut';
  const refusal = { status: 'error', message: 'Samosa just sold out.' };
  expect(await outcome(tab.orKeep(async () => refusal, order('a')))).toEqual({ kept: false, result: refusal });
  const answered = Object.assign(new Error('Something broke on our side'), { digest: '123' });
  expect(await outcome(tab.orKeep(() => Promise.reject(answered), order('a')))).toBe('threw Something broke on our side');
  expect(kept()).toBe(0);
});

it('throws as the action does while there is internet', async () => {
  expect(await outcome(tab.orKeep(() => Promise.reject(cut), order('a')))).toBe('threw Failed to fetch');
  expect(kept()).toBe(0);
});

it.each(['cut', 'hangs'] as const)('keeps exactly what was sent, as tried, when it fails and the line %s', async (now) => {
  line = now;
  const sale = payment('k', [{ orderId: 'o12' }]);
  expect(await outcome(tab.orKeep(() => Promise.reject(cut), sale))).toMatchObject({ kept: true, sale: { id: 'k', tried: true, state: { kind: 'waiting' } } });
  expect(tab.readSales().waiting[0].sale).toEqual({ ...sale, ref: expect.any(String) });
});

it('keeps it when the action hangs and there is no internet', async () => {
  line = 'hangs';
  expect(await outcome(tab.orKeep(() => never, order('a')))).toMatchObject({ kept: true });
  expect(kept()).toBe(1);
});

it('waits for a slow answer while there is internet', async () => {
  const slow = tab.orKeep(() => new Promise((resolve) => setTimeout(resolve, 30_000, 'here')), order('a'));
  expect(await outcome(slow)).toEqual({ kept: false, result: 'here' });
  expect(await outcome(tab.orKeep(() => never, order('b')))).toBe('still waiting');
  expect(kept()).toBe(0);
});

it('takes the answer when it comes while we look for internet', async () => {
  line = 'hangs';
  expect(await outcome(tab.orKeep(() => new Promise((resolve) => setTimeout(resolve, 10_000, 'here')), order('a')))).toEqual({ kept: false, result: 'here' });
  expect(kept()).toBe(0);
});

it('behaves as before without the menu, without the page, or when the storage is full', async () => {
  line = 'cut';
  hasPage = false;
  expect(await outcome(tab.orKeep(() => Promise.reject(cut), order('a')))).toBe('threw Failed to fetch');
  hasPage = true;
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  expect(await outcome(tab.orKeep(() => Promise.reject(cut), order('a')))).toBe('threw Failed to fetch');
  full.mockRestore();
  localStorage.clear();
  expect(await outcome(tab.orKeep(() => Promise.reject(cut), order('a')))).toBe('threw Failed to fetch');
  expect(kept()).toBe(0);
});
