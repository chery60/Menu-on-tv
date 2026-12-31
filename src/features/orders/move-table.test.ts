import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { generateToken } from '@/features/screens/tokens';
import { loadBill, takePayment } from './billing';
import { unpaidTabs } from './components/studio/order-groups';
import { offlineSaleSchema } from './offline-contract';
import { cancelWaiting } from './kitchen';
import { recordSale } from './offline-sales';
import { getOrderingRepository } from './ordering-repository';
import { getOrdersRepository } from './orders-store';
import type { Order } from './schema';
import { pausePlace, removeTable } from './settings';
import { loadOrderingSetup, loadOrdersToday, sendTestOrder } from './studio';
import { boardOf, cart, dishes, linesOf, openCafe, orderAt, pass, setClock, START, statusOf, tap, ticketOf, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

const { session } = vi.hoisted(() => ({ session: { token: null as string | null } }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: () => undefined }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '198.51.100.7', host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

const { moveToTableAction } = await import('@/app/studio/orders/actions');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('moving an order to another table, on %s (MT-103)', (store) => {
  let cafe: Cafe;
  const now = (): Date => new Date();

  interface Placed {
    readonly id: string;
    readonly number: number;
    readonly secret: string;
  }
  /** Tables are counted from 1, as staff say them. */
  const place = async (table: number, lines = 'dosa'): Promise<Placed> => {
    pass(1);
    const input = cart(dishes(...lines.split(', ')));
    const { number } = (await orderAt(cafe.tables[table - 1].link, input)).data;
    const { orderId } = ticketOf((await boardOf(cafe.kitchen)).data, number);
    return { id: orderId, number, secret: input.secret };
  };
  const ids = (orders: readonly Placed[]): string[] => orders.map(({ id }) => id);
  const move = (orders: readonly Placed[], from: number, to: number) => moveToTableAction({ orderIds: ids(orders), fromTableId: cafe.tables[from - 1].id, toTableId: cafe.tables[to - 1].id });
  const stored = async ({ id }: Placed): Promise<Order> => (await getOrdersRepository().byIds(cafe.id, [id], now()))[0];
  const tableOf = async (order: Placed) => (await stored(order)).table?.name;
  const tabs = async () => unpaidTabs(await loadOrdersToday(cafe.restaurant, now())).map(({ title, totalPaise, orders }) => [title, totalPaise, orders.map(({ number }) => number)]);
  const ticket = async ({ number }: Placed) => ticketOf((await boardOf(cafe.kitchen)).data, number);
  const pay = (orders: readonly Placed[], paise: number, leftOut: readonly Placed[] = []) =>
    takePayment(cafe.restaurant, { key: generateToken(), orderIds: ids(orders), leftOutIds: ids(leftOut), seenTotalPaise: paise, discount: null, payments: [{ method: 'cash', paise }] }, true, now());
  const bills = async () => (await getOrdersRepository().billDay(cafe.id, '2026-12-29')).bills;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    await openStorage(store);
    cafe = await openCafe();
    session.token = cafe.token;
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await closeStorage();
  });

  it('shows on Orders, the kitchen display and the guest’s page, and moving it back clears where it was', async () => {
    const order = await place(4);
    expect((await ticket(order)).firstTable).toBeUndefined();
    expect((await statusOf(order.secret)).data).not.toHaveProperty('moved');
    expect(await move([order], 4, 5)).toEqual({ status: 'ok', message: `Order ${order.number} is now at Table 5.` });
    expect(await ticket(order)).toMatchObject({ table: 'Table 5', firstTable: 'Table 4' });
    expect((await statusOf(order.secret)).data).toMatchObject({ table: 'Table 5', moved: true });
    expect(await tabs()).toEqual([['Table 5', 12_000, [order.number]]]);

    await move([order], 5, 6);
    expect(await ticket(order)).toMatchObject({ table: 'Table 6', firstTable: 'Table 4' });
    await move([order], 6, 4);
    expect(await ticket(order)).toMatchObject({ table: 'Table 4' });
    expect((await ticket(order)).firstTable).toBeUndefined();
    expect((await statusOf(order.secret)).data).not.toHaveProperty('moved');
  });

  it('says where it was while it waits to be carried, and not once it is served', async () => {
    const order = await place(4);
    await move([order], 4, 5);
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(await ticket(order)) });
    expect((await boardOf(cafe.kitchen)).data.ready).toMatchObject([{ table: 'Table 5', firstTable: 'Table 4' }]);
    await tap(cafe.kitchen, { type: 'complete', orderId: order.id });
    const [recent] = (await boardOf(cafe.kitchen)).data.recent;
    expect(recent).toMatchObject({ table: 'Table 5' });
    expect(recent.firstTable).toBeUndefined();
  });

  it('changes nothing else: its number, total, dishes, times, place in the queue and where it was ordered', async () => {
    const [first, second] = [await place(4), await place(3)];
    const before = await stored(first);
    pass(3);
    await move([first], 4, 5);
    expect(await stored(first)).toEqual({ ...before, table: { id: cafe.tables[4].id, name: 'Table 5' }, firstTable: before.table, updatedAt: now().toISOString() });
    expect((await boardOf(cafe.kitchen)).data.tickets.map(({ number }) => number)).toEqual([first.number, second.number]);
    const next = await place(4);
    expect(await tableOf(next)).toBe('Table 4');
  });

  it('takes all of a table’s rounds along, a served one too, onto one bill with the new table’s own', async () => {
    const waiting = await place(5, 'biryani');
    const rounds = [await place(4), await place(4, 'idli'), await place(4, 'chai')];
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(await ticket(rounds[0])) });
    await tap(cafe.kitchen, { type: 'complete', orderId: rounds[0].id });
    expect(await move(rounds, 4, 5)).toEqual({ status: 'ok', message: '3 orders are now at Table 5.' });
    const all = [waiting, ...rounds];
    expect(await tabs()).toEqual([['Table 5', 46_000, all.map(({ number }) => number)]]);
    const bill = await pay(all, 46_000);
    expect((await loadBill(cafe.restaurant, bill.id))?.bill).toMatchObject({ table: 'Table 5', totalPaise: 46_000, orderNumbers: all.map(({ number }) => number) });
  });

  it('takes only the one that was picked, and the table’s paid ones stay', async () => {
    const [paid, moving, staying] = [await place(4), await place(4), await place(4, 'idli')];
    await pay([paid], 12_000, [moving, staying]);
    await move([moving], 4, 5);
    expect(await tabs()).toEqual([['Table 5', 12_000, [moving.number]], ['Table 4', 6_000, [staying.number]]]);
    expect(await tableOf(paid)).toBe('Table 4');
  });

  it('refuses a paid, takeaway, cancelled, closed or test order, and moves none of the others with it', async () => {
    const other = await place(4);
    const paid = await place(4);
    await pay([paid], 12_000, [other]);
    expect(await move([other, paid], 4, 5)).toEqual({ status: 'error', message: `Order ${paid.number} is paid, so it stays at Table 4. Tell the kitchen where to take it.` });

    const cancelled = await place(4);
    await tap(cafe.kitchen, { type: 'cancel', orderId: cancelled.id, reason: 'Too busy' });
    expect(await move([other, cancelled], 4, 5)).toMatchObject({ status: 'error', message: expect.stringContaining('cancelled or closed') });

    await sendTestOrder(cafe.restaurant, now());
    const [test] = (await getOrdersRepository().open(cafe.id, now())).filter((order) => order.test);
    expect(await move([other, { ...test, secret: '' }], 4, 5)).toMatchObject({ status: 'error', message: expect.stringContaining('isn’t at a table') });

    const input = cart(dishes('chai'), { service: 'takeaway', pickupName: 'Asha' });
    const { number } = (await orderAt(cafe.reception, input)).data;
    const takeaway = { id: ticketOf((await boardOf(cafe.kitchen)).data, number).orderId, number, secret: input.secret };
    expect(await move([other, takeaway], 4, 5)).toMatchObject({ status: 'error' });
    expect(await tableOf(other)).toBe('Table 4');

    pass(6 * 60 + 1);
    expect(await move([other], 4, 5)).toMatchObject({ status: 'error', message: expect.stringContaining('cancelled or closed') });
  });

  it('refuses a payment for the old table once one of its orders has moved, and takes nothing', async () => {
    const [moving, staying] = [await place(4), await place(4, 'idli')];
    await move([moving], 4, 5);
    await expect(pay([moving, staying], 18_000)).rejects.toThrow('Check the new total');
    await expect(pay([staying, moving], 18_000)).rejects.toThrow('Check the new total');
    expect(await bills()).toEqual([]);
    await pay([staying], 6_000);
  });

  it('refuses a payment for the new table that doesn’t know of the order that came', async () => {
    const [there, moving] = [await place(5, 'biryani'), await place(4)];
    await move([moving], 4, 5);
    await expect(pay([there], 25_000)).rejects.toThrow(`Table 5 has another order, ${moving.number}`);
    await expect(pay([moving], 12_000)).rejects.toThrow(`Table 5 has another order, ${there.number}`);
    expect(await bills()).toEqual([]);
  });

  it('puts it at one table when two people move it at once, and the same move sent again is made once', async () => {
    const order = await place(4);
    const answers = await Promise.all([move([order], 4, 5), move([order], 4, 6)]);
    const table = await tableOf(order);
    expect(answers.map(({ status }) => status).sort()).toEqual(['error', 'ok']);
    expect(answers.find(({ status }) => status === 'ok')?.message).toContain(table);
    expect(answers.find(({ status }) => status === 'error')?.message).toBe(`Order ${order.number} is at ${table} now, so nothing was moved.`);
    const to = table === 'Table 5' ? 5 : 6;
    const saved = await stored(order);
    pass(1);
    expect(await move([order], 4, to)).toMatchObject({ status: 'ok' });
    expect(await stored(order)).toEqual(saved);
  });

  it('records a payment taken without internet for two orders, one moved meanwhile, on one bill', async () => {
    const orders = [await place(4), await place(4, 'idli')];
    await move([orders[1]], 4, 5);
    const sale = offlineSaleSchema.parse({ kind: 'payment', key: generateToken(), ref: 'KTP-2', at: now().toISOString(), orders: ids(orders).map((orderId) => ({ orderId })), seenTotalPaise: 18_000, discount: null, payments: [{ method: 'cash', paise: 18_000 }], told: true });
    await recordSale(cafe.restaurant, { sale, sentAt: now().toISOString() }, true, now());
    expect(await bills()).toMatchObject([{ totalPaise: 18_000, orderNumbers: orders.map(({ number }) => number) }]);
    expect(await tabs()).toEqual([]);
  });

  it('leaves it out when staff cancel the orders waiting from its old table, and out of their count', async () => {
    const [moved, waiting] = [await place(4), await place(4)];
    await move([moved], 4, 5);
    const { tables } = await loadOrderingSetup(cafe.restaurant, now());
    expect(tables[3].waiting).toBe(1);
    expect(await cancelWaiting(cafe.restaurant, cafe.tables[3].id, now(), { kind: 'person', id: 'u1', name: null })).toBe(1);
    expect(await Promise.all([moved, waiting].map(async (order) => (await stored(order)).state))).toEqual(['placed', 'cancelled']);

    await move([moved], 5, 4);
    expect(await cancelWaiting(cafe.restaurant, cafe.tables[3].id, now(), { kind: 'person', id: 'u1', name: null })).toBe(1);
  });

  it('allows a paused table, and one that was removed only to leave', async () => {
    const order = await place(4);
    const [, , , four, five, six] = cafe.tables;
    await getOrderingRepository().update(cafe.id, (ordering) => removeTable(removeTable(pausePlace(ordering, five.id, true), four.id), six.id));
    expect(await move([order], 4, 6)).toEqual({ status: 'error', message: 'That table isn’t there any more. Pick another one.' });
    expect(await move([order], 4, 5)).toMatchObject({ status: 'ok' });
  });

  it('is for this restaurant’s owners and staff only', async () => {
    const order = await place(4);
    const other = await openCafe();
    const from = cafe.tables[3].id;
    session.token = other.token;
    expect(await moveToTableAction({ orderIds: [order.id], fromTableId: from, toTableId: other.tables[4].id })).toMatchObject({ status: 'error' });
    session.token = null;
    expect(await move([order], 4, 5)).toMatchObject({ status: 'error' });
    expect((await tap(cafe.kitchen, { type: 'table', orderId: order.id, tableId: cafe.tables[4].id } as never)).status).toBe(422);
    expect(await tableOf(order)).toBe('Table 4');

    const accounts = getAccountsRepository();
    const phone = { channel: 'phone', value: `+9197${cafe.phone.slice(-8)}` } as const;
    await accounts.addPerson(cafe.id, phone, 'staff', now());
    const started = await accounts.startSignIn(phone, now());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, now());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
    expect(await move([order], 4, 5)).toMatchObject({ status: 'ok' });
    expect((await moveToTableAction({ orderIds: 'x' } as never)).status).toBe('error');
  });
});
