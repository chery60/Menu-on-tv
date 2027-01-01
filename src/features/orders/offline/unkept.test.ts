// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashSecret } from '@/features/screens/tokens';
import { newOrderSecret } from '../components/guest/order-api';
import { paidHere } from '../components/offline/words';
import type { OfflineSend } from '../offline-contract';
import { fakeLocks, keepSnapshot, newTab, order, payment, secret, snapshot } from './fixtures';

/** A payment whose page has gone before an answer, on a device without room to keep it: it goes from its note (MT-115). */

type Tab = Awaited<ReturnType<typeof newTab>>;
type Reply = { readonly status: number; readonly body?: unknown; readonly headers?: Record<string, string> } | 'lost';

const NOW = '2026-12-30T06:40:00.000Z';
const NOTE = 'menuontv.paying.k';
const recorded: Reply = { status: 200, body: { success: true, data: { billId: 'b1', number: 31, servedUntold: [] } }, headers: { 'x-server-time': NOW } };
const refused = (error: string, refusal: object): Reply => ({ status: 409, body: { success: false, error, refusal } });
const alreadyPaid = refused('Order 12 is already paid, bill 30.', { kind: 'paid', orderNumber: 12, billId: 'b30', billNumber: 30 });
const sale = payment('k', [{ orderId: 'o12' }]);
const listed = { orderId: 'o12', secretHash: hashSecret(secret('z')), number: 12, service: 'takeaway' as const, table: null, placedAt: NOW, totalPaise: 12_000, awaitingPayment: false, lines: [] };

let tab: Tab;
let posts: OfflineSend[];
let reply: (send: OfflineSend) => Reply | Promise<Reply>;
let hasLine: boolean;
let menu: Reply | null;
/** As a browser has it: whatever makes the whole longer than this doesn't go in. */
let limit: number;

const used = (): number => Object.keys(localStorage).reduce((sum, key) => sum + key.length + (localStorage.getItem(key)?.length ?? 0), 0);
const fill = (): void => void (limit = used());
const later = (ms: number): void => void vi.advanceTimersByTime(ms);
const respond = (answer: Reply): Response => {
  if (answer === 'lost') throw new TypeError('Failed to fetch');
  return new Response(answer.status === 304 ? null : JSON.stringify(answer.body ?? null), { status: answer.status, headers: answer.headers });
};
/** The page takes the payment, the device fills up, and the page is closed. */
async function leave(draft = sale): Promise<void> {
  void tab.whileNoted(draft, () => new Promise<never>(() => undefined), () => false);
  await Promise.resolve();
  await Promise.resolve();
  expect(localStorage.getItem(`menuontv.paying.${draft.key}`)).not.toBeNull();
  fill();
  fakeLocks();
  tab = await newTab();
}
const offered = (from: Tab, readAt = 0, before = paidHere(from.readSales(), 0)): boolean => !paidHere(from.readSales(), readAt, before).has('o12');

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'], now: new Date(NOW) });
  localStorage.clear();
  sessionStorage.clear();
  fakeLocks();
  keepSnapshot({ unpaid: [listed] });
  posts = [];
  hasLine = true;
  menu = null;
  limit = Infinity;
  reply = () => recorded;
  const set = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    const before = this.getItem(key);
    const grows = key.length + value.length - (before === null ? 0 : key.length + before.length);
    if (this === localStorage && grows > 0 && used() + grows > limit) throw new DOMException('full', 'QuotaExceededError');
    set.call(this, key, value);
  });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (!hasLine) throw new TypeError('Failed to fetch');
    if (url === '/order-sw.js') return new Response('');
    if (init.method === 'DELETE') return respond({ status: 200, body: { success: true, data: null } });
    if (init.method !== 'POST') return respond(menu ?? { status: 304, headers: { 'x-server-time': new Date().toISOString() } });
    const send = JSON.parse(String(init.body)) as OfflineSend;
    posts.push(send);
    return respond(await reply(send));
  });
  tab = await newTab();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a payment without room to keep it', () => {
  it('is sent from its note with its own key, and settled by the server’s clock', async () => {
    await leave();
    await tab.catchUp();
    expect(posts).toMatchObject([{ restaurantId: 'r1', sentAt: NOW, discountByStaff: false, sale: { ...sale, ref: expect.stringMatching(/^[A-Z]{3}-\d{7}$/) } }]);
    expect(tab.readSending()).toMatchObject({ isSending: false, arrived: [{ id: 'k', kind: 'payment', number: 31 }] });
    expect(tab.readSales()).toMatchObject({ all: [], paying: [] });
    later(60_000);
    await tab.catchUp();
    expect(posts).toHaveLength(1);
  });

  it('isn’t offered again by a page from before, though the device has no byte to spare', async () => {
    const key = newOrderSecret();
    await leave({ ...sale, key, payments: [{ method: 'upi', paise: 1 }] });
    // The menu has changed and there is no room for it, so the unpaid orders here stay the old ones.
    menu = { status: 200, body: { success: true, data: snapshot({ version: 'v2', savedAt: NOW, tables: [...snapshot().tables, { id: 't3', name: 'Table 3' }, { id: 't4', name: 'Table 4' }], unpaid: [listed] }) }, headers: { 'x-server-time': NOW, etag: '"v2"' } };
    const other = await newTab();
    const before = paidHere(other.readSales(), 0);
    await tab.catchUp();
    expect(tab.readSales().recorded).toMatchObject([{ id: key, recordedAt: NOW }]);
    expect(offered(other, Date.parse(NOW) - 1, before)).toBe(false);
    expect(offered(other, Date.parse(NOW), before)).toBe(true);
    const { unpaid } = other.readSnapshot() ?? { unpaid: [] };
    expect(unpaid).toHaveLength(1);
    expect(other.tabsHere(other.readSnapshot() ?? snapshot(), other.readSales().all, other.readSales().recorded)).toEqual([]);
  });

  it.each([
    ['is already paid by another payment', alreadyPaid],
    ['comes to another total now', refused('Order 12 is now ₹160.', { kind: 'amount', orderNumbers: [12], totalPaise: 16_000 })],
  ])('stays with the reason when its order %s, isn’t sent again by itself, and the order can be paid', async (_, answer) => {
    await leave();
    reply = () => answer;
    await tab.catchUp();
    const { needsLook, paying, waiting } = tab.readSales();
    expect([needsLook, paying, waiting]).toMatchObject([[{ id: 'k', sale: { payments: sale.payments }, state: { kind: 'look', message: (answer as { body: { error: string } }).body.error } }], [], []]);
    expect(offered(tab)).toBe(true);
    later(60_000);
    await tab.catchUp();
    expect([posts.length, tab.readSales().needsLook.length, localStorage.getItem(NOTE) !== null]).toEqual([1, 1, true]);
    // Only this tab knows why. Another one asks again and hears the same.
    const after = await newTab();
    await after.catchUp();
    expect([posts.length, after.readSales().needsLook.length]).toEqual([2, 1]);
  });

  it('can be allowed, tried again, or sorted out by an owner, as a kept one', async () => {
    keepSnapshot({ unpaid: [listed], isOwner: false });
    await leave({ ...sale, discount: { kind: 'percent', value: 10, reason: 'Regular' }, payments: [{ method: 'cash', paise: 10_800 }] });
    reply = ({ discountByStaff }) => (discountByStaff ? refused('Only an owner can give a discount.', { kind: 'discount' }) : alreadyPaid);
    await tab.catchUp();
    expect(offered(tab)).toBe(false);
    limit = Infinity;
    keepSnapshot({ unpaid: [listed] });
    fill();
    await tab.trySaleAgain('k');
    await tab.catchUp();
    expect(posts.map(({ discountByStaff }) => discountByStaff)).toEqual([true, false]);
    expect(tab.readSales().needsLook).toMatchObject([{ state: { refusal: { kind: 'paid' } } }]);
    expect(await tab.sortOutSale('k')).toBe(true);
    expect([tab.readSales().needsLook, tab.readSales().paying, localStorage.getItem(NOTE)]).toEqual([[], [], null]);
    later(60_000);
    await tab.catchUp();
    expect(posts).toHaveLength(2);
  });

  it.each([
    ['no answer', 'lost'],
    ['a busy server', { status: 503, headers: { 'retry-after': '5' } }],
    ['a fault', { status: 500 }],
    ['nobody signed in', { status: 401 }],
    ['a 200 that isn’t ours', { status: 200, body: { success: true, data: {} } }],
  ] as const)('stays in its note after %s, and goes again later with the same key', async (_, answer) => {
    await leave();
    reply = () => answer;
    await tab.catchUp();
    expect([posts.length, tab.readSales().paying.length, tab.readSending().unkept]).toEqual([1, 1, ['k']]);
    await tab.catchUp();
    if (answer !== 'lost' && answer.status !== 401) expect(posts).toHaveLength(1);
    reply = () => recorded;
    later(10_000);
    await tab.catchUp();
    expect(new Set(posts.map(({ sale: sent }) => sent.kind === 'payment' && sent.key))).toEqual(new Set(['k']));
    expect(tab.readSales().paying).toEqual([]);
  });

  it('isn’t sent in a cut, and is when the internet is back', async () => {
    await leave();
    hasLine = false;
    await tab.checkInternet();
    await tab.catchUp();
    expect([posts.length, tab.readSending().unkept]).toEqual([0, ['k']]);
    hasLine = true;
    vi.spyOn(Math, 'random').mockReturnValue(0);
    later(10_000);
    await tab.catchUp();
    expect([posts.length, tab.readSales().paying.length]).toEqual([1, 0]);
  });

  it('goes once from two tabs at the same moment', async () => {
    await leave();
    const other = await newTab();
    await Promise.all([tab.catchUp(), other.catchUp()]);
    later(60_000);
    await Promise.all([tab.catchUp(), other.catchUp()]);
    expect(posts).toHaveLength(1);
  });

  it('is one payment when room comes back while it is on its way', async () => {
    await leave();
    const other = await newTab();
    let meanwhile: readonly unknown[] = [];
    reply = async (): Promise<Reply> => {
      limit = Infinity;
      reply = () => recorded;
      await other.keepLostPayments();
      meanwhile = [localStorage.getItem(NOTE) !== null, other.readSales().waiting.length];
      return 'lost';
    };
    await tab.catchUp();
    expect(meanwhile).toEqual([true, 0]);
    later(10_000);
    await tab.catchUp();
    expect(posts.map(({ sale: sent }) => sent.kind === 'payment' && sent.key)).toEqual(['k', 'k']);
    later(60_000);
    await tab.catchUp();
    expect([posts.length, tab.readSales().waiting, tab.readSales().paying]).toEqual([2, [], []]);
  });

  it('goes though a kept sale before it has no room for why it was refused', async () => {
    await tab.saveSale(order('a'));
    await leave();
    reply = ({ sale: sent }) => (sent.kind === 'order' ? { status: 422, body: { success: false, error: 'We can’t read this sale, and this is why, at some length.' } } : recorded);
    await tab.catchUp();
    expect(posts.map(({ sale: sent }) => sent.kind)).toEqual(['order', 'payment']);
    expect(tab.readSales()).toMatchObject({ waiting: [{ id: secret('a') }], paying: [] });
  });

  it('of another restaurant stays where it is', async () => {
    await leave();
    limit = Infinity;
    keepSnapshot({ restaurantId: 'r2' });
    fill();
    await tab.catchUp();
    expect([posts.length, localStorage.getItem(NOTE) !== null]).toEqual([0, true]);
  });
});
