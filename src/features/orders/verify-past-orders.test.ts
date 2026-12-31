import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateToken } from '@/features/screens/tokens';
import type { BillingActions } from './billing-contract';
import type { CounterActions } from './counter-contract';
import { getOrdersRepository } from './orders-store';
import { loadPastDay, loadPastDays } from './past-orders';
import type { PastDayOrders, PastDays } from './past-orders-contract';
import type { OrderingActions } from './setup-contract';
import { loadOrdersToday } from './studio';
import { accessOf, at } from './verify-books';
import { boardOf, cancelOf, cart, changeOrdering, dishes, openCafe, placed, PRICES, setClock, tap, ticketOf, type Cafe } from './verify-harness';
import { breakStorage, closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

/**
 * QA's checks of Past orders (MT-94; PRD "Past orders", checks 13, 15 and 16), with orders made the way staff and guests
 * make them, on both kinds of storage.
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

describe.each(STORES)('Past orders, on %s', (store) => {
  let cafe: Cafe;
  let keys = 0;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2026-12-29 11:00') });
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

  const counter = async (wanted: string[], change: Parameters<typeof cart>[1] = { service: 'takeaway' }) => {
    const { sent, message } = await actions.placeCounterOrderAction(cart(dishes(...wanted), change));
    if (!sent) throw new Error(`Refused: ${message}`);
    return sent;
  };
  /** Cooked and served, on a display that is on. */
  const complete = async (orderId: string): Promise<void> => {
    const { tickets } = (await boardOf(cafe.kitchen)).data;
    const lineIds = tickets.filter((ticket) => ticket.orderId === orderId).flatMap((ticket) => ticket.lines.map((line) => line.id));
    expect((await tap(cafe.kitchen, { type: 'done', lineIds })).status).toBe(200);
    expect((await tap(cafe.kitchen, { type: 'complete', orderId })).status).toBe(200);
  };
  const pay = async (orderId: string, total: number, change: object = {}): Promise<string> => {
    const state = await actions.takePaymentAction({ key: `k${(keys += 1)}`, orderIds: [orderId], leftOutIds: [], seenTotalPaise: total, discount: null, payments: [{ method: 'cash', paise: total }], ...change });
    if (!state.bill) throw new Error(`Not paid: ${state.message}`);
    return state.bill.billId;
  };
  const today = async () => {
    const { completedCount, completedPaise } = await loadOrdersToday(cafe.restaurant, new Date());
    return [completedCount, completedPaise];
  };
  const days = async (): Promise<PastDays> => {
    const found = await loadPastDays(accessOf(cafe.restaurant), new Date());
    if (!found) throw new Error('An owner was refused.');
    return found;
  };
  const day = async (on: string | null): Promise<PastDayOrders> => {
    const found = await loadPastDay(accessOf(cafe.restaurant), on, new Date());
    if (!found) throw new Error(`No such day: ${on}.`);
    return found;
  };
  const listed = async (on: string) => (await days()).days.find((entry) => entry.day === on);

  /** Everything that can happen to an order, on Tuesday 29 December. Completed: 120 + 330 + 30 + 250 = ₹730. */
  async function aDay(): Promise<{ paidBill: string }> {
    const paid = await counter(['dosa']);
    const paidBill = await pay(paid.orderId, 12_000, { discount: { kind: 'percent', value: 50, reason: 'Meera’s birthday' }, payments: [{ method: 'cash', paise: 6_000 }] });
    await complete(paid.orderId);
    setClock(at('2026-12-29 12:00'));
    await boardOf(cafe.kitchen);
    const table = await placed(cafe.tables[3].link, cart(dishes('2 dosa: no nuts for Meera', 'thali Half', 'kebab')));
    const ticket = ticketOf((await boardOf(cafe.kitchen)).data, table.number);
    await tap(cafe.kitchen, { type: 'unavailable', lineId: ticket.lines.find(({ name }) => name === 'Kebab')?.id ?? '' });
    await complete(ticket.orderId);
    setClock(at('2026-12-29 13:00'));
    const cancelled = await counter(['lassi'], { service: 'takeaway', pickupName: 'Meera' });
    await tap(cafe.kitchen, { type: 'cancel', orderId: cancelled.orderId, reason: 'The guest left.' });
    await boardOf(cafe.kitchen);
    const byGuest = await placed(cafe.tables[4].link, cart(dishes('biryani')));
    expect((await cancelOf(byGuest.secret)).status).toBe(200);
    expect((await actions.sendTestOrderAction()).status).toBe('ok');
    const test = (await boardOf(cafe.kitchen)).data.tickets.find((entry) => entry.test);
    await complete(test?.orderId ?? '');
    setClock(at('2026-12-29 19:00'));
    await complete((await counter(['chai'])).orderId);
    // After midnight, still Tuesday's.
    setClock(at('2026-12-30 01:30'));
    await complete((await counter(['biryani'])).orderId);
    setClock(at('2026-12-30 03:55'));
    return { paidBill };
  }

  it('yesterday reads as Orders read at closing: 4 completed for ₹730, with a cancelled and a guest’s own cancel listed and not added (16)', async () => {
    await aDay();
    expect(await today()).toEqual([4, 73_000]);
    setClock(at('2026-12-30 10:00'));
    expect(await today()).toEqual([0, 0]);
    expect(await listed('2026-12-29')).toEqual({ day: '2026-12-29', completedCount: 4, completedPaise: 73_000, notMadeCount: 2 });
    const opened = await day('2026-12-29');
    expect(opened).toMatchObject({ day: '2026-12-29', completedCount: 4, completedPaise: 73_000, notMadeCount: 2, today: '2026-12-30', next: '2026-12-30' });
    expect(opened.orders.filter(({ state }) => state === 'completed').reduce((sum, { totalPaise }) => sum + totalPaise, 0)).toBe(73_000);
  });

  it('a day lists each order with where, dishes, total, paid or not and its bill, newest first, and never a test order (13)', async () => {
    const { paidBill } = await aDay();
    setClock(at('2026-12-30 10:00'));
    const { orders } = await day('2026-12-29');
    const made = orders.filter(({ state }) => state === 'completed');
    expect(made.map(({ placedAt }) => placedAt)).toEqual(made.map(({ placedAt }) => placedAt).toSorted().toReversed());
    expect(made.map(({ source, table, totalPaise, paid, billId }) => [source, table, totalPaise, paid, billId])).toEqual([
      ['counter', null, 25_000, false, null],
      ['counter', null, 3_000, false, null],
      ['table', cafe.tables[3].name, 33_000, false, null],
      ['counter', null, 12_000, true, paidBill],
    ]);
    const table = made[2];
    expect(table.dishes.filter(({ unavailable }) => !unavailable).map(({ text }) => text)).toEqual(['2 × Masala dosa', '1 × Thali (Half)']);
    expect(table.dishes.filter(({ unavailable }) => unavailable).map(({ text }) => text)).toEqual(['1 × Kebab']);
    const lost = orders.filter(({ state }) => state !== 'completed');
    expect(lost.map(({ state }) => state)).toEqual(['cancelled', 'cancelled']);
    expect(lost.map(({ reason }) => reason)).toContain('The guest left.');
    expect(orders).toHaveLength(6);
  });

  it('has no guest’s name, note or discount reason in it', async () => {
    await aDay();
    setClock(at('2026-12-30 10:00'));
    expect(JSON.stringify([await days(), await day('2026-12-29')])).not.toMatch(/Meera|nuts/);
  });

  it('a day reads the same a week later, and keeps its total when a refund is given on another day', async () => {
    const { paidBill } = await aDay();
    setClock(at('2026-12-30 10:00'));
    const before = await day('2026-12-29');
    setClock(at('2027-01-06 10:00'));
    await getOrdersRepository().sweep(new Date());
    const after = await day('2026-12-29');
    expect(after).toEqual({ ...before, today: '2027-01-06' });
    expect(after.orders.find(({ billId }) => billId === paidBill)?.paid).toBe(true);
  });

  it('an order open across 4 am is counted once, in the day Orders counted it', async () => {
    setClock(at('2026-12-30 03:30'));
    const late = await counter(['dosa']);
    setClock(at('2026-12-30 04:30'));
    await complete(late.orderId);
    expect(await today()).toEqual([1, 12_000]);
    setClock(at('2026-12-31 10:00'));
    const totals = [await listed('2026-12-29'), await listed('2026-12-30')].map((entry) => entry?.completedPaise ?? 0);
    expect(totals).toEqual([0, 12_000]);
    expect((await day('2026-12-30')).orders).toHaveLength(1);
  });

  it('an order nobody touched is closed by the clock, listed as closed, and not added', async () => {
    await counter(['dosa']);
    setClock(at('2026-12-31 10:00'));
    const all = await days();
    const closed = await Promise.all(all.days.map(({ day: on }) => (on === all.today ? null : day(on))));
    const orders = closed.flatMap((entry) => entry?.orders ?? []);
    expect(orders).toHaveLength(1);
    expect(orders[0].state).toBe('closed');
    // Nobody gave a reason, so the page says it in its own words: checked in the browser.
    expect(orders[0].reason).toBeNull();
    expect(all.days.reduce((sum, { completedPaise }) => sum + completedPaise, 0)).toBe(0);
    expect(all.days.reduce((sum, { notMadeCount }) => sum + notMadeCount, 0)).toBe(1);
  });

  it('one sold without internet and sent the next day is in the day it was sold, with its reference', async () => {
    const taken = new Date(at('2026-12-29 21:15')).toISOString();
    setClock(at('2026-12-30 11:00'));
    const sale = { kind: 'order', secret: generateToken(), ref: 'KTP-2', at: taken, service: 'takeaway', table: null, pickupName: '', lines: [{ itemId: 'dosa', categoryId: 'mains', categoryName: 'Mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', quantity: 1, note: '', paise: PRICES.dosa }], totalPaise: PRICES.dosa, told: true };
    const response = await POST(new Request('http://localhost:3000/api/studio/offline', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ version: 1, restaurantId: cafe.id, sentAt: new Date().toISOString(), sale }) }));
    expect(response.status).toBe(200);
    expect(await today()).toEqual([0, 0]);
    setClock(at('2026-12-31 11:00'));
    expect((await listed('2026-12-29'))?.completedPaise).toBe(12_000);
    expect((await listed('2026-12-30'))?.completedPaise ?? 0).toBe(0);
    expect((await day('2026-12-29')).orders).toMatchObject([{ ref: 'KTP-2', totalPaise: 12_000 }]);
  });

  it('a table that ate last night and paid this morning is in last night, now paid', async () => {
    setClock(at('2026-12-30 03:00'));
    const night = await counter(['dosa'], { tableId: cafe.tables[0].id });
    await complete(night.orderId);
    setClock(at('2026-12-30 05:00'));
    const billId = await pay(night.orderId, 12_000);
    expect((await day('2026-12-29')).orders).toMatchObject([{ paid: true, billId, totalPaise: 12_000 }]);
    expect(await today()).toEqual([0, 0]);
  });

  it('it shows today and the 29 days before, all of the oldest, and nothing older (16)', async () => {
    // The oldest day it can show, first thing in its morning and last thing in its night.
    setClock(at('2026-12-02 04:05'));
    await complete((await counter(['dosa'])).orderId);
    setClock(at('2026-12-03 03:50'));
    await complete((await counter(['chai'])).orderId);
    setClock(at('2026-12-20 12:00'));
    await complete((await counter(['biryani'])).orderId);
    setClock(at('2026-12-31 23:00'));
    const thirty = await days();
    expect(thirty.today).toBe('2026-12-31');
    expect(thirty.days).toHaveLength(30);
    expect([thirty.days[0].day, thirty.days[29].day]).toEqual(['2026-12-31', '2026-12-02']);
    expect(thirty.days[29]).toMatchObject({ completedCount: 2, completedPaise: 15_000 });
    expect(await day('2026-12-02')).toMatchObject({ completedPaise: 15_000, previous: null, next: '2026-12-03' });
    expect(await loadPastDay(accessOf(cafe.restaurant), '2026-12-01', new Date())).toBeNull();
    setClock(at('2027-01-01 11:00'));
    expect(await loadPastDay(accessOf(cafe.restaurant), '2026-12-02', new Date())).toBeNull();
    expect((await days()).days.at(-1)?.day).toBe('2026-12-20');
  });

  it('a new restaurant’s list ends at its oldest day with an order, with quiet days between', async () => {
    await complete((await counter(['dosa'])).orderId);
    setClock(at('2027-01-01 11:00'));
    expect((await days()).days.map(({ day: on, completedCount, notMadeCount }) => [on, completedCount, notMadeCount])).toEqual([['2027-01-01', 0, 0], ['2026-12-31', 0, 0], ['2026-12-30', 0, 0], ['2026-12-29', 1, 0]]);
  });

  it('with Pay first on, an order nobody paid for before it closed isn’t a sale', async () => {
    await changeOrdering(cafe, { payFirst: true });
    await placed(cafe.tables[0].link, cart(dishes('dosa')));
    setClock(at('2026-12-31 10:00'));
    expect((await days()).days.reduce((sum, { completedPaise }) => sum + completedPaise, 0)).toBe(0);
  });

  it('staff get nothing, and another restaurant’s owner sees only their own (15)', async () => {
    await complete((await counter(['dosa'])).orderId);
    setClock(at('2026-12-30 10:00'));
    expect(await loadPastDays(accessOf(cafe.restaurant, 'staff'), new Date())).toBeNull();
    expect(await loadPastDay(accessOf(cafe.restaurant, 'staff'), '2026-12-29', new Date())).toBeNull();
    const other = await openCafe();
    expect((await loadPastDays(accessOf(other.restaurant), new Date()))?.days.reduce((sum, { completedCount }) => sum + completedCount, 0)).toBe(0);
    expect((await loadPastDay(accessOf(other.restaurant), '2026-12-29', new Date()))?.orders ?? []).toEqual([]);
  });

  it('when storage is down it fails, and never gives a part of a total', async () => {
    await complete((await counter(['dosa'])).orderId);
    breakStorage();
    await expect(days()).rejects.toThrow();
  });
});
