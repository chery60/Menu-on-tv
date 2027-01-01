// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeLocks, keepSnapshot, newTab, order, payment, secret } from './fixtures';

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
  sessionStorage.clear();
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
  line = 'up';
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

describe('a payment on its way', () => {
  const sale = payment('k', [{ orderId: 'o12' }], { discount: { kind: 'percent', value: 10, reason: 'Regular' }, payments: [{ method: 'cash', paise: 10_800 }] });
  const notes = (): readonly string[] => Object.keys(localStorage).filter((key) => key.startsWith('menuontv.paying.'));
  /** The browser lets go of a page's locks when it is closed or reloaded. */
  const close = (): void => fakeLocks();
  const settled = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

  it('is noted before it goes, without a reference, and the note goes when it is refused', async () => {
    for (const answer of [{ status: 'error', message: 'Order 12 is already paid.' }, 'something else']) {
      let before: readonly string[] = [];
      expect(await outcome(tab.orKeep(async () => {
        before = notes();
        return answer;
      }, sale))).toEqual({ kept: false, result: answer });
      expect([before, notes()]).toEqual([['menuontv.paying.k'], []]);
    }
    expect(await outcome(tab.orKeep(() => Promise.reject(Object.assign(new Error('Broke'), { digest: '1' })), sale))).toBe('threw Broke');
    expect([notes(), kept(), localStorage.getItem('menuontv.counter.ref')]).toEqual([[], 0, null]);
  });

  it('counts as recorded once we said so, until this device has newer orders, and is never sent again', async () => {
    let paying: readonly unknown[] = [];
    await outcome(tab.orKeep(async () => {
      paying = tab.readSales().paying;
      return { status: 'ok' };
    }, sale));
    expect(paying).toMatchObject([{ id: 'k', restaurantId: 'r1', sale }]);
    const recorded = tab.readSales().recorded;
    expect([tab.readSales().paying, recorded]).toMatchObject([[], [{ id: 'k', recordedAt: expect.any(String) }]]);
    await tab.keepLostPayments();
    expect([kept(), tab.readSales().recorded]).toEqual([0, recorded]);
    keepSnapshot({ savedAt: new Date(Date.parse(recorded[0].recordedAt ?? '') - 1).toISOString() });
    await tab.forgetSent();
    expect(notes()).toHaveLength(1);
    keepSnapshot({ savedAt: recorded[0].recordedAt });
    await tab.forgetSent();
    expect(notes()).toEqual([]);
  });

  it('is gone all the same when there is no room to say it is recorded', async () => {
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (value.includes('recordedAt')) throw new DOMException('full', 'QuotaExceededError');
      set.call(this, key, value);
    });
    expect(await outcome(tab.orKeep(async () => ({ status: 'ok' }), sale))).toEqual({ kept: false, result: { status: 'ok' } });
    expect(notes()).toEqual([]);
  });

  it('is kept as tried, by whoever took it, when the page goes before an answer', async () => {
    keepSnapshot({ isOwner: false });
    void tab.orKeep(() => never, sale);
    await settled();
    close();
    keepSnapshot({ isOwner: true });
    const after = await newTab();
    line = 'cut';
    await outcome(after.catchUp());
    expect(after.readSales().all).toEqual([{ id: 'k', restaurantId: 'r1', tried: true, takenBy: 'staff', state: { kind: 'waiting' }, sale: { ...sale, ref: expect.stringMatching(/^[A-Z]{3}-1$/) } }]);
    expect(notes()).toEqual([]);
  });

  it('is left alone by other tabs, and by its own, for as long as its page waits', async () => {
    const paying = tab.orKeep(() => new Promise((resolve) => setTimeout(resolve, 30_000, 'paid')), sale);
    await settled();
    const other = await newTab();
    await Promise.all([other.catchUp(), tab.catchUp()]);
    expect([notes().length, kept()]).toEqual([1, 0]);
    expect(await outcome(paying)).toEqual({ kept: false, result: 'paid' });
    expect([notes().length, kept()]).toEqual([0, 0]);
  });

  it('is picked up at once when its reply is lost and nobody waits any more, and once only after a retry', async () => {
    expect(await outcome(tab.orKeep(() => Promise.reject(cut), sale))).toBe('threw Failed to fetch');
    expect(notes()).toHaveLength(1);
    await tab.catchUp();
    expect([notes().length, tab.readSales().all.map(({ id }) => id)]).toEqual([0, ['k']]);
    line = 'cut';
    expect(await outcome(tab.orKeep(() => Promise.reject(cut), { ...sale, at: '2026-12-30T06:31:00.000Z' }))).toMatchObject({ kept: true, sale: { id: 'k' } });
    expect([notes().length, kept()]).toEqual([0, 1]);
  });

  it('goes ahead when the note can’t be written, or the browser has no locks', async () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(await outcome(tab.orKeep(async () => 'paid', sale))).toEqual({ kept: false, result: 'paid' });
    full.mockRestore();
    Object.assign(navigator, { locks: undefined });
    expect(await outcome(tab.orKeep(async () => 'paid', sale))).toEqual({ kept: false, result: 'paid' });
  });

  it('keeps its note while there is no room for the sale, and one this version can’t read shows to an owner', async () => {
    void tab.orKeep(() => never, sale);
    await settled();
    close();
    localStorage.setItem('menuontv.paying.old', '{"restaurantId":"r1"}');
    const set = Storage.prototype.setItem;
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === 'menuontv.sale.k') throw new DOMException('full', 'QuotaExceededError');
      set.call(this, key, value);
    });
    await tab.catchUp();
    expect([notes(), tab.readSales().unreadable]).toEqual([['menuontv.paying.k'], [{ id: 'old', text: '{"restaurantId":"r1"}' }]]);
    expect(tab.readSending().unkept).toEqual(['k']);
    full.mockRestore();
    await tab.catchUp();
    expect(tab.readSending().unkept).toEqual([]);
    expect([notes().length, kept()]).toEqual([0, 1]);
  });
});

it('an order whose page goes before an answer is still there after a reload, as one that may have been sent', async () => {
  const draft = { cart: [{ itemId: 'coffee', name: 'Cold coffee', size: '', quantity: 1, note: '' }], service: 'takeaway' as const, tableId: '', pickupName: 'Asha', secret: secret('a') };
  void tab.orKeep(() => tab.sendDraft(draft, () => never), order('a'));
  await vi.advanceTimersByTimeAsync(0);
  fakeLocks();
  expect((await newTab()).readDraft()).toEqual({ ...draft, maybeSent: true });
});
