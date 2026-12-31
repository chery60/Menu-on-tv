import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateToken } from '@/features/screens/tokens';
import { takePayment } from './billing';
import { placeCounterOrder } from './counter';
import { offlineSaleSchema } from './offline-contract';
import { recordSale } from './offline-sales';
import { getOrdersRepository } from './orders-store';
import { loadPastDay, loadPastDays } from './past-orders';
import { loadOrdersToday } from './studio';
import { boardOf, cart, dishes, linesOf, openCafe, setClock, START, tap, ticketOf, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

vi.mock('server-only', () => ({}));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('past orders, on %s', (store) => {
  let cafe: Cafe;
  const now = (): Date => new Date();
  const access = (change: object = {}) => ({ restaurant: cafe.restaurant, role: 'owner', ...change }) as Parameters<typeof loadPastDays>[0];
  const days = async () => (await loadPastDays(access(), now()))?.days;
  const day = (on: unknown) => loadPastDay(access(), on, now());
  const order = (lines: string, change: object = { service: 'takeaway' }) => placeCounterOrder(cafe.restaurant, cart(dishes(...lines.split(', ')), change), now());
  const finish = async (number: number): Promise<void> => {
    const ticket = ticketOf((await boardOf(cafe.kitchen)).data, number);
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticket) });
    await tap(cafe.kitchen, { type: 'complete', orderId: ticket.orderId });
  };
  const send = (sale: object) => recordSale(cafe.restaurant, { sale: offlineSaleSchema.parse(sale), sentAt: now().toISOString() }, true, now());

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    await openStorage(store);
    cafe = await openCafe();
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await closeStorage();
  });

  it('read tomorrow as Orders read them at closing, with what was cancelled listed and not added', async () => {
    const paid = await order('dosa: no onion', { service: 'dine-in', tableId: cafe.tables[2].id, pickupName: '' });
    await takePayment(cafe.restaurant, { key: generateToken(), orderIds: [paid.id], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] }, true, now());
    await finish(paid.number);
    await finish((await order('2 chai', { service: 'takeaway', pickupName: 'Asha' })).number);
    const cancelled = await order('biryani');
    expect((await tap(cafe.kitchen, { type: 'cancel', orderId: cancelled.id, reason: 'No rice' })).status).toBe(200);
    const atClosing = await loadOrdersToday(cafe.restaurant, now());
    expect(atClosing).toMatchObject({ completedCount: 2, completedPaise: 18_000 });

    setClock('2026-12-30T07:30:00.000Z');
    expect(await days()).toEqual([
      { day: '2026-12-30', completedCount: 0, completedPaise: 0, notMadeCount: 0 },
      { day: '2026-12-29', completedCount: atClosing.completedCount, completedPaise: atClosing.completedPaise, notMadeCount: 1 },
    ]);
    const opened = await day('2026-12-29');
    expect(opened).toMatchObject({ completedCount: 2, completedPaise: 18_000, notMadeCount: 1, previous: '2026-12-28', next: '2026-12-30', timeZone: 'Asia/Kolkata' });
    expect(opened?.orders).toMatchObject([
      { orderId: cancelled.id, state: 'cancelled', reason: 'No rice', paid: false, billId: null },
      { table: null, paid: false, totalPaise: 6_000, dishes: [{ text: '2 × Chai', unavailable: false }] },
      { orderId: paid.id, table: 'Table 3', source: 'counter', state: 'completed', paid: true, billId: expect.any(String), dishes: [{ text: '1 × Masala dosa' }] },
    ]);
    for (const hidden of ['Asha', 'no onion']) expect(JSON.stringify(opened)).not.toContain(hidden);
  });

  it('count an order the clock ended that nothing has saved since, once', async () => {
    await order('dosa');
    setClock('2026-12-30T07:30:00.000Z');
    const [{ endedAt, state }] = await getOrdersRepository().open(cafe.id, now());
    expect(endedAt).toBe('2026-12-29T13:30:00.000Z');
    expect(state).toBe('closed');
    const seen = async () => ({ days: await days(), opened: (await Promise.all([day('2026-12-29'), day('2026-12-30')])).map((entry) => entry?.orders.map((row) => row.state)) });
    const before = await seen();
    expect(before).toMatchObject({ days: [{ day: '2026-12-30', notMadeCount: 0 }, { day: '2026-12-29', completedCount: 0, notMadeCount: 1 }], opened: [['closed'], []] });
    await getOrdersRepository().sweep(now());
    expect(await seen()).toEqual(before);
  });

  describe('a paid counter order in a shop without a kitchen display', () => {
    const paidOrder = async () => {
      const placed = await order('dosa');
      await takePayment(cafe.restaurant, { key: generateToken(), orderIds: [placed.id], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] }, true, now());
      return placed;
    };
    const owed = async (): Promise<readonly string[]> => (await getOrdersRepository().owed(cafe.id, now())).map(({ id }) => id);

    it('is completed 7 hours later and owed nothing, before and after a sweep saves it', async () => {
      const { id } = await paidOrder();
      setClock(START + 7 * 60 * 60_000);
      const seen = async () => ({ owed: await owed(), today: await loadOrdersToday(cafe.restaurant, now()), days: await days(), opened: (await day('2026-12-29'))?.orders });
      const expected = {
        owed: [],
        today: { open: [], completedCount: 1, completedPaise: 12_000, done: [{ orderId: id, state: 'completed', refundDue: false, refundPaise: 0, canReopen: true }] },
        days: [{ day: '2026-12-29', completedCount: 1, completedPaise: 12_000, notMadeCount: 0 }],
        opened: [{ orderId: id, state: 'completed', paid: true }],
      };
      expect(await seen()).toMatchObject(expected);
      await getOrdersRepository().sweep(now());
      expect(await seen()).toMatchObject(expected);
    });

    it('is owed back once staff bring it back and cancel it, because the guest got nothing', async () => {
      const { id } = await paidOrder();
      setClock(START + 7 * 60 * 60_000);
      await getOrdersRepository().sweep(now());
      expect((await tap(cafe.kitchen, { type: 'reopen', orderId: id })).status).toBe(200);
      expect((await tap(cafe.kitchen, { type: 'cancel', orderId: id, reason: 'Never made' })).status).toBe(200);
      expect(await owed()).toEqual([id]);
      expect((await loadOrdersToday(cafe.restaurant, now())).done).toMatchObject([{ orderId: id, refundDue: true, refundPaise: 12_000 }]);
    });

    it('is owed nothing when the old rule closed it, but for what ran out after it was paid', async () => {
      const [closed, ranOut] = [await paidOrder(), await paidOrder()];
      const at = now().toISOString();
      await getOrdersRepository().change(cafe.id, [closed.id, ranOut.id], (order) => ({ ...order, state: 'closed', endedAt: at, ...(order.id === ranOut.id ? { totalPaise: 0, lines: order.lines.map((line) => ({ ...line, state: 'unavailable', doneAt: at })) } : {}) }), now());
      expect(await owed()).toEqual([ranOut.id]);
    });
  });

  it('turn over at 4 am, by when an order ended', async () => {
    setClock('2026-12-29T22:20:00.000Z'); // 3:50 am in Bengaluru
    const [before, after] = [await order('dosa'), await order('chai')];
    await finish(before.number);
    setClock('2026-12-29T22:30:00.000Z');
    await finish(after.number);
    expect(await days()).toMatchObject([{ day: '2026-12-30', completedPaise: 3_000 }, { day: '2026-12-29', completedPaise: 12_000 }]);
    const opened = await Promise.all(['2026-12-29', '2026-12-30'].map(day));
    expect(opened.map((entry) => entry?.orders.map((row) => row.orderId))).toEqual([[before.id], [after.id]]);
  });

  it('put one sold without internet on the day it was sold', async () => {
    const line = { itemId: 'chai', categoryId: 'drinks', name: 'Chai', nameHi: '', diet: 'veg', size: '', paise: 3_000, quantity: 1, note: '' };
    const secret = generateToken();
    const at = '2026-12-27T12:00:00.000Z';
    await send({ kind: 'order', secret, ref: 'KTP-1', at, service: 'takeaway', table: null, pickupName: '', lines: [line], totalPaise: 3_000, told: true });
    await send({ kind: 'payment', key: generateToken(), ref: 'KTP-2', at, orders: [{ secret }], seenTotalPaise: 3_000, discount: null, payments: [{ method: 'cash', paise: 3_000 }], told: true });
    const all = await days();
    expect(all?.map((entry) => [entry.day, entry.completedCount])).toEqual([['2026-12-29', 0], ['2026-12-28', 0], ['2026-12-27', 1]]);
    expect((await day('2026-12-27'))?.orders).toMatchObject([{ ref: 'KTP-1', paid: true }]);
    expect((await day('2026-12-29'))?.orders).toEqual([]);
  });

  it('are 30 days, never a test, and only the owner’s own', async () => {
    const test = await order('dosa');
    await getOrdersRepository().change(cafe.id, [test.id], (current) => ({ ...current, test: true }), now());
    await finish(test.number);
    expect(await days()).toEqual([{ day: '2026-12-29', completedCount: 0, completedPaise: 0, notMadeCount: 0 }]);
    expect((await day('2026-12-29'))?.orders).toEqual([]);
    expect((await day('2026-11-30'))).toMatchObject({ previous: null, next: '2026-12-01' });
    expect(await day('2026-11-29')).toBeNull();
    expect(await day('2026-12-30')).toMatchObject({ day: '2026-12-29', next: null });
    expect(await day(undefined)).toMatchObject({ day: '2026-12-29' });
    expect(await loadPastDays(access({ role: 'staff' }), now())).toBeNull();
    expect(await loadPastDay(access({ role: 'staff' }), '2026-12-29', now())).toBeNull();
    const other = await openCafe();
    expect(await loadPastDays(access({ restaurant: other.restaurant }), now())).toMatchObject({ days: [{ day: '2026-12-29', completedCount: 0 }] });
  });
});
