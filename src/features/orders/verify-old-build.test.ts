import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPromosRepository } from '@/features/promos/repository';
import { promoInputSchema } from '@/features/promos/schema';
import { loadAmount, loadBill, loadBills } from './billing';
import type { BillingActions } from './billing-contract';
import type { CounterActions } from './counter-contract';
import { fakeLocks } from './offline/fixtures';
import type { OfflineSend } from './offline-contract';
import { loadOfflineSnapshot } from './offline-sales';
import { billRows, type BillSlip, type SlipRow } from './print/slip';
import type { OrderingActions } from './setup-contract';
import { loadOrdersToday } from './studio';
import { boardOf, cart, dishes, editMenu, openCafe, pass, placed, START, statusOf, tap, ticketOf, userOf, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

/**
 * QA's check that bills read and print as they did before each dish, its category and its place were kept (MT-117, slice 1),
 * and that a sale kept on a device by the page from before that is still sent and makes the same bill.
 *
 * `verify-old-build.json` is what this same file wrote in a checkout of 420d9fd, the build before the change:
 *   WRITE_OLD_BUILD=1 npx vitest run src/features/orders/verify-old-build.test.ts
 * Never write it again from a newer build: it would prove nothing.
 */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
const { POST } = await import('@/app/api/studio/offline/route');
const actions: OrderingActions & CounterActions & BillingActions = await import('@/app/studio/orders/actions');

interface Old {
  readonly live: { readonly guest: object };
  /** The device's storage after two sales and a payment in a cut, the paper the guest got, and the bill the sale made once it was sent. */
  readonly kept: Record<string, string>;
  readonly paper: readonly SlipRow[];
  readonly sent: unknown;
}
const FILE = new URL('./verify-old-build.json', import.meta.url);
const isWriting = Boolean(process.env.WRITE_OLD_BUILD);
const old = isWriting ? null : (JSON.parse(readFileSync(FILE, 'utf8')) as Old);
const written: Record<string, unknown> = {};

/** A browser's storage, as plain as it can be. */
class Storage {
  [key: string]: unknown;
  getItem(key: string): string | null {
    return Object.hasOwn(this, key) ? String(this[key]) : null;
  }
  setItem(key: string, value: string): void {
    this[key] = value;
  }
  removeItem(key: string): void {
    delete this[key];
  }
}

const ALWAYS = { from: 0, to: 23 * 60 + 59, days: [0, 1, 2, 3, 4, 5, 6] };
const priceOf = { discount: { kind: 'percent' as const, value: 10, reason: 'Friend' } };

beforeAll(startPostgres, 60_000);
afterAll(async () => {
  await stopPostgres();
  if (isWriting) writeFileSync(FILE, `${JSON.stringify(written, null, 1)}\n`);
});

describe.each(STORES)('bills beside the build before 2027, on %s', (store) => {
  let cafe: Cafe;
  let deal: string;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    session.token = cafe.token;
    // Two dishes that read the same to a guest, in two categories.
    await editMenu(cafe, (menu) => ({
      ...menu,
      categories: menu.categories.map((category) => {
        const twin = ({ mains: 'twin-a', drinks: 'twin-b' } as Record<string, string>)[category.id];
        return twin ? { ...category, items: [...category.items, { ...category.items[0], id: twin, name: 'Chef’s special', prices: [{ label: '', paise: 10_000 }] }] } : category;
      }),
    }));
    const promo = await getPromosRepository().create(cafe.id, promoInputSchema.parse({ template: 'happy-hour', dishes: [{ itemId: 'lassi', size: '' }], dealPaise: 5_000, headline: 'Lassi hour', daypart: ALWAYS }), new Date());
    deal = promo.id;
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** With what differs in every run named instead: ids are made up anew. */
  const named = (value: unknown): unknown => {
    let text = JSON.stringify(value);
    text = text.replaceAll(cafe.id, '<cafe>').replaceAll(deal, '<deal>');
    cafe.tables.forEach((table, index) => (text = text.replaceAll(table.id, `<table ${index + 1}>`)));
    return JSON.parse(text);
  };
  const slipOf = async (billId: string): Promise<readonly SlipRow[]> => {
    const { slip } = await actions.billSlipAction(billId);
    if (!slip) throw new Error('No slip.');
    return billRows(slip);
  };
  /** Everything a person reads of a bill. */
  const asRead = async (billId: string) => {
    const page = await loadBill(cafe.restaurant, billId);
    if (!page) throw new Error('No such bill.');
    const { number, businessDay, createdAt, table, orderNumbers, lines, subtotalPaise, discount, totalPaise, slip, receivedAt, pricesDiffer, restaurant } = page.bill;
    const { bills, takings } = await loadBills(cafe.restaurant, null, new Date());
    return named({ bill: { number, businessDay, createdAt, table, orderNumbers, lines, subtotalPaise, discount, totalPaise, slip, receivedAt, pricesDiffer, restaurant }, payments: page.payments, printed: await slipOf(billId), row: { ...bills.find((bill) => bill.billId === billId), billId: '' }, takings });
  };

  it('two rounds at a table with a deal, a dish that ran out and 10% off read and print the same: ₹730 of dishes, ₹73 off, ₹657', async () => {
    const guest = await placed(cafe.tables[0].link, cart([...dishes('2 dosa', 'chai: less sugar'), ...dishes('twin-a', 'lassi')], { seenTotalPaise: 42_000 }));
    pass(5);
    const { sent } = await actions.placeCounterOrderAction(cart([...dishes('dosa', 'twin-b', 'thali Half', 'kebab')], { tableId: cafe.tables[0].id, seenTotalPaise: 53_000 }));
    if (!sent) throw new Error('The counter order was refused.');
    const kebab = ticketOf((await boardOf(cafe.kitchen)).data, sent.number).lines.find((line) => line.name === 'Kebab');
    await tap(cafe.kitchen, { type: 'unavailable', lineId: kebab?.id ?? '' });
    const rows = (await loadOrdersToday(cafe.restaurant, new Date())).open;
    const orderIds = rows.map((row) => row.orderId).sort((a, b) => (rows.find((row) => row.orderId === a)?.number ?? 0) - (rows.find((row) => row.orderId === b)?.number ?? 0));
    const amount = await loadAmount(cafe.restaurant, orderIds, new Date());
    if (!amount) throw new Error('Nothing to pay.');
    const toPay = billRows({ ...amount, number: null } as BillSlip);
    pass(20);
    const paid = await actions.takePaymentAction({ key: 'live-1', orderIds, leftOutIds: [], seenTotalPaise: 73_000, ...priceOf, payments: [{ method: 'cash', paise: 30_000 }, { method: 'upi', paise: 35_700 }] });
    expect(paid).toMatchObject({ status: 'ok', bill: { totalPaise: 65_700 } });
    const read = named({ toPay, ...((await asRead(paid.bill?.billId ?? '')) as object), guest: (await statusOf(guest.secret)).data });
    if (isWriting) written.live = read;
    // The guest's page also says how long orders take since MT-40, so its version, made from all it says, differs.
    else expect(read).toEqual({ ...old?.live, guest: { ...old?.live.guest, readyAround: null, version: expect.any(String) } });
  });

  it('a sale kept on a device by the old page is read, sent once and makes the same bill', async () => {
    const sentAt = START + 90 * 60_000;
    const storage = new Storage();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, dispatchEvent: () => true, addEventListener: () => undefined, removeEventListener: () => undefined });
    fakeLocks();
    const own = (text: string): string => cafe.tables.reduce((all, table, index) => all.replaceAll(`<table ${index + 1}>`, table.id), text.replaceAll('<cafe>', cafe.id).replaceAll('<deal>', deal));
    const page = await import('./offline');
    const { readSales } = await import('./offline/sales');
    const { SNAPSHOT_KEY } = await import('./offline/forget');
    const { CLOCK_KEY } = await import('./offline/snapshot');
    const at = (minutes: number): Date => new Date(START + minutes * 60_000);

    if (isWriting) {
      const snapshot = await loadOfflineSnapshot(cafe.restaurant, true, new Date());
      storage.setItem(SNAPSHOT_KEY, JSON.stringify({ etag: '"v1"', snapshot }));
      storage.setItem(CLOCK_KEY, JSON.stringify({ aheadMs: 0, savedAt: new Date().toISOString() }));
      const menu = page.menuAt(snapshot, at(10));
      const line = (itemId: string, name: string, quantity = 1, size = '', note = '') => ({ itemId, name, size, quantity, note });
      const first = page.orderSale([line('dosa', 'Masala dosa', 2), line('twin-a', 'Chef’s special'), line('lassi', 'Lassi', 1, '', 'No ice')], menu, { secret: 'a'.repeat(43), service: 'dine-in', tableId: cafe.tables[2].id, pickupName: '', now: at(10) });
      const second = page.orderSale([line('twin-b', 'Chef’s special'), line('thali', 'Thali', 1, 'Full')], menu, { secret: 'b'.repeat(43), service: 'dine-in', tableId: cafe.tables[2].id, pickupName: '', now: at(25) });
      if (!first || !second) throw new Error('Not sold.');
      expect([first.totalPaise, second.totalPaise]).toEqual([39_000, 25_000]);
      for (const sale of [first, second]) expect(await page.saveSale(sale)).toMatchObject({ ok: true });
      const payment = page.paymentSale({ key: 'offline-1', orderIds: ['a'.repeat(43), 'b'.repeat(43)], leftOutIds: [], seenTotalPaise: 64_000, ...priceOf, payments: [{ method: 'card', paise: 57_600 }] }, [], at(40));
      expect(await page.saveSale(payment)).toMatchObject({ ok: true });
      written.kept = named(Object.fromEntries(Object.entries(storage)));
    } else {
      for (const [key, text] of Object.entries(old?.kept ?? {})) storage.setItem(key, own(text));
    }

    const sales = readSales();
    expect([sales.waiting.length, sales.unreadable.length]).toEqual([3, 0]);
    const snapshot = (await import('./offline/snapshot')).readSnapshot();
    const payment = sales.waiting.map(({ sale }) => sale).find((sale) => sale.kind === 'payment');
    if (!snapshot || payment?.kind !== 'payment') throw new Error('The device lost it.');
    const paper = page.paidSlip(snapshot, sales.waiting, payment);
    if (!paper) throw new Error('No paper.');

    vi.setSystemTime(sentAt);
    const orders = [...sales.waiting].sort((a, b) => a.sale.kind.localeCompare(b.sale.kind) || a.sale.at.localeCompare(b.sale.at));
    let billId = '';
    const post = async ({ sale, restaurantId }: (typeof orders)[number], allowedById?: string) => {
      const body: OfflineSend = { version: 1, restaurantId, sentAt: new Date().toISOString(), discountByStaff: false, allowedById, sale };
      const response = await POST(new Request('http://localhost:3000/api/studio/offline', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify(body) }));
      return { status: response.status, answer: (await response.json()) as { data?: { billId?: string }; refusal?: { kind: string } } };
    };
    // That build didn't say who gave the discount, so an owner allows it with "Try again" (MT-118).
    for (const kept of orders) expect(await post(kept)).toMatchObject(kept.sale.kind === 'order' ? { status: 200 } : { status: 409, answer: { refusal: { kind: 'discount' } } });
    for (const kept of [...orders, ...orders]) {
      const { status, answer } = await post(kept, await userOf(cafe.token));
      expect({ status, answer }).toMatchObject({ status: 200 });
      billId = answer.data?.billId ?? billId;
    }
    expect((await loadBills(cafe.restaurant, null, new Date())).bills).toHaveLength(1);
    const read = await asRead(billId);
    if (isWriting) Object.assign(written, { paper: named(billRows(paper)), sent: read });
    else expect({ paper: named(billRows(paper)), read }).toEqual({ paper: old?.paper, read: old?.sent });
    // ₹640 of dishes less 10%.
    expect(read).toMatchObject({ bill: { subtotalPaise: 64_000, totalPaise: 57_600 } });
  });
});
