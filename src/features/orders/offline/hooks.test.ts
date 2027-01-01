// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeLocks, keepSnapshot, newTab, order, payment, secret } from './fixtures';
import { readDraft, saveDraft, sendDraft } from './draft';
import { clearDraft } from './forget';
import { useCounterMenu, useInternet, useSales, useSnapshot } from './hooks';
import { checkInternet } from './internet';
import { orderSale } from './selling';
import { saveSale } from './sales';
import { counterNow } from './snapshot';

const HOUR = 60 * 60_000;
const calls: string[] = [];
let hasLine: boolean;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
  fakeLocks();
  keepSnapshot();
  calls.length = 0;
  hasLine = true;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? 'GET'} ${url}`);
    if (!hasLine) throw new TypeError('Failed to fetch');
    if (url === '/order-sw.js') return new Response('');
    if (init.method === 'POST') return Response.json({ success: true, data: { orderId: 'o47', number: 47, servedUntold: false } });
    return new Response(null, { status: 304, headers: { 'x-server-time': new Date().toISOString() } });
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const pass = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const hide = (hidden: boolean): void => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  document.dispatchEvent(new Event('visibilitychange'));
};

it('starts a happy hour during the cut by our clock, with this device’s 3 hours wrong', async () => {
  // 3:58 pm in India; this device thinks it is 6:58 pm, when happy hour is over.
  vi.setSystemTime(new Date('2026-12-30T10:28:00.000Z').getTime() + 3 * HOUR);
  keepSnapshot({}, -3 * HOUR);
  const { result } = renderHook(useCounterMenu);
  const coffee = () => result.current && orderSale([{ itemId: 'coffee', name: '', size: '', quantity: 1, note: '' }], result.current, { secret: secret('a'), service: 'takeaway', tableId: null, pickupName: '', now: counterNow() });
  expect(coffee()).toMatchObject({ totalPaise: 12_000 });
  await pass(3 * 60_000);
  expect(coffee()).toMatchObject({ totalPaise: 9000, at: expect.stringMatching(/^2026-12-30T10:31/) });
});

it('shows a sale at once, one from another tab too, and nothing without a snapshot', async () => {
  const { result } = renderHook(() => ({ sales: useSales(), snapshot: useSnapshot() }));
  expect(result.current.snapshot?.savedAt).toBe('2026-12-30T06:30:00.000Z');
  await act(() => saveSale(order('a')));
  expect(result.current.sales.waiting).toHaveLength(1);
  const other = await newTab();
  await act(() => other.saveSale(order('b')));
  act(() => void window.dispatchEvent(new Event('storage')));
  expect(result.current.sales.waiting).toHaveLength(2);
  localStorage.setItem('menuontv.counter.snapshot', '{}');
  act(() => void window.dispatchEvent(new Event('storage')));
  expect(result.current).toMatchObject({ snapshot: null, sales: { waiting: [], elsewhere: 2 } });
});

describe('whether there is internet', () => {
  it('takes two misses to say no, and one answer to say it is back', async () => {
    const { result } = renderHook(useInternet);
    expect(result.current).toBeNull();
    await act(() => checkInternet());
    expect(result.current).toBe(true);
    hasLine = false;
    calls.length = 0;
    const looking = checkInternet();
    await pass(10);
    expect(result.current).toBe(true);
    await pass(2_000);
    await looking;
    expect(result.current).toBe(false);
    expect(calls).toHaveLength(2);
    hasLine = true;
    calls.length = 0;
    await act(() => checkInternet());
    expect(result.current).toBe(true);
    expect(calls).toEqual(['HEAD /order-sw.js', 'HEAD /api/studio/offline']);
  });
});

describe('the keeper', () => {
  it('refreshes every 20 seconds, sends a sale at once, and does nothing while the page is hidden', async () => {
    const { CounterKeeper, saveSale: save, readSales } = await newTab();
    render(createElement(CounterKeeper));
    await pass(100);
    expect(calls).toEqual(['GET /api/studio/offline']);
    await act(() => save(order('a')));
    await pass(1_500);
    expect(calls).toContain('POST /api/studio/offline');
    expect(readSales().all).toEqual([]);
    calls.length = 0;
    await pass(60_000);
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(calls.length).toBeLessThanOrEqual(4);
    hide(true);
    calls.length = 0;
    await pass(10 * 60_000);
    expect(calls).toEqual([]);
    hide(false);
    await pass(100);
    expect(calls).toEqual(['GET /api/studio/offline']);
  });

  it('sends while the browser never finishes with the worker or the cached page', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: navigator.locks, serviceWorker: { register: () => new Promise(() => undefined) } }));
    const { CounterKeeper, saveSale: save, readSales } = await newTab();
    await save(order('a'));
    // The page opens on a dead line that is back a moment later.
    hasLine = false;
    setTimeout(() => (hasLine = true), 500);
    render(createElement(CounterKeeper));
    await pass(30_000);
    expect(readSales().all).toEqual([]);
  });

  it('says there is no internet within 15 seconds on a line that hangs', async () => {
    vi.stubGlobal('AbortSignal', {
      timeout: (ms: number) => {
        const controller = new AbortController();
        setTimeout(() => controller.abort(), ms);
        return controller.signal;
      },
    });
    vi.stubGlobal('fetch', (_: string, { signal }: RequestInit) => new Promise((__, reject) => signal?.addEventListener('abort', () => reject(new Error('timeout')))));
    const { CounterKeeper, hasInternet } = await newTab();
    render(createElement(CounterKeeper));
    await pass(15_000);
    expect(hasInternet()).toBe(false);
  });

  it('sends by itself when the line is back, and stops when the page is left', async () => {
    hasLine = false;
    const { CounterKeeper, saveSale: save, readSales } = await newTab();
    const { unmount } = render(createElement(CounterKeeper));
    await act(() => save(order('a')));
    await pass(30_000);
    expect(readSales().waiting).toHaveLength(1);
    hasLine = true;
    await pass(12_000);
    expect(readSales().all).toEqual([]);
    unmount();
    calls.length = 0;
    await pass(60_000);
    expect(calls).toEqual([]);
  });
});

it('reads the menu and the sales once for all the cards on a page, and for what goes next', async () => {
  const tab = await newTab();
  const payments = ['k', 'l', 'm'];
  for (const letter of ['a', 'b', 'c']) await tab.saveSale(order(letter));
  for (const [index, key] of payments.entries()) await tab.saveSale(payment(key, [{ secret: secret('abc'[index]) }]));
  const parse = vi.spyOn(JSON, 'parse');
  const reads = (part: string): number => parse.mock.calls.filter(([text]) => text.startsWith('{') && text.includes(part)).length;
  const { useSales: sales, useSnapshot: menu } = await import('./hooks');
  const Card = (): null => {
    sales();
    menu();
    return null;
  };
  render(createElement('div', null, Array.from({ length: 20 }, (_, key) => createElement(Card, { key }))));
  expect(reads('"menu"')).toBeLessThanOrEqual(1);
  expect(reads('"kind":"payment","key":"k"')).toBeLessThanOrEqual(1);
  parse.mockClear();
  tab.nextIn(20_000);
  expect(reads('"menu"') + reads('"kind":"payment"')).toBe(0);
});

describe('the order being taken', () => {
  const draft = { cart: [{ itemId: 'chai', name: 'Masala chai', size: '', quantity: 2, note: 'Less sugar' }], service: 'dine-in' as const, tableId: 't1', pickupName: '', secret: secret('a') };

  it('comes back after a reload, for 30 minutes from the last touch', async () => {
    saveDraft(draft);
    expect((await newTab()).readDraft()).toEqual({ ...draft, maybeSent: false });
    vi.advanceTimersByTime(29 * 60_000);
    saveDraft(draft);
    vi.advanceTimersByTime(29 * 60_000);
    expect(readDraft()).toEqual({ ...draft, maybeSent: false });
    vi.advanceTimersByTime(60_000);
    expect(readDraft()).toBeNull();
    expect(sessionStorage).toHaveLength(0);
  });

  it('is still there when the menu came, or went, in between', () => {
    localStorage.clear();
    saveDraft(draft);
    keepSnapshot();
    expect(readDraft()).toEqual({ ...draft, maybeSent: false });
    saveDraft(draft);
    localStorage.clear();
    expect(readDraft()).toEqual({ ...draft, maybeSent: false });
  });

  it('is gone once cleared, and never shows at another restaurant', () => {
    saveDraft(draft);
    clearDraft();
    expect(readDraft()).toBeNull();
    saveDraft(draft);
    keepSnapshot({ restaurantId: 'r2' });
    expect(readDraft()).toBeNull();
  });

  describe('once it goes out', () => {
    const lost = () => sendDraft(draft, () => Promise.reject(new TypeError('Failed to fetch')));

    it('may have been sent from before the action starts, also after an edit and a reload, until another order is taken', async () => {
      let during: boolean | undefined;
      const answer = await sendDraft(draft, async () => {
        during = readDraft()?.maybeSent;
        return { status: 'error', message: 'Something went wrong. Try again.' };
      });
      expect([during, answer.status]).toEqual([true, 'error']);
      saveDraft({ ...draft, pickupName: 'Asha' });
      expect((await newTab()).readDraft()).toEqual({ ...draft, pickupName: 'Asha', maybeSent: true });
      saveDraft({ ...draft, secret: secret('b') });
      expect(readDraft()?.maybeSent).toBe(false);
    });

    it('stays so without an answer, and can be changed once we say we don’t have it', async () => {
      await expect(lost()).rejects.toThrow('Failed to fetch');
      expect(readDraft()?.maybeSent).toBe(true);
      await sendDraft(draft, async () => ({ status: 'error', notPlaced: true }));
      expect(readDraft()).toEqual({ ...draft, maybeSent: false });
    });

    it('has no time limit until we say we don’t have it', async () => {
      await expect(lost()).rejects.toThrow('Failed to fetch');
      vi.advanceTimersByTime(3 * HOUR);
      expect(readDraft()).toEqual({ ...draft, maybeSent: true });
      await sendDraft(draft, async () => ({ status: 'error', notPlaced: true }));
      vi.advanceTimersByTime(30 * 60_000);
      expect(readDraft()).toBeNull();
    });

    it('keeps what was typed while it waited for the answer', async () => {
      await sendDraft(draft, async () => {
        saveDraft({ ...draft, pickupName: 'Asha' });
        return { status: 'error', notPlaced: true };
      });
      expect(readDraft()).toEqual({ ...draft, pickupName: 'Asha', maybeSent: false });
    });

    it('doesn’t come back when the answer comes after it was cleared', async () => {
      await sendDraft(draft, async () => {
        clearDraft();
        return { status: 'error', notPlaced: true };
      });
      expect(readDraft()).toBeNull();
    });
  });
});
