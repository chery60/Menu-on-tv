import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { getPromosRepository } from '@/features/promos/repository';
import { promoInputSchema, type PromoInput } from '@/features/promos/schema';
import { generateToken, hashSecret } from '@/features/screens/tokens';
import { loadBill, loadBills } from './billing';
import type { BillingActions } from './billing-contract';
import type { CounterActions } from './counter-contract';
import type { SaleRefusal, SentOrder, SentPayment } from './offline-contract';
import { loadOfflineSnapshot } from './offline-sales';
import { menuAt, orderSale } from './offline/selling';
import { getOrdersRepository } from './orders-store';
import { billRows } from './print/slip';
import type { OrderingActions } from './setup-contract';
import { loadOrdersToday } from './studio';
import { boardOf, cart, dishes, linesOf, MINUTE, openCafe, pass, PRICES, setClock, setPrice, START, statusOf, tap, ticketOf, userOf, type Cafe } from './verify-harness';
import { closeStorage, openStorage, query, startPostgres, stopPostgres, storedOrders, STORES } from './verify-storage';

/**
 * QA's checks of what an owner can see of a sale made without internet, and of what a dishonest member of staff could try
 * with a hand-made request (MT-115; PRD "As it was sold", checks 4, 12, 13, 19, 21 and 22; ADR-014 "The owner can see what
 * was odd"), through the real route, on both kinds of storage.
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

/** A time in Bengaluru in December 2026. START is 1:00 pm on the 29th. */
const ist = (day: number, time: string): number => Date.parse(`2026-12-${day}T${time}:00+05:30`);
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const iso = (time: number): string => new Date(time).toISOString();
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

const NAMES: Readonly<Record<string, readonly [string, string]>> = { dosa: ['mains', 'Masala dosa'], thali: ['mains', 'Thali'], biryani: ['rice', 'Biryani'], chai: ['drinks', 'Chai'], lassi: ['drinks', 'Lassi'] };
interface Line { readonly itemId: string; readonly categoryId: string; readonly name: string; readonly nameHi: string; readonly diet: string; readonly size: string; readonly quantity: number; readonly note: string; readonly paise: number; readonly deal?: { readonly id: string; readonly name: string; readonly menuPaise: number } }
let slips = 0;
const ref = (): string => `KTP-${(slips += 1)}`;
const sold = (...wanted: string[]): Line[] => dishes(...wanted).map(({ itemId, size, quantity, note }) => ({ itemId, categoryId: NAMES[itemId][0], name: NAMES[itemId][1], nameHi: '', diet: 'veg', size, quantity, note, paise: PRICES[size ? `${itemId} ${size}` : itemId] }));
/** The same dish with something else said about it. */
const but = (wanted: string, change: Partial<Line>): Line[] => sold(wanted).map((line) => ({ ...line, ...change }));
const taking = (lines: readonly Line[], at: number, change: object = {}) => ({ kind: 'order', secret: generateToken(), ref: ref(), at: iso(at), service: 'takeaway', table: null, pickupName: '', lines, totalPaise: lines.reduce((sum, line) => sum + line.paise * line.quantity, 0), told: true, ...change });
const paying = (orders: readonly object[], total: number, at: number, change: object = {}) => ({ kind: 'payment', key: generateToken(), ref: ref(), at: iso(at), orders, seenTotalPaise: total, discount: null, payments: [{ method: 'cash', paise: total }], told: true, ...change });
const TENTH = { discount: { kind: 'percent', value: 10, reason: 'Friend' }, payments: [{ method: 'cash', paise: 10_800 }] };

interface Answer { readonly status: number; readonly data: SentOrder & SentPayment; readonly error: string; readonly refusal?: SaleRefusal }

describe.each(STORES)('what an owner can see of a sale made without internet, on %s', (store) => {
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

  /** `change` is what a hand-made request says beside the sale, or instead of what the page would. */
  const send = async (sale: object, change: object = {}): Promise<Answer> => {
    const response = await POST(new Request('http://localhost:3000/api/studio/offline', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ version: 1, restaurantId: cafe.id, sentAt: iso(Date.now()), madeById: await userOf(session.token), sale, ...change }) }));
    return { ...((await response.json()) as Omit<Answer, 'status'>), status: response.status };
  };
  const record = async (sale: object, change: object = {}): Promise<SentOrder & SentPayment> => {
    const reply = await send(sale, change);
    if (reply.status !== 200) throw new Error(`Not recorded: ${reply.status} ${JSON.stringify(reply)}`);
    return reply.data;
  };
  const stored = async (secret: string) => {
    const order = await getOrdersRepository().bySecret(hashSecret(secret), new Date());
    if (!order) throw new Error('No such order.');
    return order;
  };
  const rows = async () => {
    const { open, done } = await loadOrdersToday(cafe.restaurant, new Date());
    return [...open, ...done];
  };
  const row = async (orderId: string) => (await rows()).find((entry) => entry.orderId === orderId);
  const billsOf = async (day: string | null = null) => (await loadBills(cafe.restaurant, day, new Date())).bills;
  const billOf = async (billId: string) => (await loadBill(cafe.restaurant, billId))?.bill;
  const live = async (wanted = 'dosa') => {
    const { sent } = await actions.placeCounterOrderAction(cart(dishes(wanted), { service: 'takeaway' }));
    if (!sent) throw new Error('The live page could not take the order.');
    return sent;
  };
  const payLive = (orderId: string, paise: number) => actions.takePaymentAction({ key: generateToken(), orderIds: [orderId], leftOutIds: [], seenTotalPaise: paise, discount: null, payments: [{ method: 'cash', paise }] });
  const promo = (change: Partial<PromoInput>) => getPromosRepository().create(cafe.id, promoInputSchema.parse({ template: 'happy-hour', dishes: [{ itemId: 'lassi', size: '' }], dealPaise: 5_000, headline: 'Lassi hour', daypart: { from: 0, to: 23 * 60 + 59, days: EVERY_DAY }, ...change }), new Date());
  const atDeal = (id: string, change: Partial<Line> = {}): Line[] => but('lassi', { paise: 5_000, deal: { id, name: 'Lassi hour', menuPaise: 7_000 }, ...change });
  /** Sells it, takes the money, and says what the order and the bill tell the owner. */
  const marks = async (lines: readonly Line[], at = Date.now()) => {
    const order = taking(lines, at);
    const { orderId } = await record(order);
    const { billId } = await record(paying([{ secret: order.secret }], order.totalPaise, at));
    return [(await row(orderId))?.offline?.pricesDiffer === true, (await billsOf()).find((bill) => bill.billId === billId)?.pricesDiffer === true, (await billOf(billId))?.pricesDiffer === true];
  };
  const MARKED = [true, true, true];
  const PLAIN = [false, false, false];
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

  describe('a price or a name that wasn’t the menu’s (22)', () => {
    it.each<[string, () => Line[]]>([
      ['one dish', () => sold('dosa')],
      ['several, one of them twice on the order', () => sold('2 dosa', 'chai', 'dosa: no onion')],
      ['a dish with sizes', () => sold('thali Half', 'thali Full')],
    ])('sold as the menu had it isn’t marked: %s', async (_name, lines) => {
      expect(await marks(lines())).toEqual(PLAIN);
    });

    it.each<[string, () => Line[]]>([
      ['cheaper by a paisa', () => but('dosa', { paise: 11_999 })],
      ['for nothing', () => [...but('dosa', { paise: 0 }), ...sold('chai')]],
      ['dearer', () => but('dosa', { paise: 20_000 })],
      ['two wrong prices that come to the right total', () => [...but('dosa', { paise: 11_000 }), ...but('chai', { paise: 4_000 })]],
      ['one wrong price hidden among right ones', () => [...sold('biryani', '3 chai', 'lassi'), ...but('dosa', { paise: 11_000 })]],
      ['the cheap dish’s price and id under the dear dish’s name', () => but('chai', { name: 'Biryani' })],
      ['the dear dish’s id and price under another name', () => but('biryani', { name: 'Chai' })],
      ['the name with a letter that only looks the same', () => but('chai', { name: 'Chаi' })],
      ['a full plate at the price of a half', () => but('thali Full', { paise: 9_000 })],
      ['a size the dish hasn’t got', () => but('dosa', { size: 'Large' })],
      ['no size where the menu has two', () => but('thali Half', { size: '' })],
      ['a dish we don’t have', () => but('chai', { itemId: 'made-up' })],
      ['a deal we don’t have, with the menu’s real price beside it', () => atDeal('made-up')],
      ['a deal we don’t have, that says the menu charged less', () => but('lassi', { paise: 5_000, deal: { id: 'made-up', name: 'Lassi hour', menuPaise: 5_000 } })],
    ])('is marked on the order, in Bills and on the bill: %s', async (_name, lines) => {
      expect(await marks(lines())).toEqual(MARKED);
    });

    it('is marked with the Hindi name of another dish, which the kitchen reads', async () => {
      expect(await marks(but('chai', { nameHi: 'बिरयानी' }))).toEqual(MARKED);
    });

    // Decided on 31 December (the PRD's "As it was sold"): compared with the menu when the sale reaches us, so an honest one from before a price change says so too.
    it('is marked when the owner changes the price before it is sent, though it was sold as the menu had it', async () => {
      const order = taking(sold('dosa'), START);
      pass(5);
      await setPrice(cafe, 'dosa', 15_000);
      const { orderId } = await record(order);
      expect(await row(orderId)).toMatchObject({ totalPaise: order.totalPaise, offline: { pricesDiffer: true } });
    });

    it('what the request itself says about being marked, or about when it came, counts for nothing', async () => {
      const lie = { pricesDiffer: false, receivedAt: iso(START - 5 * HOUR), offline: { ref: 'KTP-1', pricesDiffer: false, receivedAt: iso(START - 5 * HOUR) } };
      const order = taking(but('dosa', { paise: 1_000 }), START - 4 * HOUR, lie);
      const { orderId } = await record(order, lie);
      const { billId } = await record(paying([{ secret: order.secret }], 1_000, START - 4 * HOUR, { ...lie, slip: 'ABC-9' }), lie);
      expect((await row(orderId))?.offline).toMatchObject({ ref: order.ref, pricesDiffer: true, receivedAt: iso(START) });
      expect(await billOf(billId)).toMatchObject({ pricesDiffer: true, receivedAt: iso(START) });
    });

    it('stays while the order is cooked, served, added to and paid on the live page', async () => {
      const order = taking(but('dosa', { paise: 1_000 }), START, { told: false });
      const { orderId, number } = await record(order);
      const differs = async () => (await row(orderId))?.offline?.pricesDiffer;
      const ticket = async () => ticketOf((await boardOf(cafe.kitchen)).data, number);
      expect(await differs()).toBe(true);
      await tap(cafe.kitchen, { type: 'start', lineIds: linesOf(await ticket()) });
      expect(await differs()).toBe(true);
      expect(await actions.changeOrderAction({ orderId, key: 'more', add: dishes('chai'), remove: [], seenTotalPaise: 4_000 })).toMatchObject({ status: 'ok' });
      expect(await differs()).toBe(true);
      const paid = await payLive(orderId, 4_000);
      expect(paid).toMatchObject({ status: 'ok' });
      expect(await differs()).toBe(true);
      expect((await billOf(paid.bill?.billId ?? ''))?.pricesDiffer).toBe(true);
    });

    it('marks a bill when any one of its orders is marked, and not the next bill', async () => {
      const at = { service: 'dine-in', table: { id: cafe.tables[0].id, name: cafe.tables[0].name } };
      const [fair, cheap] = [taking(sold('chai'), START, at), taking(but('dosa', { paise: 1_000 }), START, at)];
      for (const order of [fair, cheap]) await record(order);
      const { billId } = await record(paying([fair, cheap].map(({ secret }) => ({ secret })), 4_000, START));
      expect((await billOf(billId))?.pricesDiffer).toBe(true);
      expect(await marks(sold('chai'))).toEqual(PLAIN);
    });

    it('can’t be washed off by sending the order again at the right price', async () => {
      const cheap = taking(but('dosa', { paise: 1_000 }), START);
      const { orderId } = await record(cheap);
      await record({ ...cheap, lines: sold('dosa'), totalPaise: 12_000 });
      expect(await row(orderId)).toMatchObject({ totalPaise: 1_000, offline: { pricesDiffer: true } });
    });

    it('is still on the bill once the order is deleted after 30 days', async () => {
      const order = taking(but('dosa', { paise: 1_000 }), START - 3 * HOUR);
      await record(order);
      const { billId } = await record(paying([{ secret: order.secret }], 1_000, START - 3 * HOUR));
      setClock(START + 31 * DAY);
      await getOrdersRepository().sweep(new Date());
      expect(await storedOrders()).toEqual([]);
      expect(await billOf(billId)).toMatchObject({ pricesDiffer: true, receivedAt: iso(START) });
      expect(await billsOf('2026-12-29')).toMatchObject([{ billId, pricesDiffer: true, receivedAt: iso(START) }]);
    });

    it('is on neither the guest’s paper nor the guest’s own page (Design, On Orders and Bills)', async () => {
      const order = taking(but('dosa', { paise: 1_000 }), START - 3 * HOUR);
      await record(order);
      const guest = await statusOf(order.secret);
      expect(guest.status).toBe(200);
      expect(guest.text).not.toMatch(/pricesDiffer|receivedAt|differ/);
      const { billId } = await record(paying([{ secret: order.secret }], 1_000, START - 3 * HOUR));
      const { slip } = await actions.billSlipAction(billId);
      if (!slip) throw new Error('No slip.');
      expect(JSON.stringify(billRows(slip))).not.toMatch(/differ|arrived|your menu/i);
    });
  });

  describe('a deal (4, 22)', () => {
    /** 4 to 6 pm. */
    const hours = { daypart: { from: 16 * 60, to: 18 * 60, days: EVERY_DAY } };

    it('inside its hours isn’t marked, though it is sent after they ended, or the next morning', async () => {
      const { id } = await promo(hours);
      setClock(ist(29, '19:00'));
      expect(await marks(atDeal(id), ist(29, '16:00'))).toEqual(PLAIN);
      expect(await marks(atDeal(id), ist(29, '17:59'))).toEqual(PLAIN);
      setClock(ist(30, '09:00'));
      const order = taking(atDeal(id), ist(29, '17:30'));
      const { orderId } = await record(order);
      expect((await row(orderId))?.offline?.pricesDiffer).toBe(false);
    });

    it.each([['before it starts', '15:58'], ['well after it ended', '18:10'], ['in the evening', '20:30']])('sold %s is marked, though it is on when we get it', async (_name, time) => {
      const { id } = await promo(hours);
      const at = ist(29, time);
      // Sent in the next day's happy hour.
      setClock(ist(30, '16:30'));
      const { orderId } = await record(taking(atDeal(id), at));
      expect((await row(orderId))?.offline?.pricesDiffer).toBe(true);
    });

    it('goes by the restaurant’s clock, not the device’s, when that is 3 hours or a day wrong (19)', async () => {
      const { id } = await promo(hours);
      setClock(ist(29, '20:00'));
      for (const off of [-3 * HOUR, 3 * HOUR, -DAY, DAY]) {
        const said = async (time: string) => {
          const order = taking(atDeal(id), ist(29, time) + off);
          await record(order, { sentAt: iso(Date.now() + off) });
          return (await stored(order.secret)).offline?.pricesDiffer;
        };
        expect([off, await said('17:00'), await said('19:00')]).toEqual([off, false, true]);
      }
    });

    it('is marked on a day the deal isn’t on, and after its last day', async () => {
      // 29 December 2026 is a Tuesday.
      const weekend = await promo({ daypart: { from: 0, to: 23 * 60 + 59, days: [0, 6] } });
      const over = await promo({ endsAt: '2026-12-29T13:30' });
      setClock(ist(29, '15:00'));
      expect(await marks(atDeal(weekend.id))).toEqual(MARKED);
      expect(await marks(atDeal(over.id), ist(29, '13:20'))).toEqual(PLAIN);
      expect(await marks(atDeal(over.id), ist(29, '14:00'))).toEqual(MARKED);
    });

    it('is marked when the price isn’t the deal’s, or it is on another dish', async () => {
      const { id } = await promo({});
      expect(await marks(atDeal(id))).toEqual(PLAIN);
      expect(await marks(atDeal(id, { paise: 4_000 }))).toEqual(MARKED);
      expect(await marks(but('biryani', { paise: 5_000, deal: { id, name: 'Lassi hour', menuPaise: 25_000 } }))).toEqual(MARKED);
      expect(await marks(atDeal(id, { deal: { id, name: 'Lassi hour', menuPaise: 5_000 } }))).toEqual(MARKED);
    });

    it('whatever the counter sells by its own menu isn’t marked, with deals that overlap, start and end (4)', async () => {
      const combo = { template: 'combo' as const, dealPaise: 13_000 };
      await promo({ ...combo, dishes: [{ itemId: 'dosa', size: '' }, { itemId: 'chai', size: '' }], headline: 'Dosa and chai' });
      await promo({ ...combo, dealPaise: 17_500, dishes: [{ itemId: 'thali', size: 'Full' }, { itemId: 'chai', size: '' }, { itemId: 'lassi', size: '' }], headline: 'Big lunch', daypart: { from: 14 * 60, to: 15 * 60, days: EVERY_DAY } });
      await promo({ ...hours, dealPaise: 5_500 });
      await promo({ ...hours, dealPaise: 11_111, dishes: [{ itemId: 'dosa', size: '' }], headline: 'Dosa hour' });
      const snapshot = await loadOfflineSnapshot(cafe.restaurant, false, new Date());
      const choices = ['dosa', 'chai', 'lassi', 'biryani', 'thali Half', 'thali Full'];
      let deals = 0;
      const wrong: string[] = [];
      setClock(ist(29, '22:00'));
      for (let n = 0; n < 60; n += 1) {
        const at = new Date(START + ((n * 7) % 420) * MINUTE);
        const wanted = choices.filter((_, index) => (n >> index) % 2 === 1 || index === n % 6).map((dish, index) => `${1 + ((n + index) % 4)} ${dish}`);
        const made = orderSale(dishes(...wanted).map((line) => ({ ...line, name: '' })), menuAt(snapshot, at), { secret: generateToken(), service: 'takeaway', tableId: '', pickupName: '', now: at });
        if (!made) throw new Error('The counter could not sell it.');
        deals += made.lines.filter((line) => line.deal).length;
        await record({ ...made, ref: ref(), told: true });
        if ((await stored(made.secret)).offline?.pricesDiffer) wrong.push(`${iso(at.getTime())} ${wanted.join(', ')}`);
      }
      expect(wrong).toEqual([]);
      expect(deals).toBeGreaterThan(40);
    });

    it('a combo’s price needs every dish of the combo', async () => {
      const { id } = await promo({ template: 'combo', dishes: [{ itemId: 'dosa', size: '' }, { itemId: 'chai', size: '' }], dealPaise: 13_000, headline: 'Lunch' });
      const deal = (menuPaise: number) => ({ id, name: 'Lunch', menuPaise });
      const [dosa] = but('dosa', { paise: 10_400, deal: deal(12_000) });
      const [chai] = but('chai', { paise: 2_600, deal: deal(3_000) });
      expect(await marks([dosa, chai])).toEqual(PLAIN);
      expect(await marks([dosa])).toEqual(MARKED);
      expect(await marks([dosa, chai, dosa])).toEqual(MARKED);
    });
  });

  describe('when it reached us (22)', () => {
    it.each([['right', 0], ['3 hours slow', -3 * HOUR], ['a day fast', DAY]])('is by our clock on the order and the bill when the device’s is %s, and sending it again doesn’t move it', async (_name, off) => {
      const order = taking(sold('dosa'), START + off);
      const payment = paying([{ secret: order.secret }], 12_000, START + 5 * MINUTE + off);
      setClock(ist(30, '09:10'));
      const { orderId } = await record(order, { sentAt: iso(Date.now() + off) });
      pass(3);
      const { billId } = await record(payment, { sentAt: iso(Date.now() + off) });
      pass(30);
      for (const sale of [order, payment]) await record(sale, { sentAt: iso(Date.now() + off) });
      expect(await stored(order.secret)).toMatchObject({ id: orderId, placedAt: iso(START), offline: { receivedAt: iso(ist(30, '09:10')) } });
      expect(await billOf(billId)).toMatchObject({ createdAt: iso(START + 5 * MINUTE), receivedAt: iso(ist(30, '09:13')) });
      expect(await billsOf('2026-12-29')).toMatchObject([{ billId, receivedAt: iso(ist(30, '09:13')) }]);
    });

    it('a sale staff put on an earlier day is among today’s orders with both times, paid or not', async () => {
      const order = taking(sold('dosa'), START - 2 * DAY);
      const { orderId } = await record(order);
      expect(await row(orderId)).toMatchObject({ placedAt: iso(START - 2 * DAY), paid: false, offline: { receivedAt: iso(START) } });
      await record(paying([{ secret: order.secret }], 12_000, START - 2 * DAY));
      expect(await row(orderId)).toMatchObject({ placedAt: iso(START - 2 * DAY), paid: true, offline: { receivedAt: iso(START) } });
    });

    it('a live sale has none, nor a mark', async () => {
      const { orderId } = await live();
      const { bill } = await payLive(orderId, 12_000);
      expect(await row(orderId)).toMatchObject({ paid: true, offline: undefined });
      const kept = await billOf(bill?.billId ?? '');
      for (const field of ['receivedAt', 'pricesDiffer', 'slip']) expect(kept).not.toHaveProperty(field);
    });
  });

  describe('the time of a payment', () => {
    it.each([['an hour', HOUR], ['6 days', 6 * DAY], ['a year', 365 * DAY]])('said to be %s before its order was placed is the order’s time, on the order’s day, and says when it came', async (_name, before) => {
      const { orderId } = await live();
      const placedAt = (await rows())[0].placedAt;
      pass(20);
      const { billId } = await record(paying([{ orderId }], 12_000, START - before));
      const page = await loadBill(cafe.restaurant, billId);
      expect(page?.bill).toMatchObject({ createdAt: placedAt, businessDay: '2026-12-29', receivedAt: iso(START + 20 * MINUTE) });
      expect(page?.payments.map(({ at }) => at)).toEqual([placedAt]);
      expect((await loadBills(cafe.restaurant, '2026-12-29', new Date())).takings.byMethod.cash).toBe(12_000);
      for (const day of ['2026-12-22', '2026-12-23', '2026-12-28']) expect(await billsOf(day)).toEqual([]);
    });

    it('for a table is at the earliest when its last round was placed, also over the turn of the day', async () => {
      const at = { service: 'dine-in', table: { id: cafe.tables[0].id, name: cafe.tables[0].name } };
      const rounds = [taking(sold('chai'), ist(30, '03:50'), at), taking(sold('dosa'), ist(30, '04:05'), at)];
      setClock(ist(30, '04:20'));
      for (const round of rounds) await record(round);
      const { billId } = await record(paying(rounds.map(({ secret }) => ({ secret })), 15_000, ist(30, '03:55')));
      expect(await billOf(billId)).toMatchObject({ createdAt: iso(ist(30, '04:05')), businessDay: '2026-12-30' });
    });

    it.each([['the payment', { at: START + 5 * HOUR }], ['a week', { at: START + 7 * DAY }]])('is never in the future: %s', async (_name, { at }) => {
      const { orderId } = await live();
      pass(10);
      const { billId } = await record(paying([{ orderId }], 12_000, at));
      expect(await billOf(billId)).toMatchObject({ createdAt: iso(START + 10 * MINUTE) });
    });

    it('can’t be bent by a made-up time of sending', async () => {
      for (const sentAt of [iso(START - 400 * DAY), iso(START + 400 * DAY)]) {
        const { orderId } = await live();
        const { billId } = await record(paying([{ orderId }], 12_000, START), { sentAt });
        expect(await billOf(billId)).toMatchObject({ createdAt: iso(START), businessDay: '2026-12-29' });
      }
    });
  });

  describe('an order cancelled in a cut (21)', () => {
    it.each([true, false])('on an earlier day is there to see when it arrives, and says whether the kitchen had been told: %s', async (told) => {
      const order = taking(sold('2 dosa'), START, { told, cancelled: true });
      setClock(ist(30, '10:00'));
      const { orderId, number } = await record(order);
      pass(5);
      await record(order);
      expect(await row(orderId)).toMatchObject({ number, state: 'cancelled', placedAt: iso(START), totalPaise: 24_000, paid: false, dishes: [{ text: '2 × Masala dosa' }], offline: { ref: order.ref, told, receivedAt: iso(ist(30, '10:00')) } });
      expect((await boardOf(cafe.kitchen)).data.tickets).toEqual([]);
    });

    it('6 days back, and one from today, too; neither counts as sold', async () => {
      for (const at of [START - 6 * DAY, START - HOUR]) expect(await row((await record(taking(sold('dosa'), at, { cancelled: true }))).orderId)).toMatchObject({ state: 'cancelled', offline: { told: true } });
      expect(await loadOrdersToday(cafe.restaurant, new Date())).toMatchObject({ completedCount: 0, completedPaise: 0 });
    });

    it('can’t have its word about the kitchen changed, or be brought back, by sending it again', async () => {
      const order = taking(sold('dosa'), START, { told: true, cancelled: true });
      const { orderId } = await record(order);
      await send({ ...order, told: false });
      await send({ ...order, cancelled: undefined, told: false });
      expect(await row(orderId)).toMatchObject({ state: 'cancelled', offline: { told: true } });
      expect((await boardOf(cafe.kitchen)).data.tickets).toEqual([]);
    });

    it('can’t be made of an order we have, to keep its money: the order stays to pay', async () => {
      const order = taking(sold('dosa'), START);
      const { orderId } = await record(order);
      expect((await send({ ...order, cancelled: true })).status).toBe(409);
      expect(await row(orderId)).toMatchObject({ state: 'completed', paid: false });
    });
  });

  describe('a discount from staff without permission (12)', () => {
    const DISCOUNT = { status: 409, refusal: { kind: 'discount' } };

    it('is refused while an owner is signed in, until the owner allows it', async () => {
      const { orderId } = await live();
      const payment = paying([{ orderId }], 12_000, START, TENTH);
      await asStaff();
      const theirs = { madeById: await userOf(session.token) };
      session.token = cafe.token;
      for (const beside of [theirs, {}, { madeById: undefined }]) expect(await send(payment, { ...theirs, ...beside })).toMatchObject(DISCOUNT);
      expect(await billsOf()).toEqual([]);
      expect(await row(orderId)).toMatchObject({ paid: false });
      const { billId } = await record(payment, { ...theirs, allowedById: await userOf(cafe.token) });
      expect(await billOf(billId)).toMatchObject({ totalPaise: 10_800, discount: { paise: 1_200, reason: 'Friend' } });
    });

    it('is refused from their own sign-in whatever the request says of it', async () => {
      const { orderId } = await live();
      await asStaff();
      for (const change of [{}, { discountByStaff: true }, { discountByStaff: false }, { isAllowed: true, takenBy: 'owner', isOwner: true, role: 'owner', discountByStaff: false }]) expect(await send(paying([{ orderId }], 12_000, START, TENTH), change)).toMatchObject(DISCOUNT);
      for (const discountByStaff of ['no', 0, null]) expect((await send(paying([{ orderId }], 12_000, START, TENTH), { discountByStaff })).status).toBe(422);
      expect(await billsOf()).toEqual([]);
    });

    it('goes by itself when staff may give one, or when an owner gave it and sends it', async () => {
      const [first, second] = [await live(), await live()];
      await record(paying([{ orderId: first.orderId }], 12_000, START, TENTH));
      await actions.setStaffDiscountsAction(true);
      await asStaff();
      await record(paying([{ orderId: second.orderId }], 12_000, START, TENTH), { discountByStaff: true });
      expect(await billsOf()).toHaveLength(2);
    });

    it('given as a lower price instead goes in, but is marked', async () => {
      await asStaff();
      expect(await marks(but('dosa', { paise: 10_800 }))).toEqual(MARKED);
    });

    it('doesn’t hold up a payment of theirs without one', async () => {
      const { orderId } = await live();
      await record(paying([{ orderId }], 12_000, START), { discountByStaff: true });
      expect(await row(orderId)).toMatchObject({ paid: true });
    });
  });

  describe('an order we already have with other dishes (Needs a look, "We have the order with other dishes")', () => {
    /** The live page's order, and the secret it went with. */
    const liveWith = async (...wanted: string[]) => {
      const asked = cart(dishes(...wanted), { service: 'takeaway' });
      const { sent } = await actions.placeCounterOrderAction(asked);
      if (!sent) throw new Error('The live page could not take the order.');
      return { ...sent, secret: asked.secret };
    };

    it.each([
      ['a dish more', () => sold('dosa', 'chai')],
      ['another dish', () => sold('lassi')],
      ['two instead of one', () => but('dosa', { quantity: 2 })],
      ['another note', () => but('dosa', { note: 'No onion' })],
    ])('is refused with its number, and nothing about it changes: %s', async (_, lines) => {
      const { orderId, number, secret } = await liveWith('dosa');
      const before = await stored(secret);
      const reply = await send(taking(lines(), START, { secret, told: true }));
      expect(reply).toMatchObject({ status: 409, error: `Order ${number} was already sent with other dishes. Change it in Orders.`, refusal: { kind: 'other-dishes', orderId, orderNumber: number } });
      expect(await stored(secret)).toEqual(before);
      expect(await rows()).toHaveLength(1);
    });

    it('is refused the same way on the live page, and leads to that order', async () => {
      const { orderId, number, secret } = await liveWith('dosa');
      const again = await actions.placeCounterOrderAction({ ...cart(dishes('dosa', 'chai'), { service: 'takeaway' }), secret });
      expect(again).toMatchObject({ status: 'error', exists: { orderId, number } });
      expect(await rows()).toHaveLength(1);
      expect((await stored(secret)).lines).toHaveLength(1);
    });

    it('is the same order when only the sequence, the price or what staff changed since differs', async () => {
      const { orderId, secret } = await liveWith('dosa', 'chai');
      expect(await record(taking([...sold('dosa', 'chai')].reverse(), START, { secret, told: false }))).toMatchObject({ orderId });
      expect(await record(taking(sold('dosa', 'chai').map((line) => ({ ...line, paise: line.paise + 500 })), START, { secret, told: false }))).toMatchObject({ orderId });
      expect(await actions.changeOrderAction({ orderId, key: 'more', add: dishes('chai'), remove: [], seenTotalPaise: 18_000 })).toMatchObject({ status: 'ok' });
      expect(await record(taking(sold('dosa', 'chai'), START, { secret, told: false }))).toMatchObject({ orderId });
      expect((await stored(secret)).totalPaise).toBe(18_000);
      expect(await rows()).toHaveLength(1);
    });

    it('its payment goes by itself: recorded at the right amount, and says what the order is now at another', async () => {
      const { orderId, number, secret } = await liveWith('dosa');
      expect(await send(paying([{ secret }], 15_000, START))).toMatchObject({ status: 409, refusal: { kind: 'amount' }, error: `Order ${number} is now ₹120.` });
      expect(await billsOf()).toEqual([]);
      await record(paying([{ secret }], 12_000, START));
      expect(await billsOf()).toMatchObject([{ totalPaise: 12_000 }]);
      expect((await row(orderId))?.paid).toBe(true);
    });
  });

  describe('what was stored before this change', () => {
    /** Takes these fields out of everything stored, as it was before they existed. A bill can't be changed, so its guard is lifted for this. */
    const asBefore = async (): Promise<void> => {
      if (store === 'Postgres') {
        await query(`UPDATE orders SET body = body #- '{offline,receivedAt}' #- '{offline,told}'`);
        await query('ALTER TABLE bills DISABLE TRIGGER bills_kept');
        await query(`UPDATE bills SET body = body - 'receivedAt' - 'pricesDiffer'`);
        await query('ALTER TABLE bills ENABLE TRIGGER bills_kept');
        return;
      }
      const { readFile, writeFile } = await import('node:fs/promises');
      const file = process.env.ORDERS_DATA_FILE ?? '';
      const text = JSON.stringify(JSON.parse(await readFile(file, 'utf8')), (_key, value: unknown) => {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
        const isOffline = 'ref' in value && 'pricesDiffer' in value;
        return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'receivedAt' && !(isOffline && key === 'told') && !(!isOffline && key === 'pricesDiffer')));
      });
      await writeFile(file, text);
    };

    it('orders, bills and payments can still be read, sent again, paid and refunded', async () => {
      const [unpaid, paid, cancelled] = [taking(but('dosa', { paise: 1_000 }), START), taking(sold('chai'), START), taking(sold('dosa'), START, { cancelled: true })];
      const [{ orderId }] = [await record(unpaid), await record(paid), await record(cancelled)];
      const payment = paying([{ secret: paid.secret }], 3_000, START);
      const { billId } = await record(payment);
      const { orderId: liveId } = await live();
      await asBefore();

      expect((await stored(unpaid.secret)).offline).toEqual({ ref: unpaid.ref, pricesDiffer: true });
      expect((await stored(cancelled.secret)).offline).toEqual({ ref: cancelled.ref, pricesDiffer: false });
      const old = await billOf(billId);
      expect(old).toMatchObject({ slip: payment.ref, totalPaise: 3_000 });
      for (const field of ['receivedAt', 'pricesDiffer']) expect(old).not.toHaveProperty(field);
      expect(await rows()).toHaveLength(4);
      expect(await billsOf()).toMatchObject([{ billId }]);

      pass(10);
      for (const sale of [unpaid, paid, cancelled]) await record(sale);
      expect(await record(payment)).toMatchObject({ billId });
      await record(paying([{ orderId }], 1_000, START));
      expect(await payLive(liveId, 12_000)).toMatchObject({ status: 'ok' });
      const { takings, bills } = await loadBills(cafe.restaurant, null, new Date());
      expect([takings.byMethod.cash, bills.length]).toEqual([16_000, 3]);
      expect(await actions.moveOrderAction({ type: 'cancel', orderId: liveId, reason: 'Spilled' })).toMatchObject({ status: 'ok' });
      expect(await actions.moveOrderAction({ type: 'refunded', orderId: liveId, amountPaise: 12_000, method: 'cash', key: 'back' })).toMatchObject({ status: 'ok' });
    });
  });
});
