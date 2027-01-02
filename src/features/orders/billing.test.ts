import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPromosRepository } from '@/features/promos/repository';
import { promoInputSchema } from '@/features/promos/schema';
import { POST as MOVE } from '@/app/api/kitchen/[token]/moves/route';
import { loadAmount, loadBill, loadBills, takePayment } from './billing';
import { changeCounterOrder, placeCounterOrder } from './counter';
import { offlineSaleSchema } from './offline-contract';
import { recordSale } from './offline-sales';
import { getOrdersRepository } from './orders-store';
import type { PayRequest } from './settle';
import { loadOrdersToday } from './studio';
import { boardOf, cart, changeOrdering, dishes, editMenu, linesOf, openCafe, pass, placed, post, setClock, START, tap, ticketOf, withTimes, type Cafe } from './verify-harness';
import { closeStorage, openStorage, query, startPostgres, stopPostgres, STORES } from './verify-storage';

vi.mock('server-only', () => ({}));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('bills, on %s', (store) => {
  let cafe: Cafe;
  let keys = 0;
  const now = (): Date => new Date();
  /** An order at a table, or to take away. */
  const order = async (lines: string, table: number | null = 0) => placeCounterOrder(cafe.restaurant, cart(dishes(lines), table === null ? { service: 'takeaway' } : { service: 'dine-in', tableId: cafe.tables[table].id }), now());
  const ask = (orders: readonly { readonly id: string; readonly totalPaise: number }[], change: Partial<PayRequest> = {}): PayRequest => {
    const total = orders.reduce((sum, entry) => sum + entry.totalPaise, 0);
    return { key: `pay-${(keys += 1)}`, orderIds: orders.map((entry) => entry.id), leftOutIds: [], seenTotalPaise: total, discount: null, payments: [{ method: 'cash', paise: total }], ...change };
  };
  const pay = (request: PayRequest, isOwner = true) => takePayment(cafe.restaurant, request, isOwner, now());

  /** The bill as it is stored, with what no page shows. */
  const kept = async (billId: string) => (await getOrdersRepository().bill(cafe.id, billId))?.bill;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await openStorage(store);
    cafe = await openCafe(withTimes);
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await closeStorage();
  });

  it('one for three rounds at a table, with the one served an hour ago', async () => {
    const first = await order('dosa');
    const ticket = ticketOf((await boardOf(cafe.kitchen)).data, first.number);
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticket) });
    await tap(cafe.kitchen, { type: 'complete', orderId: first.id });
    pass(60);
    const rounds = [first, await order('chai'), await order('dosa')];
    const bill = await pay(ask(rounds, { payments: [{ method: 'cash', paise: 7_000 }, { method: 'upi', paise: 20_000 }] }));
    expect(bill).toMatchObject({ number: 1, table: 'Table 1', orderNumbers: rounds.map((entry) => entry.number), totalPaise: 27_000 });
    const today = await loadOrdersToday(cafe.restaurant, now());
    expect([...today.open, ...today.done].every((row) => row.paid)).toBe(true);
    const page = await loadBills(cafe.restaurant, null, now());
    expect(page.takings).toMatchObject({ byMethod: { cash: 7_000, upi: 20_000, card: 0 }, keptPaise: 27_000 });
    expect((await loadBills(cafe.restaurant, 'not-a-day', now())).day).toBe(page.day);
    expect(page.bills).toMatchObject([{ number: 1, methods: ['cash', 'upi'], refundedPaise: 0 }]);
  });

  it('today’s, when the address asks for a day that doesn’t exist', async () => {
    setClock('2027-03-05T07:30:00.000Z');
    expect((await loadBills(cafe.restaurant, '2027-02-31', now())).day).toBe('2027-03-05');
    expect((await loadBills(cafe.restaurant, '2027-02-28', now())).day).toBe('2027-02-28');
  });

  it('keep each dish’s category and where each order came from, for the sales report', async () => {
    await placed(cafe.tables[0].link, cart(dishes('dosa')));
    await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => (category.id === 'rice' ? { ...category, items: category.items.map((item) => ({ ...item, name: 'Chai', prices: [{ label: '', paise: 3_000 }] })) } : category)) }));
    const [guest] = await getOrdersRepository().open(cafe.id, now());
    const counter = await placeCounterOrder(cafe.restaurant, cart(dishes('2 chai', 'biryani'), { service: 'dine-in', tableId: cafe.tables[0].id, seenTotalPaise: 9_000 }), now());
    const bill = await pay(ask([guest, counter]));
    expect(bill.lines).toMatchObject([{ itemId: 'dosa', categoryId: 'mains', categoryName: 'Mains', quantity: 1 }, { itemId: 'chai', categoryId: 'drinks', categoryName: 'Drinks', quantity: 2 }, { itemId: 'biryani', categoryId: 'rice', categoryName: 'Rice', quantity: 1 }]);
    expect(bill.orders).toEqual([{ number: guest.number, source: 'table', placedAt: guest.placedAt, paidPaise: 12_000 }, { number: counter.number, source: 'counter', placedAt: counter.placedAt, paidPaise: 9_000 }]);
    // Two dishes called Chai read as one line to the guest, as they always have.
    expect((await loadBill(cafe.restaurant, bill.id))?.bill.lines).toEqual([{ name: 'Masala dosa', size: '', quantity: 1, paise: 12_000 }, { name: 'Chai', size: '', quantity: 3, paise: 3_000 }]);
    expect(await kept(bill.id)).toEqual(bill);
  });

  it('are made from a sale the version before this one kept on a device', async () => {
    const at = now().toISOString();
    const line = { itemId: 'chai', categoryId: 'drinks', name: 'Chai', nameHi: '', diet: 'veg', size: '', paise: 3_000, quantity: 1, note: '' };
    const send = (sale: object) => recordSale(cafe.restaurant, { sale: offlineSaleSchema.parse(sale), sentAt: at }, true, now());
    const secret = 'a'.repeat(43);
    await send({ kind: 'order', secret, ref: 'KTP-1', at, service: 'takeaway', table: null, pickupName: '', lines: [line, { ...line, itemId: 'gone', categoryId: 'gone', name: 'Vada' }], totalPaise: 6_000, told: true });
    await send({ kind: 'payment', key: 'k', ref: 'KTP-2', at, orders: [{ secret }], seenTotalPaise: 6_000, discount: null, payments: [{ method: 'cash', paise: 6_000 }], told: true });
    const [{ billId }] = (await loadBills(cafe.restaurant, null, now())).bills;
    const lines = (await kept(billId))?.lines.map((entry) => [entry.name, entry.itemId, entry.categoryId, entry.categoryName]);
    expect(lines).toEqual([['Chai', 'chai', 'drinks', 'Drinks'], ['Vada', 'gone', 'gone', undefined]]);
  });

  it('a table that finished before 4 am, after it, with its later round', async () => {
    setClock('2026-12-29T22:00:00.000Z'); // 3:30 am in Bengaluru
    const early = await order('dosa');
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticketOf((await boardOf(cafe.kitchen)).data, early.number)) });
    await tap(cafe.kitchen, { type: 'complete', orderId: early.id });
    pass(45);
    const late = await order('chai');
    const today = await loadOrdersToday(cafe.restaurant, now());
    expect(today).toMatchObject({ completedCount: 0, completedPaise: 0, done: [{ orderId: early.id, paid: false, canReopen: false }] });
    expect(await loadAmount(cafe.restaurant, [early.id], now())).toMatchObject({ totalPaise: early.totalPaise });
    await expect(pay(ask([late]))).rejects.toThrow(`has another order, ${early.number}`);
    expect(await pay(ask([early, late]))).toMatchObject({ orderNumbers: [early.number, late.number], totalPaise: early.totalPaise + late.totalPaise });
    expect((await loadOrdersToday(cafe.restaurant, now())).done).toEqual([]);
  });

  it('leaves last night’s unpaid order off this morning’s bill', async () => {
    setClock('2026-12-29T17:00:00.000Z'); // 10:30 pm in Bengaluru
    const dinner = await order('dosa');
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticketOf((await boardOf(cafe.kitchen)).data, dinner.number)) });
    await tap(cafe.kitchen, { type: 'complete', orderId: dinner.id });
    setClock('2026-12-30T02:30:00.000Z'); // 8:00 am
    const breakfast = await order('chai');
    expect((await loadOrdersToday(cafe.restaurant, now())).done).toEqual([]);
    expect(await pay(ask([breakfast]))).toMatchObject({ orderNumbers: [breakfast.number], totalPaise: 3_000 });
  });

  it('adds up when staff broke one of two combos: the kitchen cooks every dish and the guest pays', async () => {
    await getPromosRepository().create(cafe.id, promoInputSchema.parse({ template: 'combo', dishes: [{ itemId: 'dosa', size: '' }, { itemId: 'chai', size: '' }], dealPaise: 13_000, headline: 'Morning combo' }), now());
    const lines = [...dishes('2 dosa', 'chai'), ...dishes('chai: no sugar')];
    const taken = await placeCounterOrder(cafe.restaurant, cart(lines, { service: 'takeaway', seenTotalPaise: 26_000 }), now());
    const off = taken.lines.filter((line) => line.note === 'no sugar').map((line) => line.id);
    const changed = await changeCounterOrder(cafe.restaurant, { orderId: taken.id, key: 'off', add: [], remove: off, seenTotalPaise: 25_000 }, now());
    expect(changed.lines).toHaveLength(3);
    const ids = changed.lines.map((line) => line.id);
    expect((await tap(cafe.kitchen, { type: 'start', lineIds: ids })).status).toBe(200);
    expect((await tap(cafe.kitchen, { type: 'done', lineIds: ids })).data.ready).toMatchObject([{ orderId: taken.id }]);
    expect(await pay(ask([changed]))).toMatchObject({ totalPaise: 25_000 });
  });

  it('refuses a payment that differs from the one that went through, so the bill says what was entered', async () => {
    const taken = await order('dosa');
    await pay(ask([taken]));
    await expect(pay(ask([taken], { payments: [{ method: 'upi', paise: taken.totalPaise }] }))).rejects.toThrow('already paid');
    expect((await loadBills(cafe.restaurant, null, now())).takings.byMethod).toEqual({ cash: taken.totalPaise, upi: 0, card: 0 });
  });

  it('gives no refund through a kitchen display’s link', async () => {
    const taken = await order('dosa');
    await pay(ask([taken]));
    await tap(cafe.kitchen, { type: 'cancel', orderId: taken.id, reason: 'Too busy' });
    const reply = await MOVE(post({ type: 'refunded', orderId: taken.id, amountPaise: taken.totalPaise, method: 'cash', key: 'k' }), { params: Promise.resolve({ token: cafe.kitchen }) });
    expect(reply.status).toBe(403);
    expect((await loadBills(cafe.restaurant, null, now())).takings.refundedPaise).toBe(0);
  });

  it('only once when two devices take the same table’s money at the same moment', async () => {
    const orders = [await order('dosa'), await order('chai')];
    const results = await Promise.allSettled([pay(ask(orders)), pay(ask(orders)), pay(ask(orders))]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect((await loadBills(cafe.restaurant, null, now())).takings.takenPaise).toBe(15_000);
  });

  it('20 at once get 20 numbers in a row', async () => {
    const orders = [];
    for (let count = 0; count < 20; count += 1) orders.push(await order('chai', null));
    const bills = await Promise.all(orders.map((entry) => pay(ask([entry]))));
    expect(bills.map((bill) => bill.number).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
  });

  it('the same payment sent again gives back the same bill', async () => {
    const request = ask([await order('dosa')]);
    const first = await pay(request);
    pass(5);
    expect(await pay(request)).toEqual(first);
    expect((await loadBill(cafe.restaurant, first.id))?.payments).toHaveLength(1);
  });

  it('nothing is taken when a round comes in, a dish is added or one runs out after staff saw the total', async () => {
    const first = await order('dosa');
    const seen = ask([first]);
    const { number } = await placed(cafe.tables[0].link, cart(dishes('chai')));
    await expect(pay(seen)).rejects.toThrow(`Table 1 has another order, ${number}`);
    const other = await order('dosa', 1);
    await changeCounterOrder(cafe.restaurant, { orderId: other.id, key: 'more', add: dishes('chai'), remove: [], seenTotalPaise: 15_000 }, now());
    await expect(pay(ask([other]))).rejects.toThrow('This order is now ₹150');
    const third = await order('dosa', 2);
    await tap(cafe.kitchen, { type: 'unavailable', lineId: linesOf(ticketOf((await boardOf(cafe.kitchen)).data, third.number))[0] });
    await expect(pay(ask([third]))).rejects.toThrow();
    expect((await loadBills(cafe.restaurant, null, now())).bills).toEqual([]);
  });

  it('a kitchen’s "Mark paid" makes one too, and the refund after it is its own record on its own day', async () => {
    const paid = await order('dosa', null);
    expect((await tap(cafe.kitchen, { type: 'paid', orderId: paid.id, amountPaise: 12_000, method: 'upi', key: 'tap' })).status).toBe(200);
    await tap(cafe.kitchen, { type: 'cancel', orderId: paid.id, reason: 'Guest left' });
    const day = (await loadBills(cafe.restaurant, null, now())).day;
    pass(24 * 60);
    const refund = { type: 'refunded', orderId: paid.id, amountPaise: 12_000, method: 'cash', key: 'back' } as const;
    expect((await tap(cafe.kitchen, refund)).status).toBe(200);
    expect((await tap(cafe.kitchen, refund)).status).toBe(200);
    expect((await loadBills(cafe.restaurant, day, now())).takings).toMatchObject({ keptPaise: 12_000, refundedPaise: 0 });
    const next = await loadBills(cafe.restaurant, null, now());
    expect(next.takings).toMatchObject({ keptPaise: -12_000, byMethod: { cash: -12_000, upi: 0 } });
    const [{ billId }] = (await loadBills(cafe.restaurant, day, now())).bills;
    expect((await loadBill(cafe.restaurant, billId))?.payments.map((entry) => [entry.kind, entry.method])).toEqual([['payment', 'upi'], ['refund', 'cash']]);
  });

  it('a discount needs an owner, or the owner’s word', async () => {
    const paid = await order('dosa', null);
    const request = ask([paid], { discount: { kind: 'percent', value: 10, reason: 'Regular' }, payments: [{ method: 'card', paise: 10_800 }] });
    await expect(pay(request, false)).rejects.toThrow('Only an owner');
    await changeOrdering(cafe, { staffDiscounts: true });
    expect(await pay(request, false)).toMatchObject({ subtotalPaise: 12_000, discount: { paise: 1_200, percent: 10, reason: 'Regular' }, totalPaise: 10_800 });
  });

  it('stay as they were after the details change and the orders are gone, and no one else can open them', async () => {
    await changeOrdering(cafe, { bill: { address: '12 MG Road', phone: '080 1234', footer: '' } });
    const paid = await order('dosa', null);
    expect(await loadAmount(cafe.restaurant, [paid.id], now())).toMatchObject({ restaurant: { address: '12 MG Road' }, totalPaise: 12_000 });
    const bill = await pay(ask([paid]));
    expect(await loadAmount(cafe.restaurant, [paid.id], now())).toBeNull();
    await changeOrdering(cafe, { bill: { address: 'Moved', phone: '', footer: '' } });
    await tap(cafe.kitchen, { type: 'cancel', orderId: paid.id, reason: 'x' });
    pass(40 * 24 * 60);
    await getOrdersRepository().sweep(now());
    expect(await kept(bill.id)).toEqual(bill);
    expect(bill.restaurant.address).toBe('12 MG Road');
    expect(await loadBill((await openCafe()).restaurant, bill.id)).toBeNull();
  });

  it.runIf(store === STORES[1])('can’t be changed or removed, even by the database’s own user', async () => {
    const bill = await pay(ask([await order('dosa', null)]));
    for (const statement of ['UPDATE bills SET number = 9', 'DELETE FROM bills', 'UPDATE bill_payments SET paise = 1', 'DELETE FROM bill_payments', 'TRUNCATE bills CASCADE', 'TRUNCATE bill_payments']) await expect(query(statement)).rejects.toThrow('never changed or removed');
    expect(await kept(bill.id)).toEqual(bill);
  });
});
