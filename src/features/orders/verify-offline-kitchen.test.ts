import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { generateToken, hashSecret } from '@/features/screens/tokens';
import type { BillingActions } from './billing-contract';
import { unpaidTabs } from './components/studio/order-groups';
import type { CounterActions } from './counter-contract';
import { offlineSnapshotSchema, SERVER_TIME_HEADER, type OfflineSnapshot, type SaleRefusal, type SentOrder, type SentPayment } from './offline-contract';
import { getOrdersRepository } from './orders-store';
import type { Order } from './schema';
import type { OrderingActions } from './setup-contract';
import { loadOrdersToday } from './studio';
import { boardOf, cancelOf, cart, changeOrdering, dishes, linesOf, MINUTE, openCafe, pass, placed, PRICES, setClock, setPrice, START, statusOf, tap, ticketOf, type Cafe } from './verify-harness';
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
  const live = async (secret = generateToken()) => {
    const { sent } = await actions.placeCounterOrderAction(cart(dishes('dosa'), { service: 'takeaway', secret }));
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

    // Finding 4: the answer is a 200 that says nothing, and the order stays closed: not to pay, not on the display.
    // The PRD says "An unpaid order stays under what is to pay"; ADR-014 says an order we already had keeps its state.
    it.fails('is still to pay when it closed by itself as a Pay first order whose reply was lost, and nobody told the kitchen', async () => {
      await changeOrdering(cafe, { payFirst: true });
      const { secret, number } = await live();
      pass(30);
      await record(taking(sold('dosa'), START, { secret }));
      expect(await toPay()).toEqual([number]);
    });

    it('stays paid and stays there when the device then says it was cancelled', async () => {
      const { secret, number, orderId } = await live();
      await record(paying([{ orderId }], 12_000, START));
      await send(taking(sold('dosa'), START, { secret, cancelled: true }));
      expect((await rows())[0]).toMatchObject({ number, paid: true, state: 'placed' });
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

    // Finding 1: the payment is found by its key and `told` is dropped, so the order still rings and the food is made twice.
    // Take `.fails` off once it arrives as served.
    it.fails('paid on the live page, whose reply was lost, then told: it arrives as served, so it isn’t cooked twice (Back, The kitchen)', async () => {
      await paidLiveThenTold(false);
      expect(await ringing()).toEqual([]);
    });

    it('paid on the live page, whose reply was lost, then told once a cook has started it: it stays as it is', async () => {
      await paidLiveThenTold(true);
      expect(await ringing()).toEqual([order.number]);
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

    // An answer of 500 is "a fault on our side", which the device tries again by itself, for ever (offline-contract).
    const failsOnPostgres = store === 'Postgres' ? it.fails : it;

    /** Lines that come to this much: ten of 20 dishes at the highest price, then the rest. */
    const worth = (paise: number) => {
      const dosa = { ...sold('dosa')[0], paise: 10_000_000 };
      return [...Array.from({ length: 10 }, () => ({ ...dosa, quantity: 20 })), { ...dosa, quantity: 14 }, { ...dosa, paise: paise - 2_140_000_000 }];
    };
    it('a payment of 2,147,483,647 paise is recorded', async () => {
      const order = taking(worth(2_147_483_647), START);
      await record(order);
      await record(paying([{ secret: order.secret }], order.totalPaise, START));
    });

    // Finding 2: `bill_payments.paise` is an INTEGER, so one paisa more is a 500, though its order was recorded.
    failsOnPostgres.each<[string, () => Line[]]>([
      ['one paisa more', () => worth(2_147_483_648)],
      ['the largest order that can be read', () => Array.from({ length: 200 }, () => ({ ...sold('dosa')[0], quantity: 20, paise: 10_000_000 }))],
    ])('%s is recorded or refused, never a fault', async (_name, lines) => {
      const order = taking(lines(), START);
      const reply = await send(order);
      expect(reply.status === 200 || isClientError(reply.status)).toBe(true);
      if (reply.status !== 200) return;
      const paid = await send(paying([{ secret: order.secret }], order.totalPaise, START));
      expect(paid.status === 200 || isClientError(paid.status), paid.text).toBe(true);
    });

    // Finding 3: Postgres can't keep half an emoji or a null character in JSON, so each of these is a 500.
    failsOnPostgres.each([['half an emoji', 'Asha \ud83c'], ['a null character', 'Asha\u0000']])('words with %s in them are recorded or refused, never a fault', async (_name, words) => {
      const order = good();
      await record(order);
      const replies = [
        await send(taking([{ ...sold('dosa')[0], note: words }], START)),
        await send({ ...good(), pickupName: words }),
        await send(paying([{ secret: order.secret }], 12_000, START, { payments: [{ method: 'cash', paise: 11_500 }], discount: { kind: 'amount', value: 500, reason: words } })),
      ];
      expect(replies.map(({ status }) => (status === 200 || isClientError(status) ? 'fine' : status))).toEqual(['fine', 'fine', 'fine']);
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
        for (const secret of [theirs.orderId, theirBill.billId, other.id, String(theirs.number), String(theirs.number + 1)]) expect(reply.text).not.toContain(secret);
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
        for (const secret of [theirs.orderId, String(theirs.number)]) expect(reply.text).not.toContain(secret);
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
    await record(payment);
    await send(paying([{ secret: order.secret }], 12_000, START));
    await send({ ...order, totalPaise: 1 });
    const logged = JSON.stringify([console.info, console.warn, console.error].flatMap((log) => vi.mocked(log).mock.calls));
    for (const secret of [order.secret, payment.key, 'Asha', 'back door']) expect(logged).not.toContain(secret);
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
      for (const secret of ['Asha', 'Ravi', 'Meena', '98765', 'example.com', 'birthday', cafe.phone, cafe.phone.slice(3), '9811111111', guest.secret, offline.secret, hashSecret(offline.secret), cafe.reception, cafe.kitchen, cafe.kiosk, ...cafe.tables.map((table) => table.link)]) expect(text).not.toContain(secret);
      expect(data.bill).toEqual({ address: '12 100 Feet Road', phone: '080 4123 4567', footer: 'Come again' });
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
