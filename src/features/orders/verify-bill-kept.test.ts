import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateToken } from '@/features/screens/tokens';
import type { Bill } from './bill';
import { loadBill, loadBills } from './billing';
import type { BillingActions } from './billing-contract';
import type { CounterActions } from './counter-contract';
import { getOrdersRepository } from './orders-store';
import { billRows } from './print/slip';
import type { OrderingActions } from './setup-contract';
import { loadOrdersToday } from './studio';
import { boardOf, cart, dishes, editMenu, kioskOrder, openCafe, pass, placed, PRICES, START, tap, ticketOf, type Cafe } from './verify-harness';
import { closeStorage, openStorage, putBill, rewriteOrders, startPostgres, stopPostgres, storedBills, storedOrders, STORES } from './verify-storage';

/**
 * QA's checks of what a new bill keeps for the reports (MT-117, slice 1; PRD "Data it touches", checks 7 and 8; ADR-015):
 * each line's dish and category with the category's name then, and for each order where it came from, when it was placed and
 * its share of the bill. Live and after a cut, on both kinds of storage. That bills read as before is in `verify-old-build.test.ts`.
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

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

const iso = (time: number): string => new Date(time).toISOString();
const NAMES: Readonly<Record<string, readonly [string, string, string]>> = { dosa: ['mains', 'Mains', 'Masala dosa'], thali: ['mains', 'Mains', 'Thali'], biryani: ['rice', 'Rice', 'Biryani'], chai: ['drinks', 'Drinks', 'Chai'] };
/** As the device keeps a dish. `old`: by a page from before the update. */
const sold = (old: boolean, ...wanted: string[]) =>
  dishes(...wanted).map(({ itemId, size, quantity, note }) => ({ itemId, categoryId: NAMES[itemId][0], ...(old ? {} : { categoryName: NAMES[itemId][1] }), name: NAMES[itemId][2], nameHi: '', diet: 'veg', size, quantity, note, paise: PRICES[size ? `${itemId} ${size}` : itemId] }));

describe.each(STORES)('what a new bill keeps, on %s', (store) => {
  let cafe: Cafe;
  let keys = 0;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    session.token = cafe.token;
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const counter = async (wanted: string[], tableId: string | null = null) => {
    const { sent, message } = await actions.placeCounterOrderAction(cart(dishes(...wanted), tableId ? { tableId } : { service: 'takeaway' }));
    if (!sent) throw new Error(`Refused: ${message}`);
    return sent;
  };
  const open = async () => (await loadOrdersToday(cafe.restaurant, new Date())).open.toSorted((a, b) => a.number - b.number);
  const pay = async (total: number, change: object = {}, orderIds?: string[]): Promise<Bill> => {
    const ids = orderIds ?? (await open()).map((row) => row.orderId);
    const state = await actions.takePaymentAction({ key: `k${(keys += 1)}`, orderIds: ids, leftOutIds: [], seenTotalPaise: total, discount: null, payments: [{ method: 'cash', paise: total }], ...change });
    if (!state.bill) throw new Error(`Not paid: ${state.message}`);
    const found = await getOrdersRepository().bill(cafe.id, state.bill.billId);
    if (!found) throw new Error('No such bill.');
    return found.bill;
  };
  const send = async (sale: object) => {
    const response = await POST(new Request('http://localhost:3000/api/studio/offline', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ version: 1, restaurantId: cafe.id, sentAt: iso(Date.now()), sale }) }));
    const reply = (await response.json()) as { data: { orderId: string; billId: string; number: number }; error?: string };
    return { ...reply, status: response.status };
  };
  const taking = (lines: ReturnType<typeof sold>, ref: string, change: object = {}) => ({ kind: 'order', secret: generateToken(), ref, at: iso(Date.now()), service: 'takeaway', table: null, pickupName: 'Asha', lines, totalPaise: lines.reduce((sum, line) => sum + line.paise * line.quantity, 0), told: true, ...change });

  it('a table’s QR order for ₹240 and a counter order for ₹30 each keep their place, time and share (7)', async () => {
    await placed(cafe.tables[0].link, cart(dishes('2 dosa')));
    pass(12);
    await counter(['chai'], cafe.tables[0].id);
    pass(30);
    const bill = await pay(27_000);
    expect(bill.orders).toEqual([
      { number: 1, source: 'table', placedAt: iso(START), paidPaise: 24_000 },
      { number: 2, source: 'counter', placedAt: iso(START + 12 * 60_000), paidPaise: 3_000 },
    ]);
    expect(bill.lines).toEqual([
      { name: 'Masala dosa', size: '', quantity: 2, paise: 12_000, itemId: 'dosa', categoryId: 'mains', categoryName: 'Mains' },
      { name: 'Chai', size: '', quantity: 1, paise: 3_000, itemId: 'chai', categoryId: 'drinks', categoryName: 'Drinks' },
    ]);
  });

  it('the reception QR and the kiosk are kept as they are', async () => {
    await placed(cafe.reception, cart(dishes('chai'), { service: 'takeaway' }));
    expect((await kioskOrder(cafe.kiosk, cart(dishes('dosa'), { service: 'takeaway' }))).status).toBe(201);
    const [first, second] = await open();
    expect((await pay(3_000, {}, [first.orderId])).orders?.map(({ source }) => source)).toEqual(['reception']);
    expect((await pay(12_000, {}, [second.orderId])).orders?.map(({ source }) => source)).toEqual(['kiosk']);
  });

  it.each([
    ['a third off, which doesn’t share out evenly', { kind: 'percent' as const, value: 33.33, reason: 'Regular' }],
    ['₹100.01 off', { kind: 'amount' as const, value: 10_001, reason: 'Regular' }],
    ['all of it off', { kind: 'percent' as const, value: 100, reason: 'On the house' }],
  ])('the shares of three orders add up to the bill to the paisa with %s', async (_name, discount) => {
    const table = cafe.tables[0];
    for (const wanted of [['chai'], ['dosa', 'lassi'], ['biryani']]) await counter(wanted, table.id);
    const all = 3_000 + 19_000 + 25_000;
    const off = discount.kind === 'amount' ? discount.value : discount.value === 100 ? all : 15_700;
    const bill = await pay(all, { discount, payments: all - off > 0 ? [{ method: 'upi', paise: all - off }] : [] });
    expect(bill).toMatchObject({ subtotalPaise: all, totalPaise: all - off });
    const shares = bill.orders?.map(({ paidPaise }) => paidPaise) ?? [];
    expect(shares).toHaveLength(3);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBe(all - off);
    // Each within a paisa of its own part.
    [3_000, 19_000, 25_000].forEach((part, index) => expect(Math.abs(shares[index] - (part * (all - off)) / all)).toBeLessThanOrEqual(1));
  });

  it('two dishes that read the same stay two in what is kept, and one on the bill page, the slip and the amount to pay', async () => {
    await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => (['mains', 'drinks'].includes(category.id) ? { ...category, items: [...category.items, { ...category.items[0], id: `twin-${category.id}`, name: 'Special', prices: [{ label: '', paise: 1_000 }] }] } : category)) }));
    await actions.placeCounterOrderAction(cart(dishes('twin-mains', 'twin-drinks'), { service: 'takeaway', seenTotalPaise: 2_000 }));
    const bill = await pay(2_000);
    expect(bill.lines.map(({ itemId, categoryName, quantity }) => [itemId, categoryName, quantity])).toEqual([['twin-mains', 'Mains', 1], ['twin-drinks', 'Drinks', 1]]);
    expect((await loadBill(cafe.restaurant, bill.id))?.bill.lines).toEqual([{ name: 'Special', size: '', quantity: 2, paise: 1_000 }]);
    const { slip } = await actions.billSlipAction(bill.id);
    expect(slip && billRows(slip).flatMap((row) => (row.kind === 'pair' ? row.left : []))).toContain('2 × Special');
  });

  it('a dish keeps the category and its name from when it was ordered, though both change before it is paid', async () => {
    await counter(['dosa']);
    await editMenu(cafe, (menu) => ({
      ...menu,
      categories: menu.categories.map((category) => {
        if (category.id === 'mains') return { ...category, name: 'South Indian', items: category.items.filter((item) => item.id !== 'dosa') };
        return category.id === 'rice' ? { ...category, items: [...category.items, ...menu.categories.flatMap(({ items }) => items.filter((item) => item.id === 'dosa'))] } : category;
      }),
    }));
    expect((await pay(12_000)).lines).toMatchObject([{ itemId: 'dosa', categoryId: 'mains', categoryName: 'Mains' }]);
  });

  it('a dish that ran out isn’t in the lines or in its order’s share', async () => {
    const { number } = await counter(['dosa', 'biryani'], cafe.tables[0].id);
    await counter(['chai'], cafe.tables[0].id);
    const line = ticketOf((await boardOf(cafe.kitchen)).data, number).lines.find(({ name }) => name === 'Biryani');
    await tap(cafe.kitchen, { type: 'unavailable', lineId: line?.id ?? '' });
    const bill = await pay(15_000);
    expect(bill.lines.map(({ itemId }) => itemId)).toEqual(['dosa', 'chai']);
    expect(bill.orders?.map(({ paidPaise }) => paidPaise)).toEqual([12_000, 3_000]);
  });

  it('“Mark paid” for one order on the display keeps the same things', async () => {
    const { orderId } = await counter(['dosa']);
    await tap(cafe.kitchen, { type: 'paid', orderId, amountPaise: 12_000 });
    const [bill] = await storedBills(cafe.id);
    expect(bill).toMatchObject({ orders: [{ number: 1, source: 'counter', placedAt: iso(START), paidPaise: 12_000 }], lines: [{ itemId: 'dosa', categoryId: 'mains', categoryName: 'Mains' }] });
  });

  it.each([['the page as it is now', false], ['a page from before the update', true]])('a sale made without internet by %s says its dishes and that the counter took it', async (_name, old) => {
    const order = taking(sold(old, '2 dosa', 'thali Half'), 'KTP-1');
    const soldAt = Date.now();
    pass(60);
    expect(await send(order)).toMatchObject({ status: 200 });
    const paid = await send({ kind: 'payment', key: generateToken(), ref: 'KTP-2', at: iso(soldAt), orders: [{ secret: order.secret }], seenTotalPaise: 33_000, discount: null, payments: [{ method: 'cash', paise: 33_000 }], told: true });
    expect(paid.status).toBe(200);
    const [bill] = (await storedBills(cafe.id)) as unknown as Bill[];
    expect(bill.orders).toEqual([{ number: 1, source: 'counter', placedAt: iso(soldAt), paidPaise: 33_000 }]);
    expect(bill.lines).toMatchObject([{ itemId: 'dosa', categoryId: 'mains' }, { itemId: 'thali', size: 'Half', categoryId: 'mains' }]);
    if (!old) expect(bill.lines.map(({ categoryName }) => categoryName)).toEqual(['Mains', 'Mains']);
    expect(bill.pricesDiffer ?? false).toBe(false);
  });

  it.each([[false], [true]])('an order the live page sent, and the device sends again with its category name or without (old page: %s), is one order', async (old) => {
    const secret = generateToken();
    const { sent } = await actions.placeCounterOrderAction(cart(dishes('2 dosa'), { service: 'takeaway', secret }));
    const again = await send(taking(sold(old, '2 dosa'), 'KTP-1', { secret }));
    expect(again).toMatchObject({ status: 200, data: { orderId: sent?.orderId, number: 1 } });
    expect(await storedOrders()).toHaveLength(1);
  });

  it('an order placed before the update is paid for after it, with nothing blank or “undefined” on its bill', async () => {
    await counter(['dosa', 'chai']);
    await rewriteOrders((order) => ({ ...order, lines: (order.lines as Record<string, unknown>[]).map((line) => Object.fromEntries(Object.entries(line).filter(([key]) => key !== 'categoryName'))) }));
    const bill = await pay(15_000);
    expect(bill.lines).toMatchObject([{ itemId: 'dosa', categoryId: 'mains' }, { itemId: 'chai', categoryId: 'drinks' }]);
    expect(bill.orders).toMatchObject([{ number: 1, source: 'counter', paidPaise: 15_000 }]);
    expect(JSON.stringify(bill)).not.toMatch(/undefined|null,"categoryName"|"categoryName":""/);
  });

  it('a bill from before the update is read, listed and printed, and lies in storage exactly as it did (8)', async () => {
    const before = { id: 'old-1', restaurantId: cafe.id, number: 1, businessDay: '2026-12-29', createdAt: iso(START), restaurant: { name: 'Chai Point', address: '', phone: '', footer: 'Come again.' }, table: 'Table 4', orderNumbers: [7], lines: [{ name: 'Masala dosa', size: '', quantity: 2, paise: 12_000 }], subtotalPaise: 24_000, discount: null, totalPaise: 24_000 };
    await putBill(before, [{ id: 'p-1', restaurantId: cafe.id, billId: 'old-1', kind: 'payment', method: 'cash', paise: 24_000, businessDay: '2026-12-29', key: 'p-1', at: iso(START) }]);
    expect((await loadBill(cafe.restaurant, 'old-1'))?.bill).toEqual(before);
    expect((await loadBills(cafe.restaurant, null, new Date())).bills).toHaveLength(1);
    const { slip } = await actions.billSlipAction('old-1');
    expect(slip && JSON.stringify(billRows(slip))).toContain('2 × Masala dosa');
    // Another sale beside it writes the file again.
    await counter(['chai']);
    await pay(3_000);
    expect((await storedBills(cafe.id))[0]).toEqual(before);
  });

  it('a bill still says nothing about the guest', async () => {
    await placed(cafe.reception, cart(dishes('dosa: for Meera, no nuts'), { service: 'takeaway', pickupName: 'Meera' }));
    await pay(12_000);
    expect(JSON.stringify(await storedBills(cafe.id))).not.toMatch(/Meera|no nuts/);
  });
});
