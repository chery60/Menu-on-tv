import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { generateToken, hashSecret } from '@/features/screens/tokens';
import type { BillingActions } from './billing-contract';
import { unpaidTabs } from './components/studio/order-groups';
import type { CounterActions } from './counter-contract';
import { offlineSnapshotSchema, SERVER_TIME_HEADER, type OfflineSnapshot, type SaleRefusal, type SentOrder, type SentPayment } from './offline-contract';
import { loadBills } from './billing';
import { getOrdersRepository } from './orders-store';
import { billRows } from './print/slip';
import type { Order } from './schema';
import type { OrderingActions } from './setup-contract';
import { loadOrdersToday } from './studio';
import { boardOf, cancelOf, cart, changeOrdering, dishes, editMenu, linesOf, MINUTE, openCafe, pass, placed, PRICES, setClock, setPrice, START, statusOf, tap, ticketOf, type Cafe } from './verify-harness';
import { breakStorage, closeStorage, openStorage, startPostgres, stopPostgres, storedOrders, STORES } from './verify-storage';

/**
 * QA's checks of what the kitchen gets, what is refused and what a device is told for selling without internet (MT-115, slice 1),
 * through the real route, on both kinds of storage. Numbers in brackets are lines of the PRD's "How we'll know it works";
 * "Back" is "What happens when the internet is back". The money is in `verify-offline.test.ts`.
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
const { GET, POST } = await import('@/app/api/studio/offline/route');
const actions: OrderingActions & CounterActions & BillingActions = await import('@/app/studio/orders/actions');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

/** A time in Bengaluru in December 2026. */
const ist = (day: number, time: string): number => Date.parse(`2026-12-${day}T${time}:00+05:30`);
const HOUR = 60 * MINUTE;
const iso = (time: number): string => new Date(time).toISOString();
const NAMES: Readonly<Record<string, readonly [string, string]>> = { dosa: ['mains', 'Masala dosa'], chai: ['drinks', 'Chai'] };

let slips = 0;
const ref = (): string => `KTP-${(slips += 1)}`;
const sold = (...wanted: string[]) => dishes(...wanted).map(({ itemId, size, quantity, note }) => ({ itemId, categoryId: NAMES[itemId][0], name: NAMES[itemId][1], nameHi: '', diet: 'veg', size, quantity, note, paise: PRICES[itemId] }));
type Line = ReturnType<typeof sold>[number];
const taking = (lines: readonly Line[], at: number, change: object = {}) => ({ kind: 'order', secret: generateToken(), ref: ref(), at: iso(at), service: 'takeaway', table: null, pickupName: '', lines, totalPaise: lines.reduce((total, line) => total + line.paise * line.quantity, 0), told: false, ...change });
const paying = (orders: readonly object[], total: number, at: number, change: object = {}) => ({ kind: 'payment', key: generateToken(), ref: ref(), at: iso(at), orders, seenTotalPaise: total, discount: null, payments: [{ method: 'cash', paise: total }], told: true, ...change });
const FROM_PAGE = { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' };
/** A number on its own, not inside an id: a random id can hold any three digits. */
const alone = (value: number): RegExp => new RegExp(`(?<![\\w-])${value}(?![\\w-])`);
/** What the payments column can hold: ₹2,14,74,836.47, the most one order or bill can come to. */
const MOST = 2_147_483_647;
const isClientError = (status: number): boolean => status >= 400 && status < 500;

interface Answer<T> { readonly status: number; readonly data: T; readonly error: string; readonly refusal?: SaleRefusal; readonly text: string; readonly headers: Headers }
const answered = async <T>(response: Response): Promise<Answer<T>> => {
  const text = await response.text();
  return { ...(JSON.parse(text || '{}') as { data: T; error: string; refusal?: SaleRefusal }), status: response.status, text, headers: response.headers };
};
const post = async (body: unknown, headers: Record<string, string> = FROM_PAGE): Promise<Answer<SentOrder & SentPayment>> =>
  answered(await POST(new Request('http://localhost:3000/api/studio/offline', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })));
const snapshot = async (etag?: string): Promise<Answer<OfflineSnapshot>> => answered(await GET(new Request('http://localhost:3000/api/studio/offline', { headers: etag ? { 'if-none-match': etag } : {} })));

describe.each(STORES)('selling without internet, on %s', (store) => {
  let cafe: Cafe;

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

  const body = (sale: object, change: object = {}) => ({ version: 1, restaurantId: cafe.id, sentAt: iso(Date.now()), sale, ...change });
  const send = (sale: object, off = 0) => post(body(sale, { sentAt: iso(Date.now() + off) }));
  /** Sends one that must be recorded. */
  const record = async (sale: object, off = 0): Promise<SentOrder & SentPayment> => {
    const reply = await send(sale, off);
    if (reply.status !== 200) throw new Error(`Not recorded: ${reply.status} ${reply.text}`);
    return reply.data;
  };
  const saved = async (secret: string): Promise<Order> => {
    const order = await getOrdersRepository().bySecret(hashSecret(secret), new Date());
    if (!order) throw new Error('No such order.');
    return order;
  };
  const board = async () => (await boardOf(cafe.kitchen)).data;
  /** The order numbers a cook sees to make. */
  const ringing = async () => (await board()).tickets.map((ticket) => ticket.number);
  const rows = async () => {
    const { open, done } = await loadOrdersToday(cafe.restaurant, new Date());
    return [...open, ...done];
  };
  const toPay = async () => unpaidTabs(await loadOrdersToday(cafe.restaurant, new Date())).flatMap((tab) => tab.orders.map((order) => order.number));
  const books = async (of: Cafe = cafe): Promise<string> => JSON.stringify([(await storedOrders()).filter((order) => JSON.stringify(order).includes(of.id)), await Promise.all(Array.from({ length: 13 }, (_, index) => getOrdersRepository().billDay(of.id, `2026-12-${19 + index}`)))]);
  const live = async (secret = generateToken(), tableId: string | null = null) => {
    const { sent } = await actions.placeCounterOrderAction(cart(dishes('dosa'), { service: tableId ? 'dine-in' : 'takeaway', tableId, secret }));
    if (!sent) throw new Error('The live page could not take the order.');
    return { ...sent, secret };
  };
  const start = async (number: number) => tap(cafe.kitchen, { type: 'start', lineIds: linesOf(ticketOf(await board(), number)) });
  const signIn = async (value: string): Promise<void> => {
    const accounts = getAccountsRepository();
    const started = await accounts.startSignIn({ channel: 'phone', value }, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, new Date());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
  };
  const asStaff = async (): Promise<void> => {
    await getAccountsRepository().addPerson(cafe.id, { channel: 'phone', value: '+919811111111' }, 'staff', new Date());
    await signIn('+919811111111');
  };

  describe('an order the kitchen wasn’t told about (14)', () => {
    it.each([['minutes', 5], ['1 hour 59 minutes', 119]])('sent within %s, it rings as new, with its reference on the display', async (_name, minutes) => {
      const order = taking(sold('2 dosa: less spicy'), START);
      pass(minutes);
      const { number, servedUntold } = await record(order);
      expect(servedUntold).toBe(false);
      expect(ticketOf(await board(), number)).toMatchObject({ ref: order.ref, cooking: false, lines: [{ name: 'Masala dosa', quantity: 2, note: 'less spicy' }] });
      expect(await toPay()).toEqual([number]);
    });

    it('sent over 2 hours later, it doesn’t ring, the answer says which it was, each time it is sent, and it is still to pay', async () => {
      const order = taking(sold('dosa'), START);
      pass(121);
      const sent = await record(order);
      expect(sent.servedUntold).toBe(true);
      expect(await ringing()).toEqual([]);
      expect(await record(order)).toEqual(sent);
      expect(await toPay()).toEqual([sent.number]);
    });

    it('that rang, then is sent again after 2 hours because the reply was lost, stays as it is (6)', async () => {
      const order = taking(sold('dosa'), START);
      pass(110);
      const sent = await record(order);
      pass(20);
      expect(await record(order)).toEqual(sent);
      expect(await ringing()).toEqual([sent.number]);
    });

    it.each([['3 hours fast', 3 * HOUR], ['3 hours slow', -3 * HOUR]])('rings when sent within minutes with the device’s clock %s (19)', async (_name, off) => {
      const order = taking(sold('dosa'), START + off);
      pass(5);
      const { number } = await record(order, off);
      expect(await ringing()).toEqual([number]);
    });

    it('sold at 3:55 am and sent at 4:10, it rings (13, 14)', async () => {
      const order = taking(sold('dosa'), ist(30, '03:55'));
      setClock(ist(30, '04:10'));
      const { number } = await record(order);
      expect(await ringing()).toEqual([number]);
      const ticket = ticketOf(await board(), number);
      await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticket) });
      await tap(cafe.kitchen, { type: 'complete', orderId: ticket.orderId });
      expect(await loadOrdersToday(cafe.restaurant, new Date())).toMatchObject({ completedCount: 0, completedPaise: 0 });
    });

    it('goes in with Pay first on, ordering off and the table gone: staff were there (ADR-014, as it was sold)', async () => {
      const [{ id, name }] = cafe.tables;
      await changeOrdering(cafe, (ordering) => ({ ...ordering, payFirst: true, mode: 'off', maxWaiting: 5, tables: ordering.tables.slice(1) }));
      const numbers = [];
      for (let count = 0; count < 7; count += 1) numbers.push((await record(taking(sold('dosa'), START, { service: 'dine-in', table: { id, name } }))).number);
      expect((await ringing()).sort()).toEqual(numbers);
      expect((await rows()).every((row) => row.table === 'Table 1' && !row.awaitingPayment)).toBe(true);
    });
  });

  it('shows its reference among the orders that are ready, too (Back, The number comes now)', async () => {
    const order = taking(sold('dosa'), START);
    const { number } = await record(order);
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticketOf(await board(), number)) });
    expect((await board()).ready).toMatchObject([{ number, ref: order.ref }]);
  });

  describe('an order the kitchen was told about (14)', () => {
    it.each([['minutes', 5], ['3 hours', 180]])('never rings when sent within %s, and is still to pay', async (_name, minutes) => {
      const order = taking(sold('dosa'), START, { told: true });
      pass(minutes);
      const { number, servedUntold } = await record(order);
      expect(servedUntold).toBe(false);
      expect(await board()).toMatchObject({ tickets: [], ready: [], awaitingPayment: [] });
      expect((await rows())[0]).toMatchObject({ number, state: 'completed' });
      expect(await toPay()).toEqual([number]);
    });
  });

  describe('an order the kitchen already has on its display (Back, The kitchen)', () => {
    it('arrives as served when staff told the kitchen and nobody has started it', async () => {
      const { secret, number } = await live();
      const sent = await record(taking(sold('dosa'), START, { secret, told: true }));
      expect(sent).toMatchObject({ number, servedUntold: false });
      expect(await ringing()).toEqual([]);
      expect((await saved(secret)).state).toBe('completed');
      expect(await toPay()).toEqual([number]);
    });

    it.each([['told', true], ['not told', false]])('stays as it is once a cook has started it, %s', async (_name, told) => {
      const { secret, number } = await live();
      await start(number);
      await record(taking(sold('dosa'), START, { secret, told }));
      expect((await saved(secret)).state).toBe('preparing');
      expect(ticketOf(await board(), number).cooking).toBe(true);
    });

    // Finding (31 Dec 2026): its ticket, its bill and the page called it KTP-1, but only our number is anywhere once it is sent.
    it.fails.each([
      ['waiting, not told', false, false],
      ['started, not told', true, false],
      ['started, told', true, true],
    ])('has the reference that is on paper beside its number, in Orders and on the display (6; Back, The number comes now): %s', async (_name, started, told) => {
      const { secret, number } = await live();
      if (started) await start(number);
      const sale = taking(sold('dosa'), START, { secret, told });
      await record(sale);
      expect((await rows())[0]).toMatchObject({ number, offline: { ref: sale.ref } });
      expect(ticketOf(await board(), number)).toMatchObject({ ref: sale.ref });
    });

    it('stays Ready when it is ready', async () => {
      const { secret, number } = await live();
      await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticketOf(await board(), number)) });
      await record(taking(sold('dosa'), START, { secret, told: true }));
      expect((await saved(secret)).state).toBe('ready');
    });

    it('stays waiting when nobody told the kitchen, even if it is sent 3 hours later', async () => {
      const { secret, number } = await live();
      pass(180);
      const { servedUntold } = await record(taking(sold('dosa'), START, { secret }));
      expect(servedUntold).toBe(false);
      expect(await ringing()).toEqual([number]);
    });

    it.each([['ordinary', false, 420], ['Pay first', true, 30]])('arrives as served, and is still to pay, when staff told the kitchen and it closed by itself before we heard (%s)', async (_name, payFirst, minutes) => {
      await changeOrdering(cafe, { payFirst });
      const { secret, number } = await live();
      pass(minutes);
      expect((await saved(secret)).state).toBe('closed');
      await record(taking(sold('dosa'), START, { secret, told: true }));
      expect((await saved(secret)).state).toBe('completed');
      expect(await ringing()).toEqual([]);
      expect(await toPay()).toEqual([number]);
    });

    it('stays paid and stays there when the device then says it was cancelled', async () => {
      const { secret, number, orderId } = await live();
      await record(paying([{ orderId }], 12_000, START));
      await send(taking(sold('dosa'), START, { secret, cancelled: true }));
      expect((await rows())[0]).toMatchObject({ number, paid: true, state: 'placed' });
    });
  });

  describe('an order the live page saved, whose reply was lost (6; ADR-014, as it was sold and told or not)', () => {
    /** Taken on the live page, then found again by its secret. */
    const lost = async (payFirst: boolean) => {
      await changeOrdering(cafe, { payFirst });
      return live();
    };
    const again = (secret: string, change: object = {}) => taking(sold('dosa'), START, { secret, ...change });
    const answer = async () => ({ rings: await ringing(), pays: await toPay(), row: (await rows())[0] });

    it.each([
      ['waiting for payment', true, 5, false],
      ['closed by the clock', true, 30, false],
      ['closed by the clock and saved as closed', true, 30, true],
      ['closed just inside 2 hours', true, 119, true],
    ])('Pay first, %s: not told, it rings, is to pay, has its reference and is asked for no payment first; sent again, nothing changes', async (_name, payFirst, minutes, swept) => {
      const { secret, number } = await lost(payFirst);
      pass(minutes);
      if (swept) await getOrdersRepository().sweep(new Date());
      const sale = again(secret);
      const sent = await record(sale);
      expect(sent).toMatchObject({ number, servedUntold: false });
      expect(await answer()).toMatchObject({ rings: [number], pays: [number], row: { awaitingPayment: false, offline: { ref: sale.ref }, reason: null } });
      const before = await books();
      pass(20);
      expect(await record(sale)).toEqual(sent);
      expect(await books()).toBe(before);
    });

    it.each([
      ['Pay first, over 2 hours', true, 121],
      ['ordinary, closed after 6 hours', false, 400],
    ])('%s: not told, it arrives as served, the answer says so each time, and it is to pay', async (_name, payFirst, minutes) => {
      const { secret, number } = await lost(payFirst);
      pass(minutes);
      const sale = again(secret);
      const sent = await record(sale);
      expect(sent).toMatchObject({ number, servedUntold: true });
      expect(await answer()).toMatchObject({ rings: [], pays: [number], row: { state: 'completed', offline: { ref: sale.ref } } });
      expect(await record(sale)).toEqual(sent);
      await record(paying([{ secret }], 12_000, START + 10 * MINUTE));
      expect(await answer()).toMatchObject({ rings: [], pays: [], row: { paid: true, refundDue: false } });
    });

    it.each([['Pay first', true], ['ordinary', false]])('an evening’s, %s, sent the next morning is to pay, and isn’t one of today’s sales', async (_name, payFirst) => {
      setClock(ist(29, '21:00'));
      const { secret, number } = await lost(payFirst);
      setClock(ist(30, '09:00'));
      expect(await record(taking(sold('dosa'), ist(29, '21:00'), { secret }))).toMatchObject({ number, servedUntold: true });
      expect(await toPay()).toEqual([number]);
      expect((await saved(secret)).businessDay).toBe('2026-12-29');
      expect(await loadOrdersToday(cafe.restaurant, new Date())).toMatchObject({ completedCount: 0, completedPaise: 0 });
    });

    it('sent four times at the same moment, once it has closed, rings once and gives one answer', async () => {
      const { secret, number } = await lost(true);
      pass(30);
      const sale = again(secret);
      const replies = await Promise.all([1, 2, 3, 4].map(() => record(sale)));
      expect(new Set(replies.map((reply) => JSON.stringify(reply))).size).toBe(1);
      expect(await ringing()).toEqual([number]);
      expect(await storedOrders()).toHaveLength(1);
    });

    it('sent at the same moment as a payment for it from another device: it is paid once and still rings', async () => {
      const { secret, number, orderId } = await lost(true);
      pass(30);
      await Promise.all([record(again(secret)), record(paying([{ orderId }], 12_000, START + 20 * MINUTE, { told: false }))]);
      expect(await answer()).toMatchObject({ rings: [number], pays: [], row: { paid: true, refundDue: false } });
      expect((await getOrdersRepository().billDay(cafe.id, '2026-12-29')).bills).toHaveLength(1);
    });

    it('then paid by the device: no order in the payment waited for payment, so `told: true` says nothing about it, and it keeps ringing, however often it is sent', async () => {
      const { secret, number } = await lost(true);
      pass(30);
      await record(again(secret));
      const payment = paying([{ secret }], 12_000, START + 10 * MINUTE);
      const sent = await record(payment);
      expect(await ringing()).toEqual([number]);
      expect(await record(payment)).toEqual(sent);
      expect(await ringing()).toEqual([number]);
    });

    it('doesn’t bring another guest’s unpaid Pay first order at the same table to the kitchen, or into what was ordered', async () => {
      await changeOrdering(cafe, { payFirst: true });
      const guest = await placed(cafe.tables[0].link, cart(dishes('2 dosa')));
      const { sent } = await actions.placeCounterOrderAction(cart(dishes('dosa'), { tableId: cafe.tables[0].id, secret: 'A'.repeat(43) }));
      pass(5);
      await record(taking(sold('dosa'), START, { secret: 'A'.repeat(43), service: 'dine-in', table: { id: cafe.tables[0].id, name: 'Table 1' } }));
      expect(await ringing()).toEqual([sent?.number]);
      expect((await board()).awaitingPayment.map((order) => order.number)).toEqual([guest.number]);
      expect((await saved(guest.secret))).toMatchObject({ payFirst: true, totalPaise: 24_000 });
      await record(paying([{ secret: 'A'.repeat(43) }], 12_000, START + MINUTE));
      expect((await board()).awaitingPayment.map((order) => order.number)).toEqual([guest.number]);
    });

    it('cancelled by staff meanwhile stays cancelled, told or not', async () => {
      const { secret, orderId } = await lost(true);
      await actions.moveOrderAction({ type: 'cancel', orderId, reason: 'Too busy' });
      for (const told of [false, true]) await record(again(secret, { told }));
      expect(await answer()).toMatchObject({ rings: [], pays: [], row: { state: 'cancelled' } });
    });

    it('paid on the live page meanwhile stays paid, and rings once', async () => {
      const { secret, orderId, number } = await lost(true);
      await actions.takePaymentAction({ key: 'live', orderIds: [orderId], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] });
      pass(30);
      await record(again(secret));
      expect(await answer()).toMatchObject({ rings: [number], pays: [], row: { paid: true, refundDue: false } });
    });

    it('changed on another device meanwhile keeps the change: the dish added, and the dish the kitchen ran out of', async () => {
      const { secret, orderId, number } = await lost(false);
      await actions.changeOrderAction({ orderId, key: 'more', add: dishes('chai'), remove: [], seenTotalPaise: 15_000 });
      await tap(cafe.kitchen, { type: 'unavailable', lineId: ticketOf(await board(), number).lines[0].id });
      for (const told of [false, true, false]) await record(again(secret, { told }));
      expect((await rows())[0]).toMatchObject({ number, totalPaise: 3_000, state: 'completed' });
    });

    it('told between two tries leaves the display; told and then sent as not told doesn’t come back', async () => {
      const { secret, number } = await lost(true);
      pass(30);
      await record(again(secret));
      expect(await ringing()).toEqual([number]);
      expect(await record(again(secret, { told: true }))).toMatchObject({ servedUntold: false });
      expect(await ringing()).toEqual([]);
      expect(await record(again(secret))).toMatchObject({ servedUntold: false });
      expect(await answer()).toMatchObject({ rings: [], pays: [number] });
    });

    it('brought back or cancelled by staff after it arrived stays that way when it is sent again', async () => {
      const { secret, orderId } = await lost(true);
      const sale = again(secret, { told: true });
      await record(sale);
      await actions.moveOrderAction({ type: 'reopen', orderId });
      expect((await saved(secret)).state).toBe('ready');
      await record(sale);
      expect((await saved(secret)).state).toBe('ready');
      await actions.moveOrderAction({ type: 'cancel', orderId, reason: 'Spilled' });
      await record(sale);
      expect((await saved(secret)).state).toBe('cancelled');
    });
  });

  describe('an order the live page saved, whose reply was lost, so it is on the device and in what we told it (6, 10)', () => {
    const TABLE = () => ({ id: cafe.tables[0].id, name: 'Table 1' });
    /** Two rounds at Table 1: one from before the cut, and one the device has kept too. */
    const two = async () => {
      const round = await placed(cafe.tables[0].link, cart(dishes('chai')));
      const lost = await live(undefined, cafe.tables[0].id);
      const { unpaid } = (await snapshot()).data;
      const [first, second] = unpaid;
      expect([unpaid.length, second.secretHash, second.orderId]).toEqual([2, hashSecret(lost.secret), lost.orderId]);
      return { round, lost, first, sale: taking(sold('dosa'), START, { secret: lost.secret, service: 'dine-in', table: TABLE() }) };
    };
    const once = async (numbers: readonly number[]) => {
      const { bills, takings } = await loadBills(cafe.restaurant, '2026-12-29', new Date());
      expect(await storedOrders()).toHaveLength(2);
      expect(bills.map((bill) => [[...bill.orderNumbers].sort(), bill.totalPaise])).toEqual([[numbers, 15_000]]);
      expect(takings).toMatchObject({ takenPaise: 15_000, refundedPaise: 0 });
      expect(await toPay()).toEqual([]);
      expect((await rows()).map((row) => [row.paid, row.refundDue])).toEqual([[true, false], [true, false]]);
      expect((await snapshot()).data.unpaid).toEqual([]);
    };

    it.each([
      ['by its secret', 'after', true],
      ['by our id', 'after', false],
      ['by its secret', 'before', true],
      ['by our id', 'before', false],
      ['by its secret', 'at the same moment as', true],
      ['by our id', 'at the same moment as', false],
    ])('paid %s, %s it is sent again: one order, one bill, both rounds', async (_name, when, bySecret) => {
      const { round, lost, first, sale } = await two();
      pass(5);
      const payment = paying([{ orderId: first.orderId }, bySecret ? { secret: lost.secret } : { orderId: lost.orderId }], 15_000, START + MINUTE);
      const both = [() => record(sale), () => record(payment)];
      if (when === 'before') both.reverse();
      if (when === 'at the same moment as') await Promise.all(both.map((go) => go()));
      else for (const go of both) await go();
      await once([round.number, lost.number]);
      const before = await books();
      for (const again of [sale, payment, { ...payment, orders: [{ orderId: first.orderId }, bySecret ? { orderId: lost.orderId } : { secret: lost.secret }] }]) await record(again);
      expect(await books()).toBe(before);
    });

    it.each([['the device that kept it first', false], ['the other one first', true], ['both at once', null]])('paid on two devices, by its secret on one and by our id on the other, %s: one bill, and the other is told which', async (_name, turned) => {
      const { round, lost, first, sale } = await two();
      pass(5);
      await record(sale);
      const payments = [{ secret: lost.secret }, { orderId: lost.orderId }].map((name) => paying([{ orderId: first.orderId }, name], 15_000, START + MINUTE));
      if (turned) payments.reverse();
      const replies = turned === null ? await Promise.all(payments.map((payment) => send(payment))) : [await send(payments[0]), await send(payments[1])];
      expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
      const [won, refused] = [...replies].sort((a, b) => a.status - b.status);
      expect(refused.refusal).toMatchObject({ kind: 'paid', billNumber: won.data.number });
      await once([round.number, lost.number]);
    });

    it('named twice in one payment, by its secret and by our id, it is never paid or billed twice', async () => {
      const { lost, sale } = await two();
      await record(sale);
      for (const total of [24_000, 12_000]) {
        const reply = await send(paying([{ secret: lost.secret }, { orderId: lost.orderId }], total, START));
        expect(reply.status === 200 || isClientError(reply.status)).toBe(true);
        const { bills, takings } = await loadBills(cafe.restaurant, '2026-12-29', new Date());
        if (reply.status === 200) expect([total, bills.map((bill) => [bill.orderNumbers, bill.totalPaise])]).toEqual([12_000, [[[lost.number], 12_000]]]);
        else expect([bills, takings.takenPaise]).toEqual([[], 0]);
      }
    });
  });

  it.each([['not told', false], ['told', true]])('an order cancelled on the device, %s, arrives cancelled, never rings and can’t be paid (21)', async (_name, told) => {
    const order = taking(sold('dosa'), START, { cancelled: true, told });
    pass(5);
    const { number } = await record(order);
    expect(await board()).toMatchObject({ tickets: [], ready: [], awaitingPayment: [] });
    expect(await rows()).toMatchObject([{ number, state: 'cancelled', offline: { ref: order.ref }, refundDue: false }]);
    expect(await toPay()).toEqual([]);
    const reply = await send(paying([{ secret: order.secret }], 12_000, START));
    expect([reply.status, reply.refusal]).toEqual([409, { kind: 'cancelled', orderNumber: number }]);
    expect((await rows())[0]).toMatchObject({ state: 'cancelled', paid: false, refundDue: false });
  });

  describe('Pay first, for an order from before the cut (9)', () => {
    let order: { readonly secret: string; readonly number: number };
    let orderId: string;
    beforeEach(async () => {
      await changeOrdering(cafe, { payFirst: true });
      order = await placed(cafe.tables[0].link, cart(dishes('dosa')));
      [{ orderId }] = (await board()).awaitingPayment;
      expect(await ringing()).toEqual([]);
    });
    /** Recorded, and never as money to give back, now or once the clock has had its say. */
    const paidForGood = async (): Promise<void> => {
      for (const minutes of [0, 30, 7 * 60]) {
        pass(minutes);
        await getOrdersRepository().sweep(new Date());
        const kept = await saved(order.secret);
        expect({ paid: kept.paidAt !== null, billed: kept.payment?.paidPaise, refundDue: (await rows()).some((row) => row.refundDue), owed: await getOrdersRepository().owed(cafe.id, new Date()) }).toEqual({ paid: true, billed: 12_000, refundDue: false, owed: [] });
        if (minutes < 60) expect(kept.state).not.toBe('closed');
      }
    };

    it('paid and told: it arrives as served and never rings', async () => {
      const sent = await record(paying([{ orderId }], 12_000, START + 5 * MINUTE));
      expect(sent.servedUntold).toEqual([]);
      expect(await board()).toMatchObject({ tickets: [], awaitingPayment: [] });
      expect((await saved(order.secret)).state).toBe('completed');
      await paidForGood();
    });

    it('paid and not told: it rings as new', async () => {
      pass(10);
      const sent = await record(paying([{ orderId }], 12_000, START + 5 * MINUTE, { told: false }));
      expect(sent.servedUntold).toEqual([]);
      expect(await board()).toMatchObject({ tickets: [{ number: order.number, cooking: false }], awaitingPayment: [] });
    });

    it('paid, not told and sent over 2 hours later: it doesn’t ring, and the answer says which, each time it is sent', async () => {
      pass(150);
      const payment = paying([{ orderId }], 12_000, START + 5 * MINUTE, { told: false });
      const sent = await record(payment);
      expect(sent.servedUntold).toEqual([order.number]);
      expect(await ringing()).toEqual([]);
      expect(await record(payment)).toEqual(sent);
      await paidForGood();
    });

    it.each([
      ['paid before it closed', 10, true, false],
      ['paid before it closed', 10, false, true],
      ['paid 20 minutes after it was placed', 20, true, true],
      ['paid 20 minutes after it was placed', 20, false, false],
    ])('%s (at %i minutes, told: %s, already swept: %s) and sent at 30: it is recorded, and the kitchen follows the same rule', async (_name, minutes, told, swept) => {
      pass(30);
      if (swept) await getOrdersRepository().sweep(new Date());
      expect((await statusOf(order.secret)).data.state).toBe('closed');
      const { servedUntold } = await record(paying([{ orderId }], 12_000, START + minutes * MINUTE, { told }));
      expect(servedUntold).toEqual([]);
      expect(await ringing()).toEqual(told ? [] : [order.number]);
      expect((await statusOf(order.secret)).data).toMatchObject({ paid: true, refundDue: false, awaitingPayment: false });
      expect((await loadOrdersToday(cafe.restaurant, new Date())).open.length + (told ? 1 : 0)).toBe(1);
      if (told) await paidForGood();
    });

    /** The live page's payment went through, its reply was lost, and staff told the kitchen in the cut. */
    const paidLiveThenTold = async (cooking: boolean): Promise<void> => {
      const payment = paying([{ orderId }], 12_000, START);
      await actions.takePaymentAction({ key: payment.key, orderIds: [orderId], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] });
      expect(await ringing()).toEqual([order.number]);
      if (cooking) await start(order.number);
      await record(payment);
      expect((await rows()).map((row) => row.paid)).toEqual([true]);
    };

    it('paid on the live page, whose reply was lost, then told: it arrives as served, so it isn’t cooked twice (Back, The kitchen)', async () => {
      await paidLiveThenTold(false);
      expect(await ringing()).toEqual([]);
    });

    it('paid on the live page, whose reply was lost, then told once a cook has started it: it stays as it is', async () => {
      await paidLiveThenTold(true);
      expect(await ringing()).toEqual([order.number]);
    });

    it.each([['2 hours', 120, true], ['just over 2 hours', 121, false]])('its 2 hours count from the payment: placed 110 minutes before it, not told and sent %s after it', async (_name, minutes, rings) => {
      const paidAt = START + 110 * MINUTE;
      pass(110 + minutes);
      const sent = await record(paying([{ orderId }], 12_000, paidAt, { told: false }));
      expect(sent.servedUntold).toEqual(rings ? [] : [order.number]);
      expect(await ringing()).toEqual(rings ? [order.number] : []);
    });

    describe('paid on the live page, whose reply was lost, then sent by the device', () => {
      const payLive = async (key: string, orderIds: string[], total = 12_000 * orderIds.length) => {
        const state = await actions.takePaymentAction({ key, orderIds, leftOutIds: [], seenTotalPaise: total, discount: null, payments: [{ method: 'cash', paise: total }] });
        if (!state.bill) throw new Error(state.message);
        return state.bill;
      };

      it('with two Pay first orders, one started: told, only the other arrives as served', async () => {
        const other = await live(undefined, cafe.tables[0].id);
        const payment = paying([{ orderId }, { orderId: other.orderId }], 24_000, START);
        await payLive(payment.key, [orderId, other.orderId]);
        await start(order.number);
        await record(payment);
        expect(await ringing()).toEqual([order.number]);
        expect((await saved(other.secret)).state).toBe('completed');
      });

      it('with an ordinary order that waits in the kitchen: told, only the Pay first one arrives as served', async () => {
        await changeOrdering(cafe, { payFirst: false });
        const ordinary = await live(undefined, cafe.tables[0].id);
        const payment = paying([{ orderId }, { orderId: ordinary.orderId }], 24_000, START);
        await payLive(payment.key, [orderId, ordinary.orderId]);
        await record(payment);
        expect(await ringing()).toEqual([ordinary.number]);
        await record(payment);
        expect(await ringing()).toEqual([ordinary.number]);
      });

      it('cancelled since: told, it stays cancelled with its refund still owed, and gives the same bill', async () => {
        const payment = paying([{ orderId }], 12_000, START);
        const bill = await payLive(payment.key, [orderId]);
        await actions.moveOrderAction({ type: 'cancel', orderId, reason: 'Too busy' });
        expect(await record(payment)).toMatchObject({ billId: bill.billId, number: bill.number });
        expect((await rows())[0]).toMatchObject({ state: 'cancelled', refundDue: true, refundPaise: 12_000 });
      });

      // The bill itself never changes, so the reference is kept with its orders' payment and Bills reads it from there.
      it('has the reference on its paper beside the bill’s number, and nothing else about the bill changes, whoever sends it again (Back, The number comes now)', async () => {
        const other = await live(undefined, cafe.tables[0].id);
        const payment = paying([{ orderId }, { orderId: other.orderId }], 24_000, START);
        const { billId, number } = await payLive(payment.key, [orderId, other.orderId]);
        const day = () => loadBills(cafe.restaurant, '2026-12-29', new Date());
        const page = async () => (await getOrdersRepository().bill(cafe.id, billId))?.bill;
        const before = [await day(), await page()];
        expect(before).toMatchObject([{ bills: [{ billId, number }] }, { number }]);
        expect(JSON.stringify(before)).not.toContain('slip');

        const sent = await record(payment);
        expect(sent).toMatchObject({ billId, number });
        expect((await day()).bills).toMatchObject([{ slip: payment.ref }]);
        expect(JSON.parse(JSON.stringify([await day(), await page()], (name, value) => (name === 'slip' ? undefined : value)))).toEqual(JSON.parse(JSON.stringify(before)));
        const { slip } = await actions.billSlipAction(billId);
        expect(slip ? billRows(slip) : []).toContainEqual(expect.objectContaining({ text: expect.stringMatching(new RegExp(`\\b${payment.ref}$`)) }));

        const after = JSON.parse(await books());
        await record(payment);
        for (const change of [{ ref: 'QRS-9' }, { ref: 'QRS-10', orders: [{ secret: order.secret }, { orderId: other.orderId }], told: false }]) expect(await record({ ...payment, ...change })).toMatchObject({ billId, number });
        expect(JSON.parse(await books())).toEqual(after);
      });

      it('sent by two devices at once with different references, both orders and the bill keep one of them', async () => {
        const other = await live(undefined, cafe.tables[0].id);
        const payment = paying([{ orderId }, { orderId: other.orderId }], 24_000, START);
        await payLive(payment.key, [orderId, other.orderId]);
        await Promise.all([record(payment), record({ ...payment, ref: 'QRS-9' })]);
        const [bill] = (await getOrdersRepository().billDay(cafe.id, '2026-12-29')).bills;
        expect([payment.ref, 'QRS-9']).toContain(bill.slip);
        expect([(await saved(order.secret)).payment?.slip, (await saved(other.secret)).payment?.slip]).toEqual([bill.slip, bill.slip]);
      });

      it('refunded since, it keeps the reference and the refund', async () => {
        const payment = paying([{ orderId }], 12_000, START, { told: false });
        await payLive(payment.key, [orderId]);
        await record(payment);
        await actions.moveOrderAction({ type: 'cancel', orderId, reason: 'Too busy' });
        expect(await actions.moveOrderAction({ type: 'refunded', orderId, amountPaise: 12_000, method: 'cash', key: 'back' })).toMatchObject({ status: 'ok' });
        await record(payment);
        expect(await loadBills(cafe.restaurant, '2026-12-29', new Date())).toMatchObject({ bills: [{ slip: payment.ref, refundedPaise: 12_000 }], takings: { takenPaise: 12_000, refundedPaise: 12_000 } });
      });

      it('taken at 3:50 am and sent again after the day has turned, once the order is served: that day’s bill has the reference', async () => {
        setClock(ist(30, '03:40'));
        const late = await live();
        setClock(ist(30, '03:50'));
        const payment = paying([{ orderId: late.orderId }], 12_000, ist(30, '03:50'), { told: false });
        await payLive(payment.key, [late.orderId]);
        await start(late.number);
        await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticketOf(await board(), late.number)) });
        setClock(ist(30, '05:00'));
        await getOrdersRepository().sweep(new Date());
        expect((await saved(late.secret)).state).toBe('completed');
        await record(payment);
        expect((await getOrdersRepository().billDay(cafe.id, '2026-12-29')).bills).toMatchObject([{ slip: payment.ref }]);
      });

      it('for an order sold 7 days ago, paid the day it reached us or on a page left open into the next', async () => {
        for (const days of [0, 1]) {
          setClock(START);
          const old = taking(sold('dosa'), START - 7 * 24 * HOUR + MINUTE, { told: true });
          await record(old);
          const { id } = await saved(old.secret);
          setClock(START + days * 24 * HOUR);
          const payment = paying([{ orderId: id }], 12_000, Date.now(), { told: true });
          const bill = await payLive(payment.key, [id]);
          await record(payment);
          expect((await getOrdersRepository().bill(cafe.id, bill.billId))?.bill.slip).toBe(payment.ref);
        }
      });

      it('after 30 days the reference goes with the order; the bill stays, and is still the answer to the same payment', async () => {
        const payment = paying([{ orderId }], 12_000, START);
        const { billId } = await payLive(payment.key, [orderId]);
        await record(payment);
        setClock(START + 31 * 24 * HOUR);
        await getOrdersRepository().sweep(new Date());
        expect(await storedOrders()).toEqual([]);
        const [bill, ...more] = (await getOrdersRepository().billDay(cafe.id, '2026-12-29')).bills;
        expect([bill.id, bill.slip, more]).toEqual([billId, undefined, []]);
        session.token = null;
        await signIn(cafe.phone);
        expect(await record(payment)).toMatchObject({ billId });
        expect((await getOrdersRepository().billDay(cafe.id, '2026-12-29')).bills).toHaveLength(1);
      });

      it('not told and over 2 hours later, it stays as it is on the display, where the live page put it', async () => {
        const payment = paying([{ orderId }], 12_000, START, { told: false });
        await payLive(payment.key, [orderId]);
        pass(130);
        expect((await record(payment)).servedUntold).toEqual([]);
        expect(await ringing()).toEqual([order.number]);
      });

      it('sent as not told, then as told, it leaves the display; sent as not told after that, it doesn’t come back', async () => {
        const payment = paying([{ orderId }], 12_000, START, { told: false });
        await record(payment);
        expect(await ringing()).toEqual([order.number]);
        await record({ ...payment, told: true });
        expect(await ringing()).toEqual([]);
        await record(payment);
        expect(await ringing()).toEqual([]);
      });
    });

    it('cancelled by the guest is still refused', async () => {
      await cancelOf(order.secret);
      const reply = await send(paying([{ orderId }], 12_000, START));
      expect([reply.status, reply.refusal]).toEqual([409, { kind: 'cancelled', orderNumber: order.number }]);
    });
  });

  describe('an ordinary order from before the cut', () => {
    it('that waits in the kitchen stays there when a payment says told: that is only for orders waiting for payment (offline-contract, told)', async () => {
      const { orderId, number } = await live();
      await record(paying([{ orderId }], 12_000, START));
      expect(await ringing()).toEqual([number]);
    });

    it('stays there too when the live page had already taken that payment', async () => {
      const { orderId, number } = await live();
      const payment = paying([{ orderId }], 12_000, START);
      await actions.takePaymentAction({ key: payment.key, orderIds: [orderId], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] });
      await record(payment);
      expect(await ringing()).toEqual([number]);
    });

    it.each([['before', 5, false], ['before', 5, true], ['after', 6.5, false], ['after', 6.5, true]])('paid %s it closed (%d hours, already swept: %s) and sent at 7 hours: recorded, never a refund owed, no longer closed (9)', async (_name, hours, swept) => {
      const { orderId, secret, number } = await live();
      pass(7 * 60);
      if (swept) await getOrdersRepository().sweep(new Date());
      expect((await saved(secret)).state).toBe('closed');
      await record(paying([{ orderId }], 12_000, START + hours * HOUR));
      for (const minutes of [0, 10, 10 * 60]) {
        pass(minutes);
        await getOrdersRepository().sweep(new Date());
        expect(await saved(secret)).toMatchObject({ number, state: 'completed', payment: { paidPaise: 12_000, refundedPaise: 0 } });
        expect((await rows()).some((row) => row.refundDue)).toBe(false);
        expect(await getOrdersRepository().owed(cafe.id, new Date())).toEqual([]);
      }
      expect(await ringing()).toEqual([]);
    });
  });

  describe('what can’t be read or believed is refused, and nothing is recorded', () => {
    const good = () => taking(sold('dosa'), START);
    const line = (change: object) => ({ lines: [{ ...sold('dosa')[0], ...change }] });
    it.each<[string, () => object]>([
      ['a total that isn’t the dishes’', () => ({ totalPaise: 11_999 })],
      ['a price below nothing', () => ({ ...line({ paise: -100 }), totalPaise: -100 })],
      ['a price above what a menu can hold', () => ({ ...line({ paise: 10_000_001 }), totalPaise: 10_000_001 })],
      ['part of a paisa', () => ({ ...line({ paise: 0.5 }), totalPaise: 0.5 })],
      ['none of a dish', () => ({ ...line({ quantity: 0 }), totalPaise: 0 })],
      ['less than none of a dish', () => ({ lines: [sold('dosa')[0], { ...sold('chai')[0], quantity: -1 }], totalPaise: 9_000 })],
      ['too many of a dish', () => ({ ...line({ quantity: 21 }), totalPaise: 252_000 })],
      ['no dishes', () => ({ lines: [], totalPaise: 0 })],
      ['201 lines', () => ({ lines: Array.from({ length: 201 }, () => sold('chai')[0]), totalPaise: 603_000 })],
      ['a note that is too long', () => line({ note: 'x'.repeat(81) })],
      ['a takeaway name that is too long', () => ({ pickupName: 'x'.repeat(31) })],
      ['a reference that isn’t one', () => ({ ref: 'ktp-2' })],
      ['a table for a takeaway', () => ({ table: { id: 'x', name: 'Table 1' } })],
      ['no table for eating in', () => ({ service: 'dine-in' })],
      ['a secret that is too short', () => ({ secret: 'short' })],
      ['a time that isn’t one', () => ({ at: 'yesterday' })],
      ['a kind we don’t know', () => ({ kind: 'refund' })],
    ])('an order with %s', async (_name, change) => {
      const before = await books();
      expect((await send({ ...good(), ...change() })).status).toBe(422);
      expect(await books()).toBe(before);
    });

    it.each<[string, object]>([
      ['money below nothing', { payments: [{ method: 'cash', paise: 13_000 }, { method: 'upi', paise: -1_000 }] }],
      ['a way of paying we don’t know', { payments: [{ method: 'crypto', paise: 12_000 }] }],
      ['no orders', { orders: [] }],
      ['51 orders', { orders: Array.from({ length: 51 }, () => ({ secret: generateToken() })) }],
      ['a discount over 100%', { discount: { kind: 'percent', value: 101, reason: 'x' }, payments: [] }],
      ['a discount below nothing', { discount: { kind: 'amount', value: -500, reason: 'x' }, payments: [{ method: 'cash', paise: 12_500 }] }],
      ['a discount with no reason', { discount: { kind: 'amount', value: 500, reason: ' ' }, payments: [{ method: 'cash', paise: 11_500 }] }],
    ])('a payment with %s', async (_name, change) => {
      const order = good();
      await record(order);
      const before = await books();
      const payment = paying([{ secret: order.secret }], 12_000, START);
      expect((await send({ ...payment, ...change })).status).toBe(422);
      expect(await books()).toBe(before);
      expect((await send(payment)).status).toBe(200);
    });

    it('a version we don’t know, no time of sending, and what isn’t JSON', async () => {
      const before = await books();
      for (const wrong of [body(good(), { version: 2 }), body(good(), { sentAt: undefined }), body(good(), { sale: null }), '{"version":1,', 'null']) expect((await post(wrong)).status).toBe(422);
      expect(await books()).toBe(before);
      expect((await post(body(good()))).status).toBe(200);
    });

    it('a made-up huge total for a payment, and an order we don’t have', async () => {
      const order = good();
      const { number } = await record(order);
      const before = await books();
      const huge = await send(paying([{ secret: order.secret }], 9_000_000_000_000, START));
      expect([huge.status, huge.refusal]).toEqual([409, { kind: 'amount', orderNumbers: [number], totalPaise: 12_000 }]);
      expect(isClientError((await send(paying([{ orderId: 'not-an-order' }], 12_000, START))).status)).toBe(true);
      expect(await books()).toBe(before);
    });

    /** Lines that come to this much: ten of 20 dishes at the highest price, then the rest. */
    const worth = (paise: number) => {
      const dosa = { ...sold('dosa')[0], paise: 10_000_000 };
      return [...Array.from({ length: 10 }, () => ({ ...dosa, quantity: 20 })), { ...dosa, quantity: 14 }, { ...dosa, paise: paise - 2_140_000_000 }];
    };
    it('an order and its payment of the most that can be kept are recorded', async () => {
      const order = taking(worth(MOST), START);
      await record(order);
      await record(paying([{ secret: order.secret }], MOST, START));
      expect((await rows()).map((row) => [row.totalPaise, row.paid])).toEqual([[MOST, true]]);
    });

    // An answer of 500 is "a fault on our side", which the device tries again by itself, for ever (offline-contract).
    it.each<[string, () => Line[]]>([
      ['one paisa more', () => worth(MOST + 1)],
      ['200 lines of 20 at the highest price', () => Array.from({ length: 200 }, () => ({ ...sold('dosa')[0], quantity: 20, paise: 10_000_000 }))],
    ])('an order for %s is a 422 that says so', async (_name, lines) => {
      const before = await books();
      const reply = await send(taking(lines(), START));
      expect(reply.status).toBe(422);
      expect(reply.text).toMatch(/too much/i);
      expect(await books()).toBe(before);
    });

    it('orders that come to more than one bill can hold are a 409 that says so, and can still be paid one at a time', async () => {
      const orders = [taking(worth(MOST), START), taking(sold('chai'), START)];
      for (const order of orders) await record(order);
      const before = await books();
      const both = orders.map(({ secret }) => ({ secret }));
      for (const change of [{}, { discount: { kind: 'percent', value: 50, reason: 'Party' }, payments: [{ method: 'cash', paise: 1 }] }]) {
        const reply = await send(paying(both, MOST + 3_000, START, change));
        expect([reply.status, reply.error.length > 0]).toEqual([409, true]);
        expect(await books()).toBe(before);
      }
      for (const order of orders) await record(paying([{ secret: order.secret }], order.totalPaise, START));
      expect((await rows()).map((row) => row.paid)).toEqual([true, true]);
    });

    it('an order that comes to more is refused on the live page too, when it is taken and when a dish is added', async () => {
      const names = Array.from({ length: 11 }, (_, index) => `feast-${index}`);
      await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((entry, index) => (index > 0 ? entry : { ...entry, items: names.map((id) => ({ ...entry.items[0], id, name: id, prices: [{ label: '', paise: 10_000_000 }] })) })) }));
      const lines = names.map((itemId) => ({ itemId, size: '', quantity: 20, note: '' }));
      const { sent } = await actions.placeCounterOrderAction(cart(lines.slice(1), { service: 'takeaway', seenTotalPaise: 2_000_000_000 }));
      const before = await books();
      const refusals = [
        await actions.placeCounterOrderAction(cart(lines, { service: 'takeaway', seenTotalPaise: 2_200_000_000 })),
        await actions.changeOrderAction({ orderId: sent?.orderId ?? '', key: 'more', add: [lines[0]], remove: [], seenTotalPaise: 2_200_000_000 }),
      ];
      for (const refusal of refusals) expect(refusal).toMatchObject({ status: 'error', message: expect.stringMatching(/2,14,74,836\.47|too much/) });
      expect(await books()).toBe(before);
    });

    it.each([['half an emoji', 'Asha \ud83c', 'Asha \ufffd'], ['a null character', 'As\u0000ha', 'Asha'], ['a whole emoji', 'Asha 🌶️', 'Asha 🌶️']])('words with %s in them are recorded, cleaned', async (_name, words, kept) => {
      const order = taking([{ ...sold('dosa')[0], note: words, name: words }], START, { pickupName: words });
      await record(order);
      const { billId } = await record(paying([{ secret: order.secret }], 12_000, START, { payments: [{ method: 'cash', paise: 11_500 }], discount: { kind: 'amount', value: 500, reason: words } }));
      expect(await saved(order.secret)).toMatchObject({ pickupName: kept, lines: [{ name: kept, note: kept }] });
      expect((await getOrdersRepository().bill(cafe.id, billId))?.bill).toMatchObject({ discount: { reason: kept }, lines: [{ name: kept }] });
      // The live page saved it first, with the same words, and its reply was lost.
      const input = cart([{ itemId: 'dosa', size: '', quantity: 1, note: words }], { service: 'takeaway', pickupName: words, seenTotalPaise: 12_000 });
      expect(await actions.placeCounterOrderAction(input)).toMatchObject({ status: 'ok' });
      await record(taking([{ ...sold('dosa')[0], note: words }], START, { secret: input.secret, pickupName: words }));
      expect(await saved(input.secret)).toMatchObject({ pickupName: kept, lines: [{ note: kept }] });
      expect(await storedOrders()).toHaveLength(2);
    });

    it('words that are nothing once they are cleaned are refused where words are needed, and a full note with a null character in it fits', async () => {
      const nothing = '\u0000';
      const order = good();
      await record(order);
      expect((await send(taking([{ ...sold('dosa')[0], name: nothing }], START))).status).toBe(422);
      expect((await send(paying([{ secret: order.secret }], 12_000, START, { payments: [{ method: 'cash', paise: 11_500 }], discount: { kind: 'amount', value: 500, reason: nothing } }))).status).toBe(422);
      await record(taking([{ ...sold('dosa')[0], note: `${'x'.repeat(80)}${nothing}` }], START));
    });

    it.each([['the first year there is', '0001-01-01T00:00:00Z', '9999-12-31T23:59:59Z'], ['the last', '9999-12-31T23:59:59Z', '0001-01-01T00:00:00Z']])('a sale from %s, by a clock that is as wrong, is recorded within the last 7 days', async (_name, at, sentAt) => {
      const order = { ...good(), at };
      expect((await post(body(order, { sentAt }))).status).toBe(200);
      expect((await post(body({ ...paying([{ secret: order.secret }], 12_000, START), at }, { sentAt }))).status).toBe(200);
      const { placedAt, paidAt } = await saved(order.secret);
      for (const time of [placedAt, paidAt ?? '']) {
        expect(Date.parse(time)).toBeLessThanOrEqual(START);
        expect(Date.parse(time)).toBeGreaterThanOrEqual(START - 7 * 24 * HOUR);
      }
    });
  });

  describe('who may send, and for which restaurant', () => {
    it.each<[string, Record<string, string>]>([
      ['another site', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }],
      ['another site in an older browser', { origin: 'https://evil.example' }],
      ['a neighbouring site', { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-site' }],
      ['another port', { origin: 'http://localhost:4000', 'sec-fetch-site': 'same-origin' }],
      ['nobody we can tell', {}],
    ])('a sale from %s is refused', async (_name, headers) => {
      const before = await books();
      const sale = body(taking(sold('dosa'), START));
      expect((await post(sale, headers)).status).toBe(403);
      expect(await books()).toBe(before);
      expect((await post(sale)).status).toBe(200);
    });

    it('signed out, taken off the team, or with no restaurant: 401 for both, and nothing recorded; then anyone from the restaurant can send it (18)', async () => {
      const sale = taking(sold('dosa'), START);
      const before = await books();
      await asStaff();
      const staff = session.token;
      const { members } = await getAccountsRepository().team(cafe.id);
      await getAccountsRepository().removePerson(cafe.id, members.find((member) => member.role === 'staff')?.userId ?? '');
      await signIn('+919822222222');
      for (const token of [null, 'made-up', staff, session.token]) {
        session.token = token;
        const [sent, read] = [await send(sale), await snapshot()];
        expect([sent.status, read.status, read.data]).toEqual([401, 401, undefined]);
        expect(read.text).not.toContain(cafe.id);
      }
      expect(await books()).toBe(before);
      pass(2);
      await getAccountsRepository().addPerson(cafe.id, { channel: 'phone', value: '+919833333333' }, 'staff', new Date());
      await signIn('+919833333333');
      const { number } = await record(sale);
      session.token = cafe.token;
      await record(paying([{ secret: sale.secret }], 12_000, START));
      expect(await rows()).toMatchObject([{ number, paid: true }]);
    });

    describe('with another restaurant', () => {
      let other: Cafe;
      let theirs: { readonly orderId: string; readonly number: number; readonly secret: string };
      let theirBill: { readonly billId: string; readonly number: number };
      let key: string;
      beforeEach(async () => {
        other = await openCafe((ordering) => ({ ...ordering, startNumber: 700 }));
        session.token = other.token;
        theirs = await live();
        const paid = await live();
        const payment = paying([{ orderId: paid.orderId }], 12_000, START);
        key = payment.key;
        const reply = await post({ ...body(payment), restaurantId: other.id });
        expect(reply.status).toBe(200);
        theirBill = reply.data;
        session.token = cafe.token;
      });
      /** Theirs are as they were, and nothing of theirs is in the answer. */
      const untouched = async (sale: object, ok: (status: number) => boolean, change: object = {}): Promise<Answer<SentOrder & SentPayment>> => {
        const before = await books(other);
        const reply = await post(body(sale, change));
        expect(ok(reply.status)).toBe(true);
        for (const secret of [theirs.orderId, theirBill.billId, other.id]) expect(reply.text).not.toContain(secret);
        for (const number of [theirs.number, theirs.number + 1]) expect(reply.text).not.toMatch(alone(number));
        expect(await books(other)).toBe(before);
        return reply;
      };

      it('their id on a sale is a 403', async () => {
        await untouched(taking(sold('dosa'), START), (status) => status === 403, { restaurantId: other.id });
      });

      it('their order in a payment, by its id or its secret, is refused like one we don’t have', async () => {
        const [byId, unknown] = [await untouched(paying([{ orderId: theirs.orderId }], 12_000, START), isClientError), await send(paying([{ orderId: 'not-an-order' }], 12_000, START))];
        expect([byId.status, byId.error, byId.refusal]).toEqual([unknown.status, unknown.error, unknown.refusal]);
        const bySecret = await untouched(paying([{ secret: theirs.secret }], 12_000, START), isClientError);
        expect(bySecret.refusal).toEqual({ kind: 'order-first' });
      });

      it('their order beside one of ours in a payment records nothing', async () => {
        const ours = await live();
        await untouched(paying([{ orderId: ours.orderId }, { orderId: theirs.orderId }], 24_000, START), isClientError);
        await untouched(paying([{ orderId: ours.orderId }, { orderId: theirs.orderId }], 12_000, START), isClientError);
        expect((await rows()).map((row) => row.paid)).toEqual([false]);
      });

      it('their order’s secret on an order doesn’t open or change theirs', async () => {
        const reply = await send(taking(sold('chai'), START, { secret: theirs.secret, told: true }));
        expect(isClientError(reply.status), reply.text).toBe(true);
        expect(await rows()).toEqual([]);
        expect(reply.text).not.toContain(theirs.orderId);
        expect(reply.text).not.toMatch(alone(theirs.number));
        session.token = other.token;
        expect(await saved(theirs.secret)).toMatchObject({ id: theirs.orderId, restaurantId: other.id, state: 'placed', totalPaise: 12_000 });
      });

      it('their payment’s key on ours gives us our own bill, not theirs', async () => {
        const ours = await live();
        const reply = await untouched(paying([{ orderId: ours.orderId }], 12_000, START, { key }), (status) => status === 200);
        expect((await getOrdersRepository().bill(cafe.id, reply.data.billId))?.bill.orderNumbers).toEqual([ours.number]);
      });
    });
  });

  it('a store that is down is a fault, so the device keeps the sale and tries again (Needs a look)', async () => {
    const sale = taking(sold('dosa'), START);
    // Who is signed in is looked up in the same store: when that fails too, Next.js answers 500.
    breakStorage();
    const status = await send(sale).then((reply) => reply.status, () => 500);
    expect(status).toBeGreaterThanOrEqual(500);
  });

  it('nothing about the guest, the secret or the key is logged (CLAUDE.md, Privacy)', async () => {
    const order = taking(sold('dosa: ring the back door'), START, { pickupName: 'Asha Rao' });
    const payment = paying([{ secret: order.secret }], 12_000, START);
    await record(order);
    await snapshot();
    await record(payment);
    await send(paying([{ secret: order.secret }], 12_000, START));
    await send({ ...order, totalPaise: 1 });
    const logged = JSON.stringify([console.info, console.warn, console.error].flatMap((log) => vi.mocked(log).mock.calls));
    for (const secret of [order.secret, hashSecret(order.secret), payment.key, 'Asha', 'back door']) expect(logged).not.toContain(secret);
  });

  describe('what the device is told', () => {
    it('has the unpaid orders with their dishes and prices, and no guest’s name, note, phone or email and no address anyone could order or cook with', async () => {
      await changeOrdering(cafe, { bill: { address: '12 100 Feet Road', phone: '080 4123 4567', footer: 'Come again' } });
      const guest = await placed(cafe.reception, cart(dishes('2 dosa: call 98765 43210', 'chai'), { service: 'takeaway', pickupName: 'Asha Rao' }));
      await actions.placeCounterOrderAction(cart(dishes('chai: for ravi@example.com'), { tableId: cafe.tables[0].id, pickupName: 'Ravi Kumar' }));
      const offline = taking(sold('dosa: birthday of Meena'), START, { pickupName: 'Meena Iyer', told: true });
      await record(offline);
      await asStaff();
      const { data, text } = await snapshot();
      expect(data.unpaid.map((order) => [order.number, order.table?.name ?? null, order.service, order.totalPaise, order.awaitingPayment, order.lines.map((line) => [line.quantity, line.name, line.paise])])).toEqual([
        [guest.number, null, 'takeaway', 27_000, false, [[2, 'Masala dosa', 12_000], [1, 'Chai', 3_000]]],
        [guest.number + 1, 'Table 1', 'dine-in', 3_000, false, [[1, 'Chai', 3_000]]],
        [guest.number + 2, null, 'takeaway', 12_000, false, [[1, 'Masala dosa', 12_000]]],
      ]);
      for (const secret of ['Asha', 'Ravi', 'Meena', '98765 43210', 'example.com', 'birthday', cafe.phone, cafe.phone.slice(3), '9811111111', guest.secret, offline.secret, cafe.reception, cafe.kitchen, cafe.kiosk, ...cafe.tables.map((table) => table.link)]) expect(text).not.toContain(secret);
      // The hash tells a device which of these it has kept itself. Only for these, and not one that opens anything.
      expect(data.unpaid.map((order) => order.secretHash)).toEqual([hashSecret(guest.secret), expect.stringMatching(/^[a-f0-9]{64}$/), hashSecret(offline.secret)]);
      expect((await statusOf(hashSecret(guest.secret))).status).toBe(404);
      expect(data.bill).toEqual({ address: '12 100 Feet Road', phone: '080 4123 4567', footer: 'Come again' });
    });

    // For the kitchen ticket printed in the cut (Data it touches): it can be an allergy.
    it('has a guest’s note only on its own dish in a Pay first order the kitchen hasn’t had, and not once it is paid or closed', async () => {
      await placed(cafe.tables[1].link, cart(dishes('chai: ordinary note'), { pickupName: 'Asha Rao' }));
      await changeOrdering(cafe, { payFirst: true });
      const waiting = await placed(cafe.tables[0].link, cart(dishes('dosa: no peanuts', 'dosa', 'chai'), { pickupName: 'Ravi Kumar' }));
      const closing = await placed(cafe.tables[2].link, cart(dishes('dosa: closing note')));
      const first = await snapshot();
      const order = first.data.unpaid.find((entry) => entry.number === waiting.number);
      const noted = (order?.lines ?? []).map((line) => ({ note: '', ...line })).map(({ name, quantity, note }) => [name, quantity, note]);
      expect(noted).toHaveLength(3);
      expect(noted).toEqual(expect.arrayContaining([['Masala dosa', 1, 'no peanuts'], ['Masala dosa', 1, ''], ['Chai', 1, '']]));
      expect(first.text.split('no peanuts')).toHaveLength(2);
      for (const secret of ['ordinary note', 'Asha', 'Ravi']) expect(first.text).not.toContain(secret);
      await record(paying([{ orderId: order?.orderId }], 27_000, START, { told: false }));
      expect((await snapshot()).text).not.toContain('no peanuts');
      expect((await snapshot()).text).toContain('closing note');
      pass(16);
      expect((await snapshot()).text).not.toContain('closing note');
      expect((await saved(closing.secret)).state).toBe('closed');
    });

    it('says who may give a discount: an owner, and staff only when the owner allows it (12)', async () => {
      const who = async () => (({ canDiscount, isOwner }) => ({ canDiscount, isOwner }))((await snapshot()).data);
      expect(await who()).toEqual({ canDiscount: true, isOwner: true });
      await asStaff();
      expect(await who()).toEqual({ canDiscount: false, isOwner: false });
      const staff = session.token;
      session.token = cafe.token;
      await actions.setStaffDiscountsAction(true);
      session.token = staff;
      expect(await who()).toEqual({ canDiscount: true, isOwner: false });
    });

    it('has the menu, the tables and the time zone, fits the contract, and is only this restaurant’s', async () => {
      const other = await openCafe();
      session.token = other.token;
      const theirs = await live();
      session.token = cafe.token;
      const { data, text } = await snapshot();
      expect(offlineSnapshotSchema.safeParse(data).success).toBe(true);
      expect(data).toMatchObject({ restaurantId: cafe.id, timeZone: 'Asia/Kolkata', unpaid: [] });
      expect(data.menu.categories.map((category) => category.id)).toEqual(['mains', 'rice', 'tandoor', 'drinks', 'breakfast']);
      expect(data.tables).toEqual(cafe.tables.map(({ id, name }) => ({ id, name })));
      expect(text).not.toContain(theirs.orderId);
    });

    it('is a 304 with our clock while nothing changed, and new once an order came or was paid (3)', async () => {
      const first = await snapshot();
      const etag = first.headers.get('etag') ?? '';
      expect(first.headers.get(SERVER_TIME_HEADER)).toBe(iso(START));
      pass(1);
      const again = await snapshot(etag);
      expect([again.status, again.text, again.headers.get(SERVER_TIME_HEADER)]).toEqual([304, '', iso(START + MINUTE)]);
      const { orderId } = await live();
      const second = await snapshot(etag);
      expect(second.status).toBe(200);
      await record(paying([{ orderId }], 12_000, START));
      const third = await snapshot(second.headers.get('etag') ?? '');
      expect(third.data.unpaid).toEqual([]);
      await setPrice(cafe, 'dosa', 15_000);
      expect((await snapshot(third.headers.get('etag') ?? '')).status).toBe(200);
    });

    it('asks about the kitchen for a Pay first order that waits for payment (9)', async () => {
      await changeOrdering(cafe, { payFirst: true });
      const { number } = await placed(cafe.tables[0].link, cart(dishes('dosa')));
      expect((await snapshot()).data.unpaid).toMatchObject([{ number, awaitingPayment: true, table: { name: 'Table 1' } }]);
    });
  });
});
