import { readFile, writeFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadBill, takePayment } from './billing';
import { placeCounterOrder } from './counter';
import { getOrdersRepository } from './orders-store';
import { loadOrdersToday } from './studio';
import { boardOf, cart, dishes, linesOf, openCafe, pass, placed, START, statusOf, tap, ticketOf, type Cafe } from './verify-harness';
import { closeStorage, openStorage, rewriteOrders, startPostgres, stopPostgres, storedBills, storedOrders, STORES } from './verify-storage';

/** A newer version may keep more about an order than this one knows. Every move saves the whole order, and must give that back as it was (ADR-017). */

vi.mock('server-only', () => ({}));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

/** Who placed it, in a way this version can't read. */
const ROBOT = { kind: 'x-robot', serial: 'x-7' };
type Stored = Record<string, unknown> & { readonly lines: readonly Record<string, unknown>[] };

describe.each(STORES)('what this version doesn’t know about an order, on %s', (store) => {
  let cafe: Cafe;
  const now = (): Date => new Date();
  const fromLater = () =>
    rewriteOrders((order) => ({
      ...order,
      extra: 'x-order',
      placedBy: ROBOT,
      table: order.table && { ...(order.table as object), extra: 'x-table' },
      lines: (order as Stored).lines.map((line) => ({ ...line, extra: 'x-line', offBy: ROBOT })),
      takenOff: [{ name: 'Chai', size: '', quantity: 1, at: order.placedAt, by: ROBOT, extra: 'x-off' }],
    }));
  const stored = async () => (await storedOrders()).map((row) => row.body ?? row.order) as readonly Stored[];
  const KEPT = { extra: 'x-order', placedBy: ROBOT, table: { extra: 'x-table' }, takenOff: [{ by: ROBOT, extra: 'x-off' }] };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    await openStorage(store);
    cafe = await openCafe();
  });
  afterEach(async () => {
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('is still there after the kitchen cooks it, it is paid, cancelled and refunded, and the clock clears it', async () => {
    const order = await placeCounterOrder(cafe.restaurant, cart(dishes('dosa', 'chai'), { tableId: cafe.tables[0].id }), now());
    await fromLater();
    const lineIds = linesOf(ticketOf((await boardOf(cafe.kitchen)).data, order.number));
    await tap(cafe.kitchen, { type: 'start', lineIds });
    expect(await stored()).toMatchObject([{ ...KEPT, state: 'preparing', lines: [{ extra: 'x-line', offBy: ROBOT, state: 'cooking' }, { extra: 'x-line' }] }]);
    await takePayment(cafe.restaurant, { key: 'k', orderIds: [order.id], leftOutIds: [], seenTotalPaise: 15_000, discount: null, payments: [{ method: 'cash', paise: 15_000 }] }, true, now());
    await rewriteOrders((current) => ({ ...current, payment: { ...(current.payment as object), by: ROBOT, extra: 'x-payment' } }));
    await tap(cafe.kitchen, { type: 'cancel', orderId: order.id, reason: 'Guest left' });
    await tap(cafe.kitchen, { type: 'refunded', orderId: order.id, amountPaise: 15_000 });
    expect(await stored()).toMatchObject([{ ...KEPT, state: 'cancelled', payment: { by: ROBOT, extra: 'x-payment', refundedPaise: 15_000 } }]);
    pass(24 * 60);
    await getOrdersRepository().sweep(now());
    expect(await stored()).toMatchObject([{ ...KEPT, payment: { extra: 'x-payment' }, lines: [{ extra: 'x-line' }, { extra: 'x-line' }] }]);
  });

  it('never leaves storage: not to the guest, the kitchen, Orders, or whoever changed it', async () => {
    const { secret, number } = await placed(cafe.tables[0].link, cart(dishes('dosa')));
    await fromLater();
    const { data } = await boardOf(cafe.kitchen);
    const { orderId } = ticketOf(data, number);
    const repository = getOrdersRepository();
    const given = [
      data,
      await statusOf(secret),
      await loadOrdersToday(cafe.restaurant, now(), true),
      await repository.open(cafe.id, now()),
      await repository.change(cafe.id, [orderId], (order) => ({ ...order, reason: 'Seen' }), now()),
      await repository.change(cafe.id, [orderId], (order) => order, now()),
    ];
    expect(given[5]).toHaveLength(1);
    expect(JSON.stringify(given)).not.toContain('x-');
    expect(await stored()).toMatchObject([{ ...KEPT, reason: 'Seen' }]);
  });

  // In Postgres a bill is written once. The file is written whole each time.
  it.runIf(store === 'the JSON file')('is still on a bill and its money when something else is saved, and never leaves storage', async () => {
    const order = await placeCounterOrder(cafe.restaurant, cart(dishes('dosa'), { service: 'takeaway' }), now());
    const discount = { kind: 'percent', value: 10, reason: 'Friend' } as const;
    const bill = await takePayment(cafe.restaurant, { key: 'k', orderIds: [order.id], leftOutIds: [], seenTotalPaise: 12_000, discount, payments: [{ method: 'cash', paise: 10_800 }] }, true, now());
    const path = process.env.ORDERS_DATA_FILE ?? '';
    const money = async () => (({ bills, payments }) => ({ bills, payments }))(JSON.parse(await readFile(path, 'utf8')) as { bills: { bill: object }[]; payments: object[] });
    const { bills, payments } = await money();
    const later = {
      bills: bills.map((entry) => ({ ...entry, bill: { ...entry.bill, extra: 'x-bill', allowedBy: ROBOT, discount: { ...(entry.bill as typeof bill).discount, by: ROBOT, extra: 'x-discount' } } })),
      payments: payments.map((payment) => ({ ...payment, by: ROBOT, extra: 'x-money' })),
    };
    await writeFile(path, JSON.stringify({ ...(JSON.parse(await readFile(path, 'utf8')) as object), ...later }));
    await placeCounterOrder(cafe.restaurant, cart(dishes('chai'), { service: 'takeaway' }), now());
    expect(await money()).toEqual(later);
    expect(await storedBills(cafe.id)).toHaveLength(1);
    expect(JSON.stringify([await loadBill(cafe.restaurant, bill.id, true), await getOrdersRepository().bill(cafe.id, bill.id)])).not.toContain('x-');
  });
});
