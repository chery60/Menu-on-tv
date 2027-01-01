import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { getPromosRepository } from '@/features/promos/repository';
import { promoInputSchema } from '@/features/promos/schema';
import { generateToken, hashSecret } from '@/features/screens/tokens';
import type { PayMethod } from './bill';
import { loadBill, loadBills } from './billing';
import type { BillingActions } from './billing-contract';
import { unpaidTabs } from './components/studio/order-groups';
import type { CounterActions } from './counter-contract';
import type { OfflineSnapshot, SaleRefusal, SentOrder, SentPayment } from './offline-contract';
import { getOrdersRepository } from './orders-store';
import { billRows } from './print/slip';
import type { Order } from './schema';
import type { OrderingActions } from './setup-contract';
import { loadOrdersToday } from './studio';
import { boardOf, cart, dishes, editMenu, MINUTE, openCafe, pass, PRICES, sellOut, setClock, setPrice, START, tap, ticketOf, userOf, type Cafe } from './verify-harness';
import { closeStorage, openStorage, query, startPostgres, stopPostgres, storedOrders, STORES } from './verify-storage';

/**
 * QA's checks of the money in sales made without internet (MT-115, slice 1), through the real route, on both kinds of storage.
 * Numbers in brackets are lines of the PRD's "How we'll know it works"; "Back" is "What happens when the internet is back".
 * The kitchen, what is refused and what the device is told are in `verify-offline-kitchen.test.ts`.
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
const DAY = 24 * HOUR;
const iso = (time: number): string => new Date(time).toISOString();
const NAMES: Readonly<Record<string, readonly [string, string]>> = { dosa: ['mains', 'Masala dosa'], thali: ['mains', 'Thali'], biryani: ['rice', 'Biryani'], kebab: ['tandoor', 'Kebab'], chai: ['drinks', 'Chai'], lassi: ['drinks', 'Lassi'] };

let slips = 0;
const ref = (): string => `KTP-${(slips += 1)}`;
/** What the device keeps for each dish: its price as sold. */
const sold = (...wanted: string[]) => dishes(...wanted).map(({ itemId, size, quantity, note }) => ({ itemId, categoryId: NAMES[itemId][0], name: NAMES[itemId][1], nameHi: '', diet: 'veg', size, quantity, note, paise: PRICES[size ? `${itemId} ${size}` : itemId] }));
const sum = (lines: readonly { readonly paise: number; readonly quantity: number }[]): number => lines.reduce((total, line) => total + line.paise * line.quantity, 0);
const taking = (lines: ReturnType<typeof sold>, at: number, change: object = {}) => ({ kind: 'order', secret: generateToken(), ref: ref(), at: iso(at), service: 'takeaway', table: null, pickupName: '', lines, totalPaise: sum(lines), told: true, ...change });
const paying = (orders: readonly object[], seenTotalPaise: number, ways: Partial<Record<PayMethod, number>>, at: number, change: object = {}) => ({ kind: 'payment', key: generateToken(), ref: ref(), at: iso(at), orders, seenTotalPaise, discount: null, payments: Object.entries(ways).map(([method, paise]) => ({ method, paise })), told: true, ...change });

interface Answer<T> { readonly status: number; readonly data: T; readonly error: string; readonly refusal?: SaleRefusal; readonly text: string }
const answered = async <T>(response: Response): Promise<Answer<T>> => {
  const text = await response.text();
  return { ...(JSON.parse(text) as { data: T; error: string; refusal?: SaleRefusal }), status: response.status, text };
};

describe.each(STORES)('money taken without internet, on %s', (store) => {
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

  /** As the page sends it, by a clock that is `off` from ours. */
  const send = async (sale: object, off = 0): Promise<Answer<SentOrder & SentPayment>> =>
    answered(await POST(new Request('http://localhost:3000/api/studio/offline', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ version: 1, restaurantId: cafe.id, sentAt: iso(Date.now() + off), madeById: await userOf(session.token), sale }) })));
  /** Sends one that must be recorded. */
  const record = async (sale: object, off = 0): Promise<SentOrder & SentPayment> => {
    const reply = await send(sale, off);
    if (reply.status !== 200) throw new Error(`Not recorded: ${reply.status} ${reply.text}`);
    return reply.data;
  };
  const table = (index = 0) => ({ service: 'dine-in', table: { id: cafe.tables[index].id, name: cafe.tables[index].name } });
  const saved = async ({ secret }: { readonly secret: string }): Promise<Order> => {
    const order = await getOrdersRepository().bySecret(hashSecret(secret), new Date());
    if (!order) throw new Error('No such order.');
    return order;
  };
  const today = () => loadOrdersToday(cafe.restaurant, new Date());
  const rows = async () => {
    const { open, done } = await today();
    return [...open, ...done];
  };
  /** What Orders shows as still to pay: numbers by table or takeaway. */
  const toPay = async () => unpaidTabs(await today()).map((tab) => [tab.orders.map((order) => order.number), tab.totalPaise]);
  const bills = (day: string | null = null) => loadBills(cafe.restaurant, day, new Date());
  const day = (number: number): string => `2026-12-${number}`;
  /** Every order as stored, and every bill and payment of the days around these checks. */
  const books = async (): Promise<string> => JSON.stringify([await storedOrders(), await Promise.all(Array.from({ length: 13 }, (_, index) => getOrdersRepository().billDay(cafe.id, day(19 + index))))]);
  /** An order staff took on the live page. */
  const live = async (wanted: string[], change: Parameters<typeof cart>[1] = { service: 'takeaway' }) => {
    const { sent } = await actions.placeCounterOrderAction(cart(dishes(...wanted), change));
    if (!sent) throw new Error('The live page could not take the order.');
    return sent;
  };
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

  describe('a cut, then the internet is back (1)', () => {
    it('a takeaway, two rounds at a table and one payment in cash and UPI are each there once, with their references, and the day adds up', async () => {
      const takeaway = taking(sold('2 dosa', 'chai'), START + 2 * MINUTE, { pickupName: 'Asha' });
      const first = taking(sold('dosa', 'lassi'), START + 5 * MINUTE, table());
      const second = taking(sold('biryani'), START + 20 * MINUTE, table());
      const paid = paying([first, second].map(({ secret }) => ({ secret })), 44_000, { cash: 20_000, upi: 24_000 }, START + 28 * MINUTE);
      pass(30);
      const numbers = [(await record(takeaway)).number, (await record(first)).number, (await record(second)).number];
      const bill = await record(paid);

      expect((await rows()).map((row) => [row.number, row.offline?.ref, row.totalPaise, row.table, row.paid]).sort()).toEqual([
        [numbers[0], takeaway.ref, 27_000, null, false],
        [numbers[1], first.ref, 19_000, 'Table 1', true],
        [numbers[2], second.ref, 25_000, 'Table 1', true],
      ]);
      expect(new Set(numbers).size).toBe(3);
      const page = await bills();
      expect(page.bills).toMatchObject([{ billId: bill.billId, number: bill.number, orderNumbers: numbers.slice(1), totalPaise: 44_000, slip: paid.ref, createdAt: iso(START + 28 * MINUTE) }]);
      expect(page.takings).toEqual({ byMethod: { cash: 20_000, upi: 24_000, card: 0 }, takenPaise: 44_000, refundedPaise: 0, keptPaise: 44_000 });
      expect(await today()).toMatchObject({ completedCount: 3, completedPaise: 71_000 });
      expect(await toPay()).toEqual([[[numbers[0]], 27_000]]);
      expect(await saved(takeaway)).toMatchObject({ pickupName: 'Asha', placedAt: iso(START + 2 * MINUTE) });
    });

    it('two devices with sales from the same cut share no bill number, and the takings add up to the paisa for cash, UPI, card and a mix with a discount (7)', async () => {
      const sales = [
        taking(sold('2 dosa', 'chai'), START, { ref: 'KTP-1' }),
        taking(sold('dosa', 'lassi'), START, { ref: 'KTP-2' }),
        taking(sold('biryani'), START, { ref: 'QRS-1' }),
        taking(sold('2 thali Full', 'kebab'), START, { ref: 'QRS-2' }),
        taking([{ ...sold('chai')[0], quantity: 3, paise: 3_333 }], START, { ref: 'QRS-3' }),
      ];
      const of = (index: number) => [{ secret: sales[index].secret }];
      const off = (kind: string, value: number) => ({ discount: { kind, value, reason: 'Regular' } });
      const payments = [
        paying(of(0), 27_000, { cash: 27_000 }, START, { ref: 'KTP-3' }),
        paying(of(1), 19_000, { upi: 19_000 }, START, { ref: 'KTP-4' }),
        paying(of(2), 25_000, { card: 25_000 }, START, { ref: 'QRS-4' }),
        paying(of(3), 52_000, { cash: 20_000, upi: 28_100 }, START, { ref: 'QRS-5', ...off('percent', 7.5) }),
        paying(of(4), 9_999, { cash: 1, upi: 2, card: 9_873 }, START, { ref: 'QRS-6', ...off('amount', 123) }),
      ];
      pass(10);
      const orders = await Promise.all(sales.map((sale) => record(sale)));
      const made = await Promise.all(payments.map((sale) => record(sale)));
      expect(new Set(orders.map((order) => order.number)).size).toBe(5);
      expect(new Set(made.map((bill) => bill.number)).size).toBe(5);
      const page = await bills();
      expect(page.bills.map((bill) => bill.slip).sort()).toEqual(['KTP-3', 'KTP-4', 'QRS-4', 'QRS-5', 'QRS-6']);
      expect(page.takings).toMatchObject({ byMethod: { cash: 47_001, upi: 47_102, card: 34_873 }, takenPaise: 128_976, keptPaise: 128_976 });
      expect(page.bills.reduce((total, bill) => total + bill.totalPaise, 0)).toBe(128_976);
      expect(await toPay()).toEqual([]);
      expect((await saved(sales[3])).payment).toMatchObject({ billedPaise: 52_000, paidPaise: 48_100 });
    });

    it('a discount given over two orders is shared between them to the paisa', async () => {
      const [first, second] = [taking([{ ...sold('chai')[0], paise: 3_333 }], START, table()), taking([{ ...sold('chai')[0], paise: 6_667 }], START, table())];
      await record(first);
      await record(second);
      await record(paying([{ secret: first.secret }, { secret: second.secret }], 10_000, { cash: 9_899 }, START, { discount: { kind: 'amount', value: 101, reason: 'Regular' } }));
      const shares = await Promise.all([first, second].map(async (order) => (await saved(order)).payment?.paidPaise ?? 0));
      expect(shares[0] + shares[1]).toBe(9_899);
    });

    it('a bill that comes to nothing after a full discount is made, and adds nothing to the takings', async () => {
      const order = taking(sold('chai'), START);
      await record(order);
      await record(paying([{ secret: order.secret }], 3_000, {}, START, { discount: { kind: 'percent', value: 100, reason: 'On the house' } }));
      expect(await bills()).toMatchObject({ takings: { takenPaise: 0 }, bills: [{ totalPaise: 0 }] });
      expect(await toPay()).toEqual([]);
    });
  });

  describe('sent more than once (5, 6)', () => {
    it('the same order twice, then four times at the same moment, makes one order and gives the same number back', async () => {
      const order = taking(sold('dosa'), START);
      const first = await record(order);
      expect(await record(order)).toEqual(first);
      const other = taking(sold('chai'), START);
      const replies = await Promise.all([1, 2, 3, 4].map(() => record(other)));
      expect(new Set(replies.map((reply) => JSON.stringify(reply))).size).toBe(1);
      expect((await rows()).map((row) => row.number).sort()).toEqual([first.number, replies[0].number].sort());
      expect(await storedOrders()).toHaveLength(2);
    });

    it('the same payment twice, then four times at the same moment, makes one bill and gives the same number back', async () => {
      const [one, two] = [taking(sold('dosa'), START), taking(sold('chai'), START)];
      await record(one);
      await record(two);
      const payment = paying([{ secret: one.secret }], 12_000, { cash: 12_000 }, START);
      const first = await record(payment);
      expect(await record(payment)).toEqual(first);
      const other = paying([{ secret: two.secret }], 3_000, { upi: 3_000 }, START);
      const replies = await Promise.all([1, 2, 3, 4].map(() => record(other)));
      expect(new Set(replies.map((reply) => JSON.stringify(reply))).size).toBe(1);
      expect(await bills()).toMatchObject({ takings: { byMethod: { cash: 12_000, upi: 3_000, card: 0 } }, bills: [{ number: replies[0].number }, { number: first.number }] });
    });

    it('three different payments for one order at the same moment make one bill, and the others learn its number (10)', async () => {
      const order = taking(sold('dosa'), START);
      await record(order);
      const replies = await Promise.all([1, 2, 3].map(() => send(paying([{ secret: order.secret }], 12_000, { cash: 12_000 }, START))));
      expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409, 409]);
      const bill = replies.find((reply) => reply.status === 200)?.data;
      for (const reply of replies.filter((entry) => entry.status === 409)) expect(reply.refusal).toMatchObject({ kind: 'paid', billId: bill?.billId, billNumber: bill?.number });
      expect((await bills()).takings.takenPaise).toBe(12_000);
    });

    it.each(['before', 'after', 'at the same moment as'])('an order the live page sent %s the device is one order', async (when) => {
      const input = cart(dishes('dosa'), { service: 'takeaway' });
      const sale = taking(sold('dosa'), START, { secret: input.secret });
      const steps = [() => actions.placeCounterOrderAction(input), () => record(sale)];
      if (when === 'after') steps.reverse();
      if (when === 'at the same moment as') await Promise.all(steps.map((step) => step()));
      else for (const step of steps) await step();
      expect(await storedOrders()).toHaveLength(1);
      expect((await record(sale)).number).toBe((await rows())[0].number);
      expect((await actions.placeCounterOrderAction(input)).sent?.number).toBe((await rows())[0].number);
    });

    it.each(['before', 'after', 'at the same moment as'])('a payment the live page sent %s the device is one bill', async (when) => {
      const { orderId } = await live(['dosa']);
      const sale = paying([{ orderId }], 12_000, { upi: 12_000 }, Date.now());
      const request = { key: sale.key, orderIds: [orderId], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'upi' as const, paise: 12_000 }] };
      const steps = [() => actions.takePaymentAction(request), () => record(sale)];
      if (when === 'after') steps.reverse();
      if (when === 'at the same moment as') await Promise.all(steps.map((step) => step()));
      else for (const step of steps) await step();
      const page = await bills();
      expect(page.bills).toHaveLength(1);
      expect(page.takings.takenPaise).toBe(12_000);
      expect((await record(sale)).number).toBe(page.bills[0].number);
      expect((await actions.takePaymentAction(request)).bill?.number).toBe(page.bills[0].number);
    });

    it('the same secret or key with other contents changes nothing that was recorded', async () => {
      const order = taking(sold('dosa'), START);
      await record(order);
      const payment = paying([{ secret: order.secret }], 12_000, { cash: 12_000 }, START);
      await record(payment);
      const before = await books();
      await send({ ...order, lines: sold('chai'), totalPaise: 3_000, ref: 'ZZZ-9' });
      await send({ ...order, cancelled: true });
      await send({ ...payment, ref: 'ZZZ-9', payments: [{ method: 'card', paise: 12_000 }] });
      expect(await books()).toBe(before);
    });

    it('an order named twice in one payment is never charged twice', async () => {
      const order = taking(sold('dosa'), START);
      const { orderId } = await record(order);
      for (const orders of [[{ orderId }, { orderId }], [{ orderId }, { secret: order.secret }], [{ secret: order.secret }, { secret: order.secret }]]) {
        const reply = await send(paying(orders, 24_000, { cash: 24_000 }, START));
        expect([reply.status >= 400 && reply.status < 500, (await bills()).takings.takenPaise]).toEqual([true, 0]);
      }
    });
  });

  describe('orders from before the cut (9)', () => {
    it('one is paid in it: one bill for that order, at the time it was paid', async () => {
      const { orderId, number } = await live(['dosa', 'chai']);
      const paid = paying([{ orderId }], 15_000, { card: 15_000 }, START + 10 * MINUTE);
      pass(30);
      await record(paid);
      expect((await bills()).bills).toMatchObject([{ orderNumbers: [number], totalPaise: 15_000, createdAt: iso(START + 10 * MINUTE), methods: ['card'], slip: paid.ref }]);
      expect(await toPay()).toEqual([]);
    });

    it('a table’s other round is left out of the bill and is still to pay (ADR-014, A payment)', async () => {
      const first = await live(['dosa'], { tableId: cafe.tables[0].id });
      const later = await live(['chai'], { tableId: cafe.tables[0].id });
      await record(paying([{ orderId: first.orderId }], 12_000, { cash: 12_000 }, START));
      expect((await bills()).bills).toMatchObject([{ orderNumbers: [first.number], totalPaise: 12_000 }]);
      expect(await toPay()).toEqual([[[later.number], 3_000]]);
      await record(paying([{ orderId: later.orderId }], 3_000, { cash: 3_000 }, START));
      expect(await toPay()).toEqual([]);
    });

    it('one from before the cut and one from it go on one bill', async () => {
      const before = await live(['dosa'], { tableId: cafe.tables[0].id });
      const during = taking(sold('chai'), START, table());
      const { number } = await record(during);
      await record(paying([{ orderId: before.orderId }, { secret: during.secret }], 15_000, { cash: 15_000 }, START));
      expect((await bills()).bills).toMatchObject([{ orderNumbers: [before.number, number], totalPaise: 15_000, table: 'Table 1' }]);
    });
  });

  describe('Needs a look (10, 11, 12)', () => {
    /** Refused with these details, and nothing recorded. */
    const refused = async (sale: object, refusal: SaleRefusal): Promise<void> => {
      const before = await books();
      const reply = await send(sale);
      expect([reply.status, reply.refusal]).toEqual([409, refusal]);
      expect(reply.error).toMatch(/\w+/);
      expect(await books()).toBe(before);
    };

    it('already paid on another device: says which order and which bill, and the bill opens', async () => {
      const orders = [await live(['dosa'], { tableId: cafe.tables[0].id }), await live(['chai'], { tableId: cafe.tables[0].id })];
      const ids = orders.map(({ orderId }) => ({ orderId }));
      const bill = await record(paying(ids, 15_000, { cash: 15_000 }, START));
      await refused(paying(ids, 15_000, { upi: 15_000 }, START), { kind: 'paid', orderNumber: orders[0].number, billId: bill.billId, billNumber: bill.number });
      expect((await loadBill(cafe.restaurant, bill.billId))?.bill.number).toBe(bill.number);
      const third = taking(sold('lassi'), START, table());
      const { number } = await record(third);
      await refused(paying([...ids, { secret: third.secret }], 22_000, { upi: 22_000 }, START), { kind: 'paid', orderNumber: orders[0].number, billId: bill.billId, billNumber: bill.number });
      expect(await toPay()).toEqual([[[number], 7_000]]);
    });

    it('marked paid before there were bills: says which order, and that there is no bill (offline-contract, paid)', async () => {
      const { orderId, number } = await live(['dosa']);
      await getOrdersRepository().change(cafe.id, [orderId], (order) => ({ ...order, paidAt: iso(START) }), new Date());
      await refused(paying([{ orderId }], 12_000, { cash: 12_000 }, START), { kind: 'paid', orderNumber: number, billId: null, billNumber: null });
    });

    it('the kitchen ran out of a dish: says what the order comes to now', async () => {
      const { orderId, number } = await live(['dosa', 'chai']);
      const [dosa] = ticketOf((await boardOf(cafe.kitchen)).data, number).lines.filter((line) => line.itemId === 'dosa');
      await tap(cafe.kitchen, { type: 'unavailable', lineId: dosa.id });
      await refused(paying([{ orderId }], 15_000, { upi: 15_000 }, START), { kind: 'amount', orderNumbers: [number], totalPaise: 3_000 });
      expect(await toPay()).toEqual([[[number], 3_000]]);
    });

    it('staff added a dish on another device: says what the order comes to now', async () => {
      const { orderId, number } = await live(['dosa']);
      await actions.changeOrderAction({ orderId, key: 'more', add: dishes('chai'), remove: [], seenTotalPaise: 15_000 });
      await refused(paying([{ orderId }], 12_000, { cash: 12_000 }, START), { kind: 'amount', orderNumbers: [number], totalPaise: 15_000 });
    });

    it('cancelled after it was paid in the cut: says which order', async () => {
      const { orderId, number } = await live(['dosa']);
      await actions.moveOrderAction({ type: 'cancel', orderId, reason: 'Too busy' });
      await refused(paying([{ orderId }], 12_000, { cash: 12_000 }, START), { kind: 'cancelled', orderNumber: number });
    });

    it('a discount staff may not give waits; the same sale goes through once an owner sends it, or allows it', async () => {
      const orders = [await live(['dosa']), await live(['dosa'])];
      const [one, two] = orders.map(({ orderId }) => paying([{ orderId }], 12_000, { cash: 10_800 }, START, { discount: { kind: 'percent', value: 10, reason: 'Regular' } }));
      await asStaff();
      const staff = session.token;
      await refused(one, { kind: 'discount' });
      await refused(two, { kind: 'discount' });
      session.token = cafe.token;
      await record(one);
      expect(await actions.setStaffDiscountsAction(true)).toMatchObject({ status: 'ok' });
      session.token = staff;
      await record(two);
      expect((await bills()).takings.byMethod.cash).toBe(21_600);
    });

    it('a discount already recorded gives the same bill back to staff who may no longer give one (6)', async () => {
      await asStaff();
      const staff = session.token;
      session.token = cafe.token;
      await actions.setStaffDiscountsAction(true);
      const { orderId } = await live(['dosa']);
      const sale = paying([{ orderId }], 12_000, { cash: 10_800 }, START, { discount: { kind: 'percent', value: 10, reason: 'Regular' } });
      session.token = staff;
      const first = await record(sale);
      session.token = cafe.token;
      await actions.setStaffDiscountsAction(false);
      session.token = staff;
      expect(await record(sale)).toEqual(first);
    });

    it('a payment that comes before its order asks for the order first, and goes through after it', async () => {
      const order = taking(sold('dosa'), START);
      const payment = paying([{ secret: order.secret }], 12_000, { cash: 12_000 }, START);
      await refused(payment, { kind: 'order-first' });
      await record(order);
      await record(payment);
      expect((await bills()).takings.takenPaise).toBe(12_000);
    });

    it.each([['less', 11_999], ['more', 12_001]])('money that is %s than the bill is refused, and nothing is recorded', async (_name, cash) => {
      const order = taking(sold('dosa'), START);
      await record(order);
      const before = await books();
      const { status } = await send(paying([{ secret: order.secret }], 12_000, { cash }, START));
      expect(status >= 400 && status < 500).toBe(true);
      expect(await books()).toBe(before);
    });
  });

  describe('the day and the time of a sale (13, 19)', () => {
    it('sold at 3:55 am and sent at 4:10, it counts in the day before, with that day’s next number', async () => {
      setClock(ist(30, '03:30'));
      const last = await live(['chai']);
      const order = taking(sold('dosa'), ist(30, '03:55'));
      const payment = paying([{ secret: order.secret }], 12_000, { cash: 12_000 }, ist(30, '03:57'));
      setClock(ist(30, '04:10'));
      expect((await record(order)).number).toBe(last.number + 1);
      await record(payment);
      expect(await saved(order)).toMatchObject({ businessDay: day(29), placedAt: iso(ist(30, '03:55')) });
      expect((await bills(day(29))).takings.takenPaise).toBe(12_000);
      expect(await bills(day(30))).toMatchObject({ takings: { takenPaise: 0 }, bills: [] });
      expect(await today()).toMatchObject({ completedCount: 0, completedPaise: 0 });
    });

    it('an order from 3:50 am paid at 4:05 is the day before’s order and the new day’s money', async () => {
      const order = taking(sold('dosa'), ist(30, '03:50'));
      setClock(ist(30, '04:10'));
      await record(order);
      await record(paying([{ secret: order.secret }], 12_000, { cash: 12_000 }, ist(30, '04:05')));
      expect((await saved(order)).businessDay).toBe(day(29));
      expect((await bills(day(29))).takings.takenPaise).toBe(0);
      expect((await bills(day(30))).takings.takenPaise).toBe(12_000);
    });

    it.each([
      ['an evening’s, the next morning', ist(29, '21:00'), ist(30, '09:00'), day(29)],
      ['one from 6 days back', ist(23, '21:00'), ist(29, '21:30'), day(23)],
    ])('%s is recorded on the day it was made, and what is unpaid is still to pay', async (_name, at, sentAt, on) => {
      const [paid, unpaid] = [taking(sold('dosa'), at), taking(sold('chai'), at)];
      setClock(sentAt);
      await record(paid);
      const { number } = await record(unpaid);
      await record(paying([{ secret: paid.secret }], 12_000, { upi: 12_000 }, at + 5 * MINUTE));
      expect((await saved(paid)).businessDay).toBe(on);
      expect(await bills(on)).toMatchObject({ takings: { byMethod: { upi: 12_000 } }, bills: [{ createdAt: iso(at + 5 * MINUTE) }] });
      expect((await bills()).takings.takenPaise).toBe(0);
      expect(await today()).toMatchObject({ completedCount: 0, completedPaise: 0 });
      // Back, The kitchen: "An unpaid order stays under what is to pay."
      expect(await toPay()).toEqual([[[number], 3_000]]);
      const snapshot = await answered<OfflineSnapshot>(await GET(new Request('http://localhost:3000/api/studio/offline')));
      expect(snapshot.data.unpaid.map((order) => order.number)).toEqual([number]);
      pass(6 * 60);
      expect(await toPay()).toEqual([[[number], 3_000]]);
      await record(paying([{ secret: unpaid.secret }], 3_000, { cash: 3_000 }, Date.now()));
      expect(await toPay()).toEqual([]);
    });

    it('an evening payment for an order from before the cut, sent the next morning, is on the evening’s day', async () => {
      setClock(ist(29, '20:30'));
      const { orderId } = await live(['dosa']);
      setClock(ist(30, '09:00'));
      await record(paying([{ orderId }], 12_000, { cash: 12_000 }, ist(29, '21:00')));
      expect(await bills(day(29))).toMatchObject({ takings: { takenPaise: 12_000 }, bills: [{ createdAt: iso(ist(29, '21:00')) }] });
      expect((await rows()).filter((row) => row.refundDue)).toEqual([]);
    });

    it('one from 8 days back counts on the day 7 days ago (Back, As it was sold)', async () => {
      const order = taking(sold('dosa'), START - 8 * DAY);
      await record(order);
      await record(paying([{ secret: order.secret }], 12_000, { cash: 12_000 }, START - 8 * DAY));
      const { placedAt, businessDay } = await saved(order);
      expect(Date.parse(placedAt)).toBeGreaterThanOrEqual(START - 7 * DAY);
      expect(businessDay).toBe(day(22));
      expect((await bills(day(22))).takings.takenPaise).toBe(12_000);
    });

    it.each([['3 hours fast', 3 * HOUR], ['3 hours slow', -3 * HOUR], ['a day fast', DAY], ['a day slow', -DAY]])('with the device’s clock %s, the sale has the right time and day', async (_name, off) => {
      const [at, now] = [ist(29, '13:10'), ist(29, '13:20')];
      const order = taking(sold('dosa'), at + off);
      setClock(now);
      await record(order, off);
      await record(paying([{ secret: order.secret }], 12_000, { cash: 12_000 }, at + MINUTE + off), off);
      expect(await saved(order)).toMatchObject({ placedAt: iso(at), businessDay: day(29) });
      expect(await bills(day(29))).toMatchObject({ takings: { takenPaise: 12_000 }, bills: [{ createdAt: iso(at + MINUTE) }] });
    });

    it('a sale is never in the future, whatever the device says', async () => {
      const order = taking(sold('dosa'), START + 5 * HOUR);
      await record(order);
      await record(paying([{ secret: order.secret }], 12_000, { cash: 12_000 }, START + 400 * DAY));
      expect(Date.parse((await saved(order)).placedAt)).toBeLessThanOrEqual(START);
      expect(Date.parse((await bills()).bills[0].createdAt)).toBeLessThanOrEqual(START);
    });
  });

  describe('as it was sold (4, 16)', () => {
    it.each([
      ['sold out', () => sellOut(cafe, 'dosa')],
      ['hidden', () => editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((entry) => ({ ...entry, items: entry.items.map((item) => (item.id === 'dosa' ? { ...item, hidden: true } : item)) })) }))],
      ['taken off the menu', () => editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((entry) => ({ ...entry, items: entry.items.filter((item) => item.id !== 'dosa') })) }))],
    ])('a dish %s since is recorded and paid at the price the guest paid', async (_name, change) => {
      const order = taking(sold('dosa', 'chai'), START);
      await change();
      const { number } = await record(order);
      await record(paying([{ secret: order.secret }], 15_000, { cash: 15_000 }, START));
      expect((await rows()).find((row) => row.number === number)).toMatchObject({ totalPaise: 15_000, paid: true, dishes: [{ text: '1 × Masala dosa' }, { text: '1 × Chai' }] });
      expect((await bills()).bills).toMatchObject([{ totalPaise: 15_000 }]);
    });

    it('a dish repriced since keeps its price, and the order says the price differs; one that wasn’t says nothing', async () => {
      const [old, same] = [taking(sold('dosa'), START), taking(sold('chai'), START)];
      await setPrice(cafe, 'dosa', 15_000);
      await record(old);
      await record(same);
      const shown = await rows();
      expect(shown.find((row) => row.offline?.ref === old.ref)).toMatchObject({ totalPaise: 12_000, offline: { pricesDiffer: true } });
      expect(shown.find((row) => row.offline?.ref === same.ref)).toMatchObject({ totalPaise: 3_000, offline: { pricesDiffer: false } });
    });

    it('a happy hour’s price is kept, though the sale reaches us after it ended (4)', async () => {
      const promo = await getPromosRepository().create(cafe.id, promoInputSchema.parse({ template: 'happy-hour', dishes: [{ itemId: 'lassi', size: '' }], dealPaise: 5_000, headline: 'Lassi hour', daypart: { from: 13 * 60, to: 14 * 60, days: [0, 1, 2, 3, 4, 5, 6] } }), new Date());
      const deal = { id: promo.id, name: 'Lassi hour', menuPaise: 7_000 };
      const order = taking([{ ...sold('lassi')[0], paise: 5_000, deal } as ReturnType<typeof sold>[number]], START + 50 * MINUTE);
      pass(75);
      await record(order);
      expect((await rows())[0]).toMatchObject({ totalPaise: 5_000, offline: { pricesDiffer: false } });
      await record(paying([{ secret: order.secret }], 5_000, { cash: 5_000 }, START + 55 * MINUTE));
      const [{ billId }] = (await bills()).bills;
      expect((await loadBill(cafe.restaurant, billId))?.bill.lines).toEqual([{ name: 'Lassi', size: '', quantity: 1, paise: 5_000, deal: { name: 'Lassi hour', menuPaise: 7_000 } }]);
    });
  });

  describe('what is kept and shown', () => {
    it('Orders, Bills and the printed bill show the reference beside the real number (Back, The number comes now)', async () => {
      const order = taking(sold('dosa'), START, { ref: 'KTP-41' });
      const { number } = await record(order);
      const { billId, number: billNumber } = await record(paying([{ secret: order.secret }], 12_000, { cash: 12_000 }, START, { ref: 'KTP-42' }));
      expect((await rows())[0]).toMatchObject({ number, offline: { ref: 'KTP-41' } });
      expect((await bills()).bills[0]).toMatchObject({ number: billNumber, slip: 'KTP-42' });
      const { slip } = await actions.billSlipAction(billId);
      const printed = slip ? billRows(slip) : [];
      expect(printed).toContainEqual(expect.objectContaining({ left: `Bill ${billNumber}` }));
      expect(printed).toContainEqual(expect.objectContaining({ text: expect.stringMatching(/\bKTP-42$/) }));
    });

    it('a sale made online has no reference', async () => {
      const { orderId } = await live(['dosa']);
      await actions.takePaymentAction({ key: 'online', orderIds: [orderId], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] });
      expect((await rows())[0].offline).toBeUndefined();
      expect((await bills()).bills[0].slip).toBeUndefined();
    });

    it('a bill and its payments can’t be changed or deleted, and a refund adds to them (Data it touches)', async () => {
      const order = taking(sold('dosa'), START, { told: false });
      const { orderId } = await record(order);
      const { billId } = await record(paying([{ secret: order.secret }], 12_000, { cash: 12_000 }, START));
      const before = await loadBill(cafe.restaurant, billId);
      if (store === 'Postgres') for (const change of ['UPDATE bills SET number = 99', 'DELETE FROM bills', 'UPDATE bill_payments SET paise = 1', 'DELETE FROM bill_payments']) await expect(query(`${change} WHERE restaurant_id = '${cafe.id}'`)).rejects.toThrow();
      expect(await actions.moveOrderAction({ type: 'cancel', orderId, reason: 'Spilled' })).toMatchObject({ status: 'ok' });
      pass(1);
      expect(await actions.moveOrderAction({ type: 'refunded', orderId, amountPaise: 12_000, method: 'cash', key: 'back' })).toMatchObject({ status: 'ok' });
      const after = await loadBill(cafe.restaurant, billId);
      expect(after?.bill).toEqual(before?.bill);
      expect(after?.payments.map(({ kind, paise }) => [kind, paise])).toEqual([['payment', 12_000], ['refund', 12_000]]);
      expect((await bills()).takings.keptPaise).toBe(0);
    });
  });
});
