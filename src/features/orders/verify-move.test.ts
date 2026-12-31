import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { generateToken, hashSecret } from '@/features/screens/tokens';
import { loadBill } from './billing';
import type { BillingActions } from './billing-contract';
import type { CounterActions } from './counter-contract';
import { unpaidTabs } from './components/studio/order-groups';
import { getOrdersRepository } from './orders-store';
import { ticketRows } from './print/slip';
import { loadSales } from './sales-report';
import type { Order } from './schema';
import type { OrderingActions } from './setup-contract';
import { loadOrdersToday } from './studio';
import { boardOf, cart, dishes, linesOf, openCafe, orderAt, pass, setClock, START, statusOf, tap, ticketOf, type Cafe } from './verify-harness';
import { closeStorage, hasRealPostgres, openStorage, startPostgres, stopPostgres, storedOrders, STORES } from './verify-storage';

/** QA's checks of moving an order to another table (MT-103), through the actions, the kitchen's address and the guest's page, on both kinds of storage. The numbers are the PRD's. Prices: a dosa is ₹120, a chai ₹30, a biryani ₹250. */

const { session } = vi.hoisted(() => ({ session: { token: null as string | null } }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: () => undefined }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '198.51.100.7', host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined, after: () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

const actions: OrderingActions & CounterActions & BillingActions = await import('@/app/studio/orders/actions');
const { POST } = await import('@/app/api/studio/offline/route');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('moving an order to another table, on %s', (store) => {
  let cafe: Cafe;
  interface Placed { readonly id: string; readonly number: number; readonly secret: string; readonly paise: number }

  /** Tables are counted from 1, as staff say them. */
  const table = (n: number) => cafe.tables[n - 1];
  const place = async (n: number, ...wanted: string[]): Promise<Placed> => {
    pass(1);
    // A display that is on asks every few seconds; without one, guests can't order.
    await boardOf(cafe.kitchen);
    const input = cart(dishes(...(wanted.length ? wanted : ['dosa'])));
    const reply = await orderAt(table(n).link, input);
    if (reply.status !== 201) throw new Error(reply.text);
    const order = await getOrdersRepository().bySecret(hashSecret(input.secret), new Date());
    return { id: order?.id ?? '', number: reply.data.number, secret: input.secret, paise: input.seenTotalPaise };
  };
  const ids = (orders: readonly Placed[]): string[] => orders.map(({ id }) => id);
  const move = (orders: readonly Placed[], from: number, to: number) => actions.moveToTableAction({ orderIds: ids(orders), fromTableId: table(from).id, toTableId: table(to).id });
  const stored = async ({ id }: Pick<Placed, 'id'>): Promise<Order> => (await getOrdersRepository().byIds(cafe.id, [id], new Date()))[0];
  const at = async (order: Placed) => (await stored(order)).table?.name;
  const ticket = async ({ number }: Placed) => ticketOf((await boardOf(cafe.kitchen)).data, number);
  /** Each table's group on Orders: its name, what it has to pay and its orders. */
  const groups = async () => unpaidTabs(await loadOrdersToday(cafe.restaurant, new Date())).map(({ title, totalPaise, orders }) => [title, totalPaise, orders.map(({ number }) => number).toSorted((a, b) => a - b)]).toSorted();
  const pay = (orders: readonly Placed[], paise: number, leftOut: readonly Placed[] = []) => actions.takePaymentAction({ key: generateToken(), orderIds: ids(orders), leftOutIds: ids(leftOut), seenTotalPaise: paise, discount: null, payments: [{ method: 'cash', paise }] });
  const bills = async () => (await getOrdersRepository().billDay(cafe.id, '2026-12-29')).bills;
  const serve = async (order: Placed) => {
    const lineIds = linesOf(await ticket(order));
    await tap(cafe.kitchen, { type: 'start', lineIds });
    await tap(cafe.kitchen, { type: 'done', lineIds });
    await actions.moveOrderAction({ type: 'complete', orderId: order.id });
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    await openStorage(store);
    cafe = await openCafe();
    session.token = cafe.token;
  });
  afterEach(async () => {
    session.token = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    await closeStorage();
  });

  it('1: the guest, the kitchen and Orders all say Table 5, and the kitchen says it was Table 4', async () => {
    const order = await place(4);
    const state = await move([order], 4, 5);
    expect(state).toMatchObject({ status: 'ok', message: `Order ${order.number} is now at Table 5.` });
    expect((await statusOf(order.secret)).data.table).toBe('Table 5');
    expect(await ticket(order)).toMatchObject({ table: 'Table 5', firstTable: 'Table 4' });
    expect(await groups()).toEqual([['Table 5', 12_000, [order.number]]]);
  });

  it('2: three rounds, one served, move together and make one bill for Table 5 that adds up', async () => {
    const [one, two, three] = [await place(4, 'dosa'), await place(4, 'biryani'), await place(4, '2 chai')];
    await serve(one);
    expect(await move([one, two, three], 4, 5)).toMatchObject({ status: 'ok', message: '3 orders are now at Table 5.' });
    expect(await groups()).toEqual([['Table 5', 43_000, [one.number, two.number, three.number]]]);
    const paid = await pay([one, two, three], 43_000);
    expect(paid).toMatchObject({ status: 'ok' });
    const all = await bills();
    expect(all).toHaveLength(1);
    const bill = await loadBill(cafe.restaurant, all[0].id);
    expect(JSON.stringify(bill)).toContain('Table 5');
    expect(JSON.stringify(bill)).not.toContain('Table 4');
    expect(all[0].totalPaise).toBe(43_000);
  });

  it('3: only one leaves, and the other two stay at Table 4 with their own total', async () => {
    const [one, two, three] = [await place(4, 'dosa'), await place(4, 'biryani'), await place(4, 'chai')];
    expect(await move([two], 4, 5)).toMatchObject({ status: 'ok' });
    expect(await groups()).toEqual([['Table 4', 15_000, [one.number, three.number]], ['Table 5', 25_000, [two.number]]]);
  });

  it('4: a table that already owes money becomes one group with both', async () => {
    const waiting = await place(5, 'biryani', '2 chai');
    const order = await place(4, 'dosa');
    await move([order], 4, 5);
    expect(await groups()).toEqual([['Table 5', waiting.paise + 12_000, [waiting.number, order.number]]]);
  });

  it('5: a paid, takeaway, cancelled, closed or test order stays, even by the action, and nothing beside it moves', async () => {
    const refused = async (order: Placed, why: string) => {
      const beside = await place(4, 'chai');
      const before = await storedOrders();
      const state = await move([beside, order], 4, 5);
      expect(state.status, why).toBe('error');
      expect(state.message, why).toBeTruthy();
      expect(await storedOrders(), why).toEqual(before);
      await actions.moveOrderAction({ type: 'cancel', orderId: beside.id, reason: 'Changed their mind' });
    };
    const paid = await place(4);
    await pay([paid], 12_000);
    await refused(paid, 'paid');
    expect((await move([paid], 4, 5)).message).toBe(`Order ${paid.number} is paid, so it stays at Table 4. Tell the kitchen where to take it.`);

    const { sent } = await actions.placeCounterOrderAction(cart(dishes('dosa'), { service: 'takeaway' }));
    await refused({ id: sent?.orderId ?? '', number: sent?.number ?? 0, secret: '', paise: 0 }, 'takeaway');

    const cancelled = await place(4);
    expect(await actions.moveOrderAction({ type: 'cancel', orderId: cancelled.id, reason: 'Changed their mind' })).toMatchObject({ status: 'ok' });
    await refused(cancelled, 'cancelled');

    expect(await actions.sendTestOrderAction()).toMatchObject({ status: 'ok' });
    const test = (await boardOf(cafe.kitchen)).data.tickets.find((one) => one.test);
    expect(test, 'the test order is on the board').toBeTruthy();
    await refused({ id: test?.orderId ?? '', number: 0, secret: '', paise: 0 }, 'test');

    const old = await place(4);
    pass(7 * 60);
    await refused(old, 'closed after six hours');
  });

  it.each([['the table it left', 4], ['the table it went to', 5]] as const)('6: a payment sheet open for %s takes nothing, and the new total shows', async (_name, sheetFor) => {
    const [one, two] = [await place(4, 'dosa'), await place(4, 'biryani')];
    const other = await place(5, 'chai');
    const open = sheetFor === 4 ? { orders: [one, two], paise: 37_000 } : { orders: [other], paise: 3_000 };
    await move([one], 4, 5);
    expect((await pay(open.orders, open.paise)).status).not.toBe('ok');
    expect(await bills()).toEqual([]);
    expect(await groups()).toEqual([['Table 4', 25_000, [two.number]], ['Table 5', 15_000, [one.number, other.number]]]);
    // With the new total it goes through.
    expect(await (sheetFor === 4 ? pay([two], 25_000) : pay([one, other], 15_000))).toMatchObject({ status: 'ok' });
  });

  it('7: two people move it to different tables at once: one table, and one of them is told', async () => {
    for (let round = 0; round < (hasRealPostgres ? 10 : 3); round += 1) {
      // From another table each time: guests can't have many orders waiting at one.
      const from = [1, 2, 3, 4, 7, 8, 9, 10, 11, 12][round];
      const [order, beside] = [await place(from), await place(from, 'chai')];
      const said = await Promise.all([move([order, beside], from, 5), move([order], from, 6)]);
      expect(said.map(({ status }) => status).toSorted()).toEqual(['error', 'ok']);
      const won = said[0].status === 'ok' ? 'Table 5' : 'Table 6';
      expect(await at(order)).toBe(won);
      expect((await statusOf(order.secret)).data.table).toBe(won);
      expect((await ticket(order)).table).toBe(won);
      // All or none: the other round only went if both did.
      expect(await at(beside)).toBe(won === 'Table 5' ? 'Table 5' : `Table ${from}`);
    }
  });

  it('6 and 7: a move and a payment at once never leave a paid order at a table its bill doesn’t name', async () => {
    for (let round = 0; round < (hasRealPostgres ? 10 : 3); round += 1) {
      const from = [1, 2, 3, 4, 7, 8, 9, 10, 11, 12][round];
      const order = await place(from);
      const [moved, paid] = await Promise.all([move([order], from, 5), pay([order], 12_000)]);
      const end = await stored(order);
      expect(end.table?.name).toBe(moved.status === 'ok' ? 'Table 5' : `Table ${from}`);
      const [last] = (await bills()).toSorted((a, b) => b.number - a.number);
      if (paid.status === 'ok') expect(JSON.stringify(await loadBill(cafe.restaurant, last.id))).toContain(end.table?.name);
      else await pay([order], 12_000);
    }
  });

  it('8: its number, total, dishes, place in the queue and where Sales says it was ordered stay', async () => {
    const [before, order, after] = [await place(3), await place(4, '2 biryani: no onion'), await place(6)];
    const was = await stored(order);
    const queue = async () => (await boardOf(cafe.kitchen)).data.tickets.map(({ number }) => number);
    const line = await queue();
    await move([order], 4, 5);
    expect(await queue()).toEqual(line);
    expect(line).toEqual([before.number, order.number, after.number]);
    const now = await stored(order);
    // Only the table, where it was first, and when it was last changed may differ.
    const differs = Object.keys({ ...was, ...now }).filter((key) => JSON.stringify(was[key as keyof Order]) !== JSON.stringify(now[key as keyof Order]));
    expect(differs.filter((key) => !['table', 'firstTable', 'movedAt', 'updatedAt', 'revision'].includes(key))).toEqual([]);
    await pay([order], 50_000);
    const sales = await loadSales({ restaurant: cafe.restaurant, role: 'owner' } as Parameters<typeof loadSales>[0], { by: 'day', on: '2026-12-29' }, new Date());
    expect(JSON.stringify(sales)).toContain('"source":"table"');
  });

  it('9: Table 4’s card still orders for Table 4', async () => {
    await move([await place(4)], 4, 5);
    const next = await place(4);
    expect(await at(next)).toBe('Table 4');
    expect(await ticket(next)).not.toHaveProperty('firstTable', 'Table 4');
  });

  it('10: the ticket printed again says Table 5, and not Table 4', async () => {
    const order = await place(4);
    await move([order], 4, 5);
    const moved = await ticket(order);
    const slip = JSON.stringify(ticketRows(moved, moved.lines, { again: true }));
    expect(slip).toContain('Table 5');
    expect(slip).not.toContain('Table 4');
  });

  it('11: a payment taken in a cut for two orders, one moved meanwhile, is one bill', async () => {
    const [one, two] = [await place(4, 'dosa'), await place(4, 'biryani')];
    const sale = { kind: 'payment', key: generateToken(), ref: 'KTP-1', at: new Date().toISOString(), orders: [{ orderId: one.id }, { orderId: two.id }], seenTotalPaise: 37_000, discount: null, payments: [{ method: 'cash', paise: 37_000 }], told: true };
    pass(1);
    expect(await move([two], 4, 5)).toMatchObject({ status: 'ok' });
    pass(3);
    for (let again = 0; again < 2; again += 1) {
      const response = await POST(new Request('http://localhost:3000/api/studio/offline', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ version: 1, restaurantId: cafe.id, sentAt: new Date().toISOString(), sale }) }));
      expect(response.status, await response.clone().text()).toBe(200);
    }
    const all = await bills();
    expect(all.map(({ totalPaise }) => totalPaise)).toEqual([37_000]);
    expect(await groups()).toEqual([]);
    // And neither can be moved now.
    expect((await move([two], 5, 6)).status).toBe('error');
  });

  it('12: back at Table 4, nothing says it was moved', async () => {
    const order = await place(4);
    await move([order], 4, 5);
    await move([order], 5, 4);
    expect(await ticket(order)).toMatchObject({ table: 'Table 4' });
    expect((await ticket(order)).firstTable).toBeUndefined();
    expect((await statusOf(order.secret)).text).not.toMatch(/moved/);
  });

  it('13: a display’s link, a guest and another restaurant’s owner can’t move it', async () => {
    const order = await place(4);
    const before = await storedOrders();
    const wanted = { orderIds: [order.id], fromTableId: table(4).id, toTableId: table(5).id };
    expect((await tap(cafe.kitchen, { type: 'table', ...wanted } as unknown as Parameters<typeof tap>[1])).status).toBeGreaterThanOrEqual(400);
    session.token = null;
    await expect(actions.moveToTableAction(wanted).then((state) => state.status)).resolves.toBe('error').catch((error: unknown) => expect(String(error)).toMatch(/NEXT_REDIRECT|sign/i));
    const theirs = await openCafe();
    session.token = theirs.token;
    expect((await actions.moveToTableAction(wanted)).status).toBe('error');
    expect((await actions.moveToTableAction({ ...wanted, fromTableId: theirs.tables[3].id, toTableId: theirs.tables[4].id })).status).toBe('error');
    session.token = cafe.token;
    // Nor to a table of theirs.
    expect((await actions.moveToTableAction({ ...wanted, toTableId: theirs.tables[4].id })).status).toBe('error');
    expect(await storedOrders()).toEqual(before);
  });

  it('staff can move one', async () => {
    const order = await place(4);
    const accounts = getAccountsRepository();
    const phone = '+919811111111';
    await accounts.addPerson(cafe.id, { channel: 'phone', value: phone }, 'staff', new Date());
    const started = await accounts.startSignIn({ channel: 'phone', value: phone }, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    const signedIn = await accounts.verifySignIn(started.challengeId, started.code, new Date());
    if (signedIn.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = signedIn.token;
    expect(await move([order], 4, 5)).toMatchObject({ status: 'ok' });
  });

  it('a paused table can be picked, a removed one can’t, and an order left on a removed one can leave it', async () => {
    const order = await place(4);
    await actions.pausePlaceAction(table(5).id, true);
    expect(await move([order], 4, 5)).toMatchObject({ status: 'ok' });
    expect(await actions.removeTableAction(table(6).id)).toMatchObject({ status: 'ok' });
    expect((await move([order], 5, 6)).status).toBe('error');
    expect(await at(order)).toBe('Table 5');
    await actions.removeTableAction(table(5).id);
    expect(await move([order], 5, 7)).toMatchObject({ status: 'ok' });
    expect(await at(order)).toBe('Table 7');
  });

  it('Cancel waiting orders at a table leaves out one moved away from it, and one moved to it', async () => {
    const [gone, stays, came] = [await place(4), await place(4), await place(3)];
    await move([gone], 4, 5);
    await move([came], 3, 4);
    await actions.cancelWaitingAction(table(4).id);
    expect((await stored(gone)).state).toBe('placed');
    expect((await stored(stays)).state).toBe('cancelled');
    expect((await stored(came)).state).toBe('placed');
  });

  it.each([
    ['no orders', { orderIds: [] }],
    ['an order that isn’t', { orderIds: ['nope'] }],
    ['a table that isn’t', { toTableId: 'nope' }],
    ['the wrong table it left', { fromTableId: 'six' }],
    ['not even a list', { orderIds: 7 }],
  ])('refuses %s, and changes nothing', async (_name, change) => {
    const order = await place(4);
    const before = await storedOrders();
    const named = Object.fromEntries(Object.entries(change).map(([key, value]) => [key, value === 'six' ? table(6).id : value]));
    const state = await actions.moveToTableAction({ orderIds: [order.id], fromTableId: table(4).id, toTableId: table(5).id, ...named } as unknown as Parameters<typeof actions.moveToTableAction>[0]);
    expect(state.status).toBe('error');
    expect(await storedOrders()).toEqual(before);
  });
});
