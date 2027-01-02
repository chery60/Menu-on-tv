// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashSecret } from '@/features/screens/tokens';
import { fakeLocks, keepSnapshot, newTab, order, payment, secret } from './fixtures';
import { forgetSnapshot, SNAPSHOT_KEY } from './forget';
import { forgetSent, markSent, REF_KEY, SALE_PREFIX, saveSale, readSales, cancelSale, markTold, seenUntold, sortOutSale, trySaleAgain, changeSale, type KeptSale, type SaleDraft } from './sales';

beforeEach(() => {
  localStorage.clear();
  fakeLocks();
  keepSnapshot();
  // The server says whoever is signed in may sort a sale out.
  vi.stubGlobal('fetch', async () => Response.json({ success: true, data: null }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const keep = async (sale: SaleDraft, options?: { tried: boolean }): Promise<KeptSale> => {
  const saved = await saveSale(sale, options);
  if (!saved.ok) throw new Error(saved.message);
  return saved.sale;
};
const look = (id: string) => changeSale(id, (kept) => ({ ...kept, state: { kind: 'look', message: 'No.', refusal: null } }));

describe('keeping a sale', () => {
  it('keeps every sale of two tabs saving at once, each with its own reference', async () => {
    const [one, two] = [await newTab(), await newTab()];
    const letters = 'abcdefghijklmnopqrst'.split('');
    const saved = await Promise.all(letters.map((letter, index) => (index % 2 ? one : two).saveSale(order(letter))));
    const refs = saved.map((entry) => (entry.ok ? entry.sale.sale.ref : ''));
    expect(readSales().waiting).toHaveLength(20);
    expect(new Set(refs).size).toBe(20);
    expect(new Set(refs.map((ref) => ref.slice(0, 3))).size).toBe(1);
    expect(refs.join('')).toMatch(/^([A-HJ-NP-Z]{3}-\d+)+$/);
  });

  it('never starts its numbers again, and takes new letters when the last one is lost', async () => {
    const first = (await keep(order('a'))).sale.ref;
    localStorage.removeItem(SALE_PREFIX + secret('a'));
    const second = (await keep(order('b'))).sale.ref;
    expect([first.slice(4), second.slice(4)]).toEqual(['1', '2']);
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((values) => Object.assign(values as Uint32Array, [23, 23, 23]) as never);
    localStorage.setItem(REF_KEY, 'gone');
    expect((await keep(order('c'))).sale.ref).toBe('ZZZ-1');
  });

  it('says it isn’t saved when the storage is full, and leaves nothing half kept', async () => {
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key.startsWith(SALE_PREFIX)) throw new DOMException('full', 'QuotaExceededError');
      set.call(this, key, value);
    });
    expect(await saveSale(order('a'))).toEqual({ ok: false, message: expect.stringContaining('This order isn’t saved. ') });
    expect(readSales().all).toEqual([]);
  });

  it('says it isn’t saved when the browser drops it without an error', async () => {
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (!key.startsWith(SALE_PREFIX)) set.call(this, key, value);
    });
    expect((await saveSale(payment('k', [{ orderId: 'o1' }]))).ok).toBe(false);
  });

  it('keeps the same sale once, and refuses another one in its place', async () => {
    const first = await keep(order('a'));
    expect(await keep(order('a', { at: '2026-12-30T06:31:00.000Z' }), { tried: true })).toEqual({ ...first, tried: true });
    const other = await saveSale(order('a', { pickupName: 'Ravi' }));
    expect(other.ok).toBe(false);
    expect(readSales().all).toEqual([{ ...first, tried: true }]);
  });

  it('notes the hash of an order’s secret as we have it, and it stays through every change', async () => {
    const { id, secretHash } = await keep(order('a'));
    expect(secretHash).toBe(hashSecret(secret('a')));
    await markTold(id);
    expect(readSales().all[0].secretHash).toBe(secretHash);
    expect((await keep(payment('k', [{ orderId: 'o1' }]))).secretHash).toBeUndefined();
  });

  it('keeps an order also when its hash can’t be made', async () => {
    vi.spyOn(crypto.subtle, 'digest').mockRejectedValue(new Error('no'));
    expect((await keep(order('a'))).state).toEqual({ kind: 'waiting' });
  });

  it('never takes a cancelled order for the same one saved again', async () => {
    const { id } = await keep(order('a'));
    await cancelSale(id);
    expect((await saveSale(order('a'))).ok).toBe(false);
  });

  it('keeps nothing that doesn’t add up, and nothing on a device without the menu', async () => {
    expect((await saveSale(order('a', { totalPaise: 1 }))).ok).toBe(false);
    localStorage.removeItem(SNAPSHOT_KEY);
    expect((await saveSale(order('a'))).ok).toBe(false);
    expect(readSales().all).toEqual([]);
  });
});

describe('what is kept', () => {
  it('keeps and reports what it can’t read, and only an owner can put it away', async () => {
    for (const [id, text] of [['x', '{"half'], ['y', '{"restaurantId":"r1","sale":{"kind":"tip"}}'], ['z', '{"restaurantId":"r2","sale":{}}']]) localStorage.setItem(SALE_PREFIX + id, text);
    expect(readSales()).toMatchObject({ all: [], unreadable: [{ id: 'x', text: '{"half' }, { id: 'y' }], elsewhere: 1 });
    keepSnapshot({ isOwner: false });
    expect(await sortOutSale('x')).toBe(false);
    keepSnapshot();
    expect(await sortOutSale('x')).toBe(true);
    expect(readSales().unreadable.map(({ id }) => id)).toEqual(['y']);
  });

  it('only counts another restaurant’s sales, and signing out leaves them all', async () => {
    await keep(order('a'));
    keepSnapshot({ restaurantId: 'r2' });
    await keep(order('b'));
    expect(readSales()).toMatchObject({ waiting: [{ id: secret('b') }], elsewhere: 1 });
    forgetSnapshot();
    expect(readSales()).toMatchObject({ waiting: [], elsewhere: 2 });
    keepSnapshot();
    expect(readSales()).toMatchObject({ waiting: [{ id: secret('a') }], elsewhere: 1 });
  });

  it('cancels only an unpaid order we never tried to send', async () => {
    const { id } = await keep(order('a'));
    expect(await cancelSale(id)).toBe(true);
    expect(readSales().waiting[0].sale).toMatchObject({ cancelled: true });
    const tried = await keep(order('b'), { tried: true });
    const paid = await keep(order('c'));
    await keep(payment('k', [{ secret: paid.id }]));
    expect([await cancelSale(tried.id), await cancelSale(paid.id), await cancelSale('k'), await cancelSale('none')]).toEqual([false, false, false, false]);
  });

  it('is sorted out only by an owner or a manager, and only when it needs a look', async () => {
    const { id } = await keep(order('a'));
    expect(await sortOutSale(id)).toBe(false);
    await look(id);
    for (const snapshot of [{ isOwner: false }, { isOwner: false, canSortOut: false }, { isOwner: true, canSortOut: false }]) {
      keepSnapshot(snapshot);
      expect(await sortOutSale(id)).toBe(false);
    }
    keepSnapshot();
    await trySaleAgain(id);
    expect(readSales().waiting).toHaveLength(1);
    await look(id);
    keepSnapshot({ isOwner: false, canSortOut: true });
    expect(await sortOutSale(id)).toBe(true);
    expect(readSales().all).toEqual([]);
  });

  it('sends an order again when the kitchen was told after it went, but not a payment', async () => {
    const sale = await keep(order('a'));
    const paid = await keep(payment('k', [{ orderId: 'o1' }], { told: false }));
    await markSent(sale, 'o47', 47, []);
    await markSent(paid, 'b1', 1, []);
    expect(readSales().all.map(({ sale: kept }) => kept.kind === 'order' && [kept.pickupName, kept.lines[0].note])).toContainEqual(['', '']);
    expect([await markTold(sale.id), await markTold(paid.id), await markTold('gone')]).toEqual([true, false, false]);
    expect(readSales().waiting).toMatchObject([{ id: sale.id, sale: { told: true }, serverId: 'o47' }]);
  });

  it('forgets a sent order only once the snapshot is newer, staff have seen it, and no payment here names it', async () => {
    const sale = await keep(order('a'));
    await keep(payment('k', [{ secret: sale.id }]));
    await markSent(sale, 'o47', 47, [47]);
    await forgetSent();
    expect(readSales().all).toHaveLength(2);
    keepSnapshot({ savedAt: '2099-01-01T00:00:00.000Z' });
    await forgetSent();
    await seenUntold(sale.id);
    await forgetSent();
    expect(readSales().all).toHaveLength(2);
    await markSent(readSales().waiting[0], 'b1', 1, []);
    await forgetSent();
    expect(readSales().all).toEqual([]);
  });
});
