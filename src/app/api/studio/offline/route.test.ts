import { tmpdir } from 'node:os';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { loadBill, loadBills, loadAmount, takePayment } from '@/features/orders/billing';
import { changeCounterOrder, placeCounterOrder } from '@/features/orders/counter';
import { offlineSnapshotSchema, SERVER_TIME_HEADER, type OfflineOrder, type OfflinePayment, type OfflineSale, type OfflineSnapshot, type SaleRefusal, type SentOrder, type SentPayment } from '@/features/orders/offline-contract';
import type { OrdersRepository } from '@/features/orders/orders-repository';
import { getOrdersRepository } from '@/features/orders/orders-store';
import { unpaidTabs } from '@/features/orders/components/studio/order-groups';
import { billRows, billSlip } from '@/features/orders/print/slip';
import type { Order } from '@/features/orders/schema';
import { loadOrdersToday } from '@/features/orders/studio';
import { boardOf, cart, changeOrdering, dishes, editMenu, linesOf, MINUTE, openCafe, pass, PRICES, setClock, setPrice, sellOut, START, tap, ticketOf, userOf, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, storedOrders, storedText, STORES } from '@/features/orders/verify-storage';
import { getPromosRepository } from '@/features/promos/repository';
import { promoInputSchema } from '@/features/promos/schema';
import { generateToken, hashSecret } from '@/features/screens/tokens';
import { databasePool } from '@/lib/document-store';
import { BusyError } from '@/lib/lanes';
import { RateLimiter } from '@/lib/rate-limit';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined) }),
}));

const { GET, HEAD, POST } = await import('./route');

const HOUR = 60;
const DAY = 24 * HOUR;
const NAMES: Readonly<Record<string, string>> = { dosa: 'Masala dosa', idli: 'Idli', biryani: 'Biryani', chai: 'Chai', lassi: 'Lassi' };
const FROM_OUR_PAGE = { 'sec-fetch-site': 'same-origin', origin: 'http://localhost:3000' };

interface Answer<T> {
  readonly status: number;
  readonly data: T;
  readonly error?: string;
  readonly refusal?: SaleRefusal;
}

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('selling without internet, on %s', (store) => {
  let cafe: Cafe;
  let refs = 0;
  /** How far the device's clock is ahead of ours, in minutes. */
  let ahead = 0;
  const deviceTime = (minutesAgo = 0): string => new Date(Date.now() + (ahead - minutesAgo) * MINUTE).toISOString();
  const ref = (): string => `KTP-${(refs += 1)}`;

  const sale = (wanted: string, { minutesAgo = 0, table = null, ...change }: { minutesAgo?: number; table?: number | null } & Partial<Omit<OfflineOrder, 'table'>> = {}): OfflineOrder => {
    const lines = dishes(...wanted.split(', ')).map((line) => ({ ...line, categoryId: 'mains', name: NAMES[line.itemId], nameHi: '', diet: 'veg' as const, paise: PRICES[line.itemId] }));
    const place = table === null ? { service: 'takeaway' as const, table: null } : { service: 'dine-in' as const, table: { id: cafe.tables[table].id, name: cafe.tables[table].name } };
    return { kind: 'order', secret: generateToken(), ref: ref(), at: deviceTime(minutesAgo), ...place, pickupName: '', lines, totalPaise: lines.reduce((sum, line) => sum + line.paise * line.quantity, 0), told: true, ...change };
  };
  const payment = (orders: OfflinePayment['orders'], totalPaise: number, { minutesAgo = 0, ...change }: { minutesAgo?: number } & Partial<OfflinePayment> = {}): OfflinePayment => ({
    kind: 'payment', key: generateToken(), ref: ref(), at: deviceTime(minutesAgo), orders, seenTotalPaise: totalPaise, discount: null, payments: [{ method: 'cash', paise: totalPaise }], told: true, ...change,
  });
  const post = (body: unknown, headers: Record<string, string> = FROM_OUR_PAGE): Promise<Response> => POST(new Request('http://internal/api/studio/offline', { method: 'POST', headers, body: JSON.stringify(body) }));
  const send = async <T extends OfflineSale>(made: T, change: object = {}): Promise<Answer<T extends OfflineOrder ? SentOrder : SentPayment>> => {
    const response = await post({ version: 1, restaurantId: cafe.id, sentAt: deviceTime(), madeById: await userOf(session.token), sale: made, ...change });
    return { status: response.status, ...(await response.json()) };
  };
  const snapshot = async (): Promise<OfflineSnapshot> => offlineSnapshotSchema.parse((await (await GET(new Request('http://internal/api'))).json()).data);
  const stored = async (id: string): Promise<Order> => {
    const [change] = await getOrdersRepository().change(cafe.id, [id], (order) => order, new Date());
    return change.after;
  };
  const live = (wanted: string, table: number | null = null): Promise<Order> => placeCounterOrder(cafe.restaurant, cart(dishes(...wanted.split(', ')), table === null ? { service: 'takeaway' } : { service: 'dine-in', tableId: cafe.tables[table].id }), new Date());
  const board = async () => (await boardOf(cafe.kitchen)).data;
  const today = () => loadOrdersToday(cafe.restaurant, new Date());
  const bills = async () => (await loadBills(cafe.restaurant, null, new Date())).bills;
  const signInStaff = async (): Promise<void> => {
    const accounts = getAccountsRepository();
    const value = `+9197${cafe.phone.slice(-8)}`;
    await accounts.addPerson(cafe.id, { channel: 'phone', value }, 'staff', new Date());
    const started = await accounts.startSignIn({ channel: 'phone', value }, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, new Date());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    ahead = 0;
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await openStorage(store);
    cafe = await openCafe();
    session.token = cafe.token;
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await closeStorage();
  });

  describe('an order', () => {
    it('is recorded as it was sold, once, however often it is sent', async () => {
      const made = sale('2 dosa, chai: no sugar', { minutesAgo: 20, table: 0 });
      const first = await send(made);
      expect(first).toEqual({ status: 200, success: true, data: { orderId: expect.any(String), number: expect.any(Number), servedUntold: false } });
      expect(await send(made)).toEqual(first);
      expect(await stored(first.data.orderId)).toMatchObject({ source: 'counter', payFirst: false, state: 'completed', table: made.table, totalPaise: 27_000, placedAt: made.at, endedAt: made.at, paidAt: null, offline: { ref: made.ref, pricesDiffer: false }, lines: [{ state: 'done', quantity: 2, paise: 12_000 }, { state: 'done', note: 'no sugar' }] });
      expect((await today()).done).toMatchObject([{ orderId: first.data.orderId, paid: false, offline: { ref: made.ref, pricesDiffer: false } }]);
      expect((await board()).tickets).toEqual([]);
    });

    it('is made once when two tabs send it together, and two orders get two numbers', async () => {
      const made = sale('dosa');
      const [one, same, other] = await Promise.all([send(made), send(made), send(sale('chai'))]);
      expect(same.data).toEqual(one.data);
      expect(other.data.number).not.toBe(one.data.number);
      expect((await today()).done).toHaveLength(2);
    });

    it('is refused when we have it with other dishes, and that one stays as it is', async () => {
      const input = cart(dishes('2 dosa', 'chai'), { service: 'takeaway' });
      const sent = await placeCounterOrder(cafe.restaurant, input, new Date());
      expect(await send(sale('2 dosa, chai, idli', { secret: input.secret }))).toEqual({ status: 409, success: false, error: `Order ${sent.number} was already sent with other dishes. Change it in Orders.`, refusal: { kind: 'other-dishes', orderId: sent.id, orderNumber: sent.number } });
      expect(await stored(sent.id)).toEqual(sent);
      // The kitchen ran out of one since: still what was ordered.
      await tap(cafe.kitchen, { type: 'unavailable', lineId: sent.lines[1].id });
      expect((await send(sale('chai, 2 dosa', { secret: input.secret }))).data).toMatchObject({ number: sent.number });
      // Kept here first, then with other dishes.
      const kept = sale('dosa');
      const { data } = await send(kept);
      expect(await send(sale('chai', { secret: kept.secret }))).toMatchObject({ status: 409, refusal: { kind: 'other-dishes', orderNumber: data.number } });
    });

    it('keeps what it was sold for when the dish was repriced, hidden or sold out since, or ordering is off', async () => {
      await sellOut(cafe, 'chai');
      const soldOut = await send(sale('chai'));
      await setPrice(cafe, 'dosa', 14_000);
      const repriced = await send(sale('dosa'));
      await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.filter((category) => category.id !== 'rice') }));
      await changeOrdering(cafe, { mode: 'off' });
      const gone = await send(sale('biryani'));
      expect(await stored(soldOut.data.orderId)).toMatchObject({ offline: { pricesDiffer: false } });
      expect(await stored(repriced.data.orderId)).toMatchObject({ totalPaise: 12_000, offline: { pricesDiffer: true } });
      expect(await stored(gone.data.orderId)).toMatchObject({ totalPaise: 25_000, offline: { pricesDiffer: true } });
    });

    it('sold at a deal’s price differs only when the deal or the menu has changed, not when its hour is over', async () => {
      const daypart = { from: 12 * 60, to: 14 * 60, days: [0, 1, 2, 3, 4, 5, 6] };
      await getPromosRepository().create(cafe.id, promoInputSchema.parse({ template: 'combo', dishes: [{ itemId: 'dosa', size: '' }, { itemId: 'chai', size: '' }], dealPaise: 13_000, headline: 'Lunch combo', daypart }), new Date());
      // 2 dosas and a chai: one dosa in the combo, one on its own.
      const { lines } = await placeCounterOrder(cafe.restaurant, cart(dishes('2 dosa', 'chai'), { service: 'takeaway', seenTotalPaise: 25_000 }), new Date());
      expect(lines).toHaveLength(3);
      pass(2 * HOUR);
      const differs = async (): Promise<boolean | undefined> => (await stored((await send(sale('dosa', { lines: [...lines], totalPaise: 25_000, minutesAgo: 2 * HOUR }))).data.orderId)).offline?.pricesDiffer;
      expect(await differs()).toBe(false);
      await setPrice(cafe, 'chai', 3_500);
      expect(await differs()).toBe(true);
    });

    it('is marked for the owner when a cheap dish’s line carries another dish’s name', async () => {
      const [chai] = sale('chai').lines;
      const { data } = await send(sale('chai', { lines: [{ ...chai, name: 'Biryani' }] }));
      expect(await stored(data.orderId)).toMatchObject({ totalPaise: 3_000, offline: { pricesDiffer: true } });
    });

    it('is marked when its Hindi name, which the kitchen reads, isn’t the menu’s, but not when it has none', async () => {
      const [chai] = sale('chai').lines;
      const isMarked = async (nameHi: string) => (await stored((await send(sale('chai', { lines: [{ ...chai, nameHi }] }))).data.orderId)).offline?.pricesDiffer;
      expect(await isMarked('बिरयानी')).toBe(true);
      await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.map((item) => (item.id === 'chai' ? { ...item, nameHi: 'चाय' } : item)) })) }));
      expect([await isMarked('चाय'), await isMarked(''), await isMarked('बिरयानी')]).toEqual([false, false, true]);
    });

    describe('sold at a deal’s price', () => {
      const lunch = { template: 'combo', dishes: [{ itemId: 'dosa', size: '' }, { itemId: 'chai', size: '' }], dealPaise: 13_000, headline: 'Lunch combo', daypart: { from: 12 * 60, to: 14 * 60, days: [0, 1, 2, 3, 4, 5, 6] } };
      const deal = async (minutesAgo: number): Promise<boolean | undefined> => {
        const [promo] = await getPromosRepository().list(cafe.id);
        const [dosa, chai] = sale('dosa, chai').lines;
        const at = (line: typeof dosa, paise: number) => ({ ...line, paise, deal: { id: promo.id, name: promo.headline, menuPaise: line.paise } });
        return (await stored((await send(sale('dosa', { lines: [at(dosa, 10_400), at(chai, 2_600)], totalPaise: 13_000, minutesAgo }))).data.orderId)).offline?.pricesDiffer;
      };
      beforeEach(async () => {
        await getPromosRepository().create(cafe.id, promoInputSchema.parse(lunch), new Date());
      });

      it('is marked when the deal wasn’t on at the time of the sale, by the restaurant’s clock', async () => {
        // Made at 1 pm. Now 3:30 pm.
        pass(150);
        expect(await deal(120)).toBe(false);
        expect(await deal(60)).toBe(true);
        // The counter's menu may be a few seconds behind the clock when the deal ends.
        expect(await deal(90)).toBe(false);
      });

      it('doesn’t take the device’s word for what a dish costs without its combo', async () => {
        const takeOffChai = async (seenTotalPaise: number): Promise<number> => {
          const [combo] = (await getPromosRepository().list(cafe.id)).filter(({ template }) => template === 'combo');
          const lines = sale('dosa, chai').lines.map((line, index) => ({ ...line, paise: [10_400, 2_600][index], deal: { id: combo.id, name: combo.headline, menuPaise: line.paise, alone: { id: 'made-up', name: 'Free', paise: 1 } } }));
          const { data } = await send(sale('dosa', { lines, totalPaise: 13_000, told: false }));
          const order = await stored(data.orderId);
          return (await changeCounterOrder(cafe.restaurant, { orderId: order.id, key: generateToken(), add: [], remove: [order.lines[1].id], seenTotalPaise }, new Date())).totalPaise;
        };
        expect(await takeOffChai(12_000)).toBe(12_000);
        await getPromosRepository().create(cafe.id, promoInputSchema.parse({ ...lunch, template: 'happy-hour', dishes: [{ itemId: 'dosa', size: '' }], dealPaise: 10_500, headline: 'Dosa hour' }), new Date());
        pass(5);
        expect(await takeOffChai(10_500)).toBe(10_500);
      });

      it('goes in at the combo price an older build took, though its dishes cost less in a happy hour', async () => {
        const [combo] = await getPromosRepository().list(cafe.id);
        for (const [itemId, dealPaise] of [['dosa', 10_500], ['chai', 2_000]] as const) {
          await getPromosRepository().create(cafe.id, promoInputSchema.parse({ ...lunch, template: 'happy-hour', dishes: [{ itemId, size: '' }], dealPaise, headline: `${itemId} hour` }), new Date());
        }
        const lines = sale('dosa, chai').lines.map((line, index) => ({ ...line, paise: [10_400, 2_600][index], deal: { id: combo.id, name: combo.headline, menuPaise: line.paise } }));
        const made = sale('dosa', { lines, totalPaise: 13_000 });
        const { data } = await send(made);
        expect(await stored(data.orderId)).toMatchObject({ totalPaise: 13_000, offline: { pricesDiffer: false } });
        expect((await send(payment([{ secret: made.secret }], 13_000))).status).toBe(200);
        expect(await bills()).toMatchObject([{ totalPaise: 13_000 }]);
        // The same two dishes ordered now.
        const order = cart(dishes('dosa', 'chai'), { service: 'takeaway' });
        await expect(placeCounterOrder(cafe.restaurant, { ...order, seenTotalPaise: 13_000 }, new Date())).rejects.toThrow('Prices changed');
        expect(await placeCounterOrder(cafe.restaurant, { ...order, secret: generateToken(), seenTotalPaise: 12_500 }, new Date())).toMatchObject({ totalPaise: 12_500 });
      });

      it('is marked when the deal was made after the sale, or paused before it', async () => {
        pass(30);
        expect(await deal(45)).toBe(true);
        const [promo] = await getPromosRepository().list(cafe.id);
        await getPromosRepository().setPaused(cafe.id, promo.id, true, new Date());
        expect(await deal(10)).toBe(false);
        pass(10);
        expect(await deal(5)).toBe(true);
      });
    });

    it('says when it reached us, and a second try doesn’t move that', async () => {
      const made = sale('dosa', { minutesAgo: 3 * HOUR });
      const { data } = await send(made);
      const receivedAt = new Date().toISOString();
      pass(10);
      await send(made);
      expect(await stored(data.orderId)).toMatchObject({ placedAt: made.at, offline: { receivedAt } });
      expect((await today()).done).toMatchObject([{ offline: { ref: made.ref, receivedAt } }]);
    });

    it('shows its price notice in every list: open, still to pay, and finished today', async () => {
      const marked = async (told: boolean): Promise<string> => (await send(sale('dosa', { told, lines: sale('dosa').lines.map((line) => ({ ...line, paise: 1_000 })), totalPaise: 1_000 }))).data.orderId;
      const [open, served] = [await marked(false), await marked(true)];
      const orders = await today();
      expect(orders.open).toMatchObject([{ orderId: open, offline: { pricesDiffer: true } }]);
      expect(orders.done).toMatchObject([{ orderId: served, offline: { pricesDiffer: true } }]);
      expect(unpaidTabs(orders).flatMap((tab) => tab.orders.map((order) => order.offline?.pricesDiffer))).toEqual([true, true]);
    });

    it('rings in the kitchen as new when nobody told it, and it was sold at most 2 hours ago', async () => {
      const seconds = await send(sale('dosa', { told: false, minutesAgo: 40 / 60 }));
      const almost = await send(sale('chai', { told: false, minutesAgo: 2 * HOUR }));
      expect(seconds.data.servedUntold || almost.data.servedUntold).toBe(false);
      const { tickets } = await board();
      expect(tickets.map((ticket) => ticket.number).sort()).toEqual([seconds.data.number, almost.data.number].sort());
      expect(ticketOf(await board(), almost.data.number)).toMatchObject({ ref: expect.stringMatching(/^KTP-/), queuedAt: new Date().toISOString() });
      await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticketOf(await board(), seconds.data.number)) });
      expect((await board()).ready).toMatchObject([{ number: seconds.data.number, ref: expect.stringMatching(/^KTP-/) }]);
    });

    it('arrives as served when nobody told the kitchen 3 hours ago, and says so each time', async () => {
      const made = sale('dosa', { told: false, minutesAgo: 3 * HOUR });
      expect((await send(made)).data.servedUntold).toBe(true);
      expect((await send(made)).data.servedUntold).toBe(true);
      expect((await board()).tickets).toEqual([]);
      expect((await today()).done).toHaveLength(1);
    });

    it('the live page had already sent arrives as served once the kitchen was told, unless somebody started it', async () => {
      const [waiting, started, unsaid] = [cart(dishes('dosa'), { service: 'takeaway' }), cart(dishes('chai'), { service: 'takeaway' }), cart(dishes('idli'), { service: 'takeaway' })];
      const orders = [];
      for (const input of [waiting, started, unsaid]) orders.push(await placeCounterOrder(cafe.restaurant, input, new Date()));
      await tap(cafe.kitchen, { type: 'start', lineIds: linesOf(ticketOf(await board(), orders[1].number)) });
      pass(1);
      const again = async (input: { secret: string }, wanted: string, told: boolean) => send(sale(wanted, { secret: input.secret, told, minutesAgo: 1 }));
      expect((await again(waiting, 'dosa', true)).data).toMatchObject({ orderId: orders[0].id, number: orders[0].number });
      await again(started, 'chai', true);
      await again(unsaid, 'idli', false);
      expect((await stored(orders[0].id)).state).toBe('completed');
      expect((await stored(orders[1].id)).state).toBe('preparing');
      expect(await stored(orders[2].id)).toEqual({ ...orders[2], paperRef: expect.any(String) });
    });

    describe('the live page had sent, whose reply was lost, has the reference on its paper beside the number', () => {
      type Lines = readonly string[];
      const cook = (type: 'start' | 'done') => (_order: Order, lineIds: Lines) => tap(cafe.kitchen, { type, lineIds: [...lineIds] });
      const pay = ({ id }: Order) => takePayment(cafe.restaurant, { key: generateToken(), orderIds: [id], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] }, true, new Date());
      const serve = async (order: Order, lineIds: Lines) => {
        await cook('done')(order, lineIds);
        await tap(cafe.kitchen, { type: 'complete', orderId: order.id });
      };

      it.each([
        ['waiting', false, false, async () => undefined],
        ['started', false, true, cook('start')],
        ['ready', false, true, cook('done')],
        ['served', false, true, serve],
        ['paid and waiting', false, false, pay],
        ['paid and served', false, true, async (order: Order, lineIds: Lines) => (await serve(order, lineIds), await pay(order))],
        ['Pay first, paid and waiting', true, false, pay],
      ])('%s: nothing else about it changes, and the first one stays', async (_name, payFirst, told, happens) => {
        await changeOrdering(cafe, { payFirst });
        const input = cart(dishes('dosa'), { service: 'takeaway' });
        const order = await placeCounterOrder(cafe.restaurant, input, new Date());
        pass(1);
        await happens(order, order.lines.map(({ id }) => id));
        const before = await stored(order.id);
        const [totals, shown] = [await today(), await board()];
        pass(20);
        const made = sale('dosa', { secret: input.secret, told, minutesAgo: 21 });
        const first = await send(made);
        expect(first.data).toEqual({ orderId: order.id, number: order.number, servedUntold: false });
        const after = await stored(order.id);
        expect(after).toEqual({ ...before, paperRef: made.ref });

        const { open, done, completedCount, completedPaise } = await today();
        expect([...open, ...done]).toMatchObject([{ number: order.number, offline: { ref: made.ref, pricesDiffer: false } }]);
        expect([completedCount, completedPaise]).toEqual([totals.completedCount, totals.completedPaise]);
        const { tickets, ready, recent } = await board();
        expect([tickets.length, ready.length, recent.length]).toEqual([shown.tickets.length, shown.ready.length, shown.recent.length]);
        expect([...tickets, ...ready, ...recent].map(({ ref: beside }) => beside)).toEqual([made.ref]);
        expect((await snapshot()).unpaid.map(({ ref: beside }) => beside)).toEqual(before.paidAt ? [] : [made.ref]);

        expect(await send(made)).toEqual(first);
        expect(await send({ ...made, ref: 'QRS-9' })).toEqual(first);
        expect(await stored(order.id)).toEqual(after);
      });

      it('keeps it when the kitchen’s word comes later', async () => {
        const input = cart(dishes('dosa'), { service: 'takeaway' });
        const { id } = await placeCounterOrder(cafe.restaurant, input, new Date());
        const made = sale('dosa', { secret: input.secret, told: false });
        await send(made);
        await send({ ...made, ref: 'QRS-9', told: true });
        expect(await stored(id)).toMatchObject({ state: 'completed', offline: { ref: made.ref } });
      });

      it('counts in the day it was finished, like any order from the live page', async () => {
        setClock(Date.parse('2026-12-30T22:20:00.000Z')); // 3:50 am in India
        const input = cart(dishes('dosa'), { service: 'takeaway' });
        const order = await placeCounterOrder(cafe.restaurant, input, new Date());
        await tap(cafe.kitchen, { type: 'start', lineIds: order.lines.map(({ id }) => id) });
        await send(sale('dosa', { secret: input.secret }));
        pass(20);
        await serve(order, order.lines.map(({ id }) => id));
        expect(await today()).toMatchObject({ completedCount: 1, completedPaise: 12_000 });
      });
    });

    it('the live page had sent with Pay first on is served and still to pay, though the clock closed it before the kitchen’s word came', async () => {
      await changeOrdering(cafe, { payFirst: true });
      const input = cart(dishes('dosa'), { service: 'takeaway' });
      const order = await placeCounterOrder(cafe.restaurant, input, new Date());
      pass(30);
      expect((await stored(order.id)).state).toBe('closed');
      expect(await send(sale('dosa', { secret: input.secret, minutesAgo: 30 }))).toMatchObject({ status: 200, data: { orderId: order.id } });
      expect(await stored(order.id)).toMatchObject({ state: 'completed', reason: null, paidAt: null });
      expect((await snapshot()).unpaid).toMatchObject([{ orderId: order.id, awaitingPayment: false }]);
      expect((await send(payment([{ secret: input.secret }], 12_000, { minutesAgo: 10 }))).status).toBe(200);
    });

    describe('the live page had sent with Pay first on, and nobody told the kitchen', () => {
      const lost = async (): Promise<{ readonly secret: string; readonly order: Order }> => {
        await changeOrdering(cafe, { payFirst: true });
        const input = cart(dishes('dosa'), { service: 'takeaway' });
        return { secret: input.secret, order: await placeCounterOrder(cafe.restaurant, input, new Date()) };
      };

      it.each([['still waits for payment', 5], ['was closed by the clock', 30]])('rings once and is to pay when it %s', async (_name, minutes) => {
        const { secret, order } = await lost();
        pass(minutes);
        const made = sale('dosa', { secret, told: false, minutesAgo: minutes });
        const first = await send(made);
        expect(first).toMatchObject({ status: 200, data: { orderId: order.id, servedUntold: false } });
        const rung = await stored(order.id);
        expect(rung).toMatchObject({ state: 'placed', reason: null, endedAt: null, payFirst: false, queuedAt: new Date().toISOString(), offline: { ref: made.ref } });
        expect((await board()).tickets.map((ticket) => ticket.number)).toEqual([order.number]);
        expect((await snapshot()).unpaid).toMatchObject([{ orderId: order.id, awaitingPayment: false }]);
        pass(20);
        expect(await send(made)).toEqual(first);
        expect(await stored(order.id)).toEqual(rung);
      });

      it('is served and to pay when it is over 2 hours old, says so each time, and isn’t brought back', async () => {
        const { secret, order } = await lost();
        pass(3 * HOUR);
        const made = sale('dosa', { secret, told: false, minutesAgo: 3 * HOUR });
        const first = await send(made);
        expect(first.data).toMatchObject({ orderId: order.id, servedUntold: true });
        const arrived = await stored(order.id);
        expect(arrived).toMatchObject({ state: 'completed', payFirst: false, offline: { ref: made.ref } });
        expect((await snapshot()).unpaid).toMatchObject([{ orderId: order.id }]);
        expect(await send(made)).toEqual(first);
        expect(await stored(order.id)).toEqual(arrived);
      });

      it('only gets its reference once it was cancelled, or paid', async () => {
        const [cancelled, paid] = [await lost(), await lost()];
        await tap(cafe.kitchen, { type: 'cancel', orderId: cancelled.order.id, reason: 'Guest left' });
        await takePayment(cafe.restaurant, { key: 'live', orderIds: [paid.order.id], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'upi', paise: 12_000 }] }, true, new Date());
        const before = [await stored(cancelled.order.id), await stored(paid.order.id)];
        pass(1);
        for (const { secret } of [cancelled, paid]) expect((await send(sale('dosa', { secret, told: false, minutesAgo: 1 }))).status).toBe(200);
        expect([await stored(cancelled.order.id), await stored(paid.order.id)]).toEqual(before.map((order) => ({ ...order, paperRef: expect.any(String) })));
      });
    });

    it('is refused, not a fault, when it comes to more than one payment can be', async () => {
      const [dosa] = sale('dosa').lines;
      const lines = Array.from({ length: 11 }, () => ({ ...dosa, quantity: 20, paise: 10_000_000 }));
      expect(await send(sale('dosa', { lines, totalPaise: 2_200_000_000 }))).toMatchObject({ status: 422 });
    });

    it('with half an emoji or a null character in its words is recorded with the rest of them', async () => {
      const { data } = await send(sale('dosa: no\u0000 chilli \ud83c', { pickupName: 'Asha\u0000 \ud83c' }));
      expect(await stored(data.orderId)).toMatchObject({ pickupName: 'Asha \ufffd', lines: [{ note: 'no chilli \ufffd' }] });
    });

    it('cancelled on the device leaves a trace, never rings and can’t be paid', async () => {
      const made = sale('dosa', { told: false, cancelled: true });
      const sent = await send(made);
      expect(await stored(sent.data.orderId)).toMatchObject({ state: 'cancelled', reason: 'Cancelled at the counter.', number: sent.data.number, offline: { ref: made.ref } });
      expect((await board()).tickets).toEqual([]);
      expect(await send(payment([{ secret: made.secret }], 12_000))).toMatchObject({ status: 409, refusal: { kind: 'cancelled', orderNumber: sent.data.number } });
    });

    it.each([true, false])('cancelled on the device on an earlier day is among today’s, and says whether the kitchen had been told (%s)', async (told) => {
      setClock('2026-12-30T04:30:00.000Z'); // 10 am the next day
      const made = sale('dosa', { told, cancelled: true, minutesAgo: 20 * HOUR });
      const { data } = await send(made);
      pass(1);
      await send(made);
      expect((await today()).done).toMatchObject([{ orderId: data.orderId, state: 'cancelled', placedAt: made.at, offline: { told, receivedAt: '2026-12-30T04:30:00.000Z' } }]);
      expect(await today()).toMatchObject({ completedCount: 0, completedPaise: 0 });
    });

    it('sold at 3:55 am and sent at 4:10 counts in the day before, and can still be paid at 11 am', async () => {
      setClock('2026-12-29T22:40:00.000Z'); // 4:10 am in Bengaluru on the 30th
      const made = sale('dosa', { minutesAgo: 15 });
      const { data } = await send(made);
      expect(await stored(data.orderId)).toMatchObject({ businessDay: '2026-12-29', placedAt: made.at, endedAt: new Date().toISOString() });
      setClock('2026-12-30T05:30:00.000Z'); // 11 am
      expect((await today()).done).toMatchObject([{ orderId: data.orderId, paid: false }]);
      expect((await snapshot()).unpaid).toMatchObject([{ orderId: data.orderId }]);
      expect(await loadAmount(cafe.restaurant, [data.orderId], new Date())).toMatchObject({ totalPaise: 12_000 });
    });

    it('from an earlier day stays in the list to be paid, and isn’t in today’s total', async () => {
      const input = cart(dishes('dosa'), { service: 'takeaway' });
      setClock('2026-12-29T22:00:00.000Z'); // 3:30 am in Bengaluru on the 30th
      await placeCounterOrder(cafe.restaurant, input, new Date());
      setClock('2026-12-29T22:40:00.000Z'); // 4:10 am
      const already = await send(sale('dosa', { secret: input.secret, minutesAgo: 40 }));
      const arrived = await send(sale('chai', { minutesAgo: 15 }));
      const since = await send(sale('idli', { minutesAgo: 5 }));
      expect(await today()).toMatchObject({ completedCount: 1, completedPaise: 6_000 });
      expect((await today()).done.map((row) => [row.number, row.paid])).toEqual(expect.arrayContaining([already, arrived, since].map(({ data }) => [data.number, false])));
    });

    it('has the right time when the device’s clock is a day or 3 hours wrong, never later than now nor over 7 days ago', async () => {
      for (const wrong of [DAY, -DAY, 3 * HOUR]) {
        ahead = wrong;
        const { data } = await send(sale('dosa', { minutesAgo: 30 }));
        expect((await stored(data.orderId)).placedAt).toBe(new Date(Date.now() - 30 * MINUTE).toISOString());
      }
      ahead = 0;
      expect((await stored((await send(sale('dosa', { minutesAgo: -60 }))).data.orderId)).placedAt).toBe(new Date().toISOString());
      expect((await stored((await send(sale('dosa', { minutesAgo: 30 * DAY }))).data.orderId)).placedAt).toBe(new Date(Date.now() - 7 * DAY * MINUTE).toISOString());
    });

    it('keeps a guest’s name and note for under a day after the sale, and never saves them later', async () => {
      const fresh = await send(sale('dosa: for Meenakshi', { pickupName: 'Meenakshi' }));
      expect(await stored(fresh.data.orderId)).toMatchObject({ pickupName: 'Meenakshi' });
      await send(sale('dosa: for Lakshmi', { pickupName: 'Lakshmi', minutesAgo: 23 * HOUR }));
      expect(await storedText()).not.toContain('Lakshmi');
    });
  });

  describe('a payment', () => {
    it('for a table’s orders from before and in the cut makes one bill on its own time, with its reference, however often it is sent', async () => {
      const before = await live('dosa', 0);
      await live('idli', 0);
      pass(30);
      const inTheCut = sale('chai', { minutesAgo: 10, table: 0 });
      await send(inTheCut);
      const made = payment([{ orderId: before.id }, { secret: inTheCut.secret }], 15_000, { minutesAgo: 5, payments: [{ method: 'cash', paise: 5_000 }, { method: 'upi', paise: 10_000 }] });
      const [first, together] = await Promise.all([send(made), send(made)]);
      expect(first).toEqual({ status: 200, success: true, data: { billId: expect.any(String), number: 1, servedUntold: [] } });
      expect(together).toEqual(first);
      expect(await send(made)).toEqual(first);
      expect(await bills()).toMatchObject([{ number: 1, slip: made.ref, createdAt: made.at, totalPaise: 15_000 }]);
      expect(await loadBill(cafe.restaurant, first.data.billId)).toMatchObject({ bill: { slip: made.ref, businessDay: '2026-12-29' }, payments: [{ at: made.at }, { at: made.at }] });
      // The kitchen has the one from before the cut, and goes on with it.
      expect(await stored(before.id)).toMatchObject({ state: 'placed', paidAt: made.at });
      expect((await snapshot()).unpaid).toMatchObject([{ totalPaise: 6_000 }]);
    });

    it('keeps the price notice and when it reached us on its bill, however late it is sent', async () => {
      const made = sale('dosa', { minutesAgo: 3 * HOUR, lines: sale('dosa').lines.map((line) => ({ ...line, paise: 1_000 })), totalPaise: 1_000 });
      await send(made);
      const paid = payment([{ secret: made.secret }], 1_000, { minutesAgo: 170 });
      const { data } = await send(paid);
      const receivedAt = new Date().toISOString();
      pass(10);
      await send(paid);
      expect(await bills()).toMatchObject([{ createdAt: paid.at, receivedAt, pricesDiffer: true }]);
      expect((await loadBill(cafe.restaurant, data.billId))?.bill).toMatchObject({ receivedAt, pricesDiffer: true });
    });

    it('taken on the live page for an order sold in a cut keeps the price notice, and a live order’s bill has neither', async () => {
      const cheap = await send(sale('dosa', { lines: sale('dosa').lines.map((line) => ({ ...line, paise: 1_000 })), totalPaise: 1_000 }));
      const pay = (orderId: string, paise: number) => takePayment(cafe.restaurant, { key: orderId, orderIds: [orderId], leftOutIds: [], seenTotalPaise: paise, discount: null, payments: [{ method: 'cash', paise }] }, true, new Date());
      const marked = await pay(cheap.data.orderId, 1_000);
      const plain = await pay((await live('dosa')).id, 12_000);
      expect(marked).toMatchObject({ pricesDiffer: true });
      expect(marked).not.toHaveProperty('receivedAt');
      for (const field of ['pricesDiffer', 'receivedAt']) expect(plain).not.toHaveProperty(field);
    });

    it('is never dated before its orders were placed, nor on an earlier day', async () => {
      setClock('2026-12-29T22:45:00.000Z'); // 4:15 am in Bengaluru on the 30th
      const order = await live('dosa');
      const later = sale('chai');
      await send(later);
      pass(5);
      for (const [named, paise] of [[{ orderId: order.id }, 12_000], [{ secret: later.secret }, 3_000]] as const) expect((await send(payment([named], paise, { minutesAgo: 60 }))).status).toBe(200);
      expect((await bills()).map((bill) => bill.createdAt)).toEqual([order.placedAt, later.at]);
      expect((await stored(order.id)).paidAt).toBe(order.placedAt);
    });

    it('can’t come before its order', async () => {
      expect(await send(payment([{ secret: generateToken() }], 12_000))).toMatchObject({ status: 409, error: expect.stringContaining('Send the order first'), refusal: { kind: 'order-first' } });
      expect(await bills()).toEqual([]);
    });

    it('says what is in the way: already paid with its bill, a new amount, or cancelled', async () => {
      const [paid, changed, cancelled] = [await live('dosa'), await live('dosa, chai'), await live('idli')];
      const bill = await takePayment(cafe.restaurant, { key: 'live', orderIds: [paid.id], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'upi', paise: 12_000 }] }, true, new Date());
      await tap(cafe.kitchen, { type: 'unavailable', lineId: changed.lines[1].id });
      await tap(cafe.kitchen, { type: 'cancel', orderId: cancelled.id, reason: 'Guest left' });
      expect(await send(payment([{ orderId: paid.id }], 12_000))).toEqual({ status: 409, success: false, error: `Order ${paid.number} is already paid, bill ${bill.number}.`, refusal: { kind: 'paid', orderNumber: paid.number, billId: bill.id, billNumber: bill.number } });
      expect(await send(payment([{ orderId: changed.id }], 15_000))).toEqual({ status: 409, success: false, error: `Order ${changed.number} is now ₹120.`, refusal: { kind: 'amount', orderNumbers: [changed.number], totalPaise: 12_000 } });
      expect(await send(payment([{ orderId: cancelled.id }], 6_000))).toMatchObject({ status: 409, refusal: { kind: 'cancelled', orderNumber: cancelled.number } });
      expect(await bills()).toHaveLength(1);
    });

    it('from two devices for one order makes one bill', async () => {
      const { id } = await live('dosa');
      const answers = await Promise.all([send(payment([{ orderId: id }], 12_000)), send(payment([{ orderId: id }], 12_000))]);
      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
      expect(answers.find((answer) => answer.status === 409)).toMatchObject({ refusal: { kind: 'paid', billNumber: 1 } });
    });

    it('with a discount needs an owner or the owner’s permission, but not to hear about a bill it already made', async () => {
      const { id } = await live('dosa');
      const made = payment([{ orderId: id }], 12_000, { discount: { kind: 'percent', value: 10, reason: 'Regular guest' }, payments: [{ method: 'cash', paise: 10_800 }] });
      await signInStaff();
      expect((await snapshot())).toMatchObject({ canDiscount: false, isOwner: false });
      expect(await send(made)).toMatchObject({ status: 409, refusal: { kind: 'discount' } });
      await changeOrdering(cafe, { staffDiscounts: true });
      expect((await snapshot())).toMatchObject({ canDiscount: true, isOwner: false });
      const first = await send(made);
      expect(first.status).toBe(200);
      await changeOrdering(cafe, { staffDiscounts: false });
      expect(await send(made)).toEqual(first);
    });

    it('with a discount staff gave waits for an owner to allow it, though an owner is signed in, unless staff may', async () => {
      const [one, two] = [await live('dosa'), await live('dosa')];
      const discounted = ({ id }: Order) => payment([{ orderId: id }], 12_000, { discount: { kind: 'percent', value: 10, reason: 'Friend' }, payments: [{ method: 'cash', paise: 10_800 }] });
      const [held, allowed] = [discounted(one), discounted(two)];
      await signInStaff();
      const theirs = { madeById: await userOf(session.token) };
      session.token = cafe.token;
      expect(await send(held, theirs)).toMatchObject({ status: 409, refusal: { kind: 'discount' } });
      expect(await bills()).toEqual([]);
      const first = await send(held, { ...theirs, allowedById: await userOf(cafe.token) });
      expect(first.status).toBe(200);
      expect(await send(held, theirs)).toEqual(first);
      await changeOrdering(cafe, { staffDiscounts: true });
      expect((await send(allowed, theirs)).status).toBe(200);
    });

    it('taken in the evening and sent the next morning is on the evening’s day', async () => {
      const { id } = await live('dosa');
      setClock('2026-12-30T04:30:00.000Z'); // 10 am the next day
      const made = payment([{ orderId: id }], 12_000, { minutesAgo: 20 * HOUR });
      expect((await send(made)).status).toBe(200);
      expect((await loadBills(cafe.restaurant, '2026-12-29', new Date())).bills).toMatchObject([{ slip: made.ref, createdAt: made.at }]);
      expect(await stored(id)).toMatchObject({ state: 'completed', paidAt: made.at });
    });

    describe('for an order the clock closed while it waited', () => {
      const closed = async (order: Order, sweep: boolean): Promise<void> => {
        if (sweep) await getOrdersRepository().sweep(new Date());
        expect((await stored(order.id)).state).toBe('closed');
      };
      it.each([true, false])('still counts, and nothing is owed back (swept: %s)', async (sweep) => {
        const order = await live('dosa');
        pass(7 * HOUR);
        await closed(order, sweep);
        expect(await send(payment([{ orderId: order.id }], 12_000, { minutesAgo: 6 * HOUR, told: false }))).toMatchObject({ status: 200, data: { servedUntold: [] } });
        expect(await stored(order.id)).toMatchObject({ state: 'completed', reason: null });
        expect((await today()).done).toMatchObject([{ orderId: order.id, paid: true, refundDue: false }]);
      });

      it('counts when it was taken after that too: 20 minutes into a Pay first order, or 7 hours into any other', async () => {
        const ordinary = await live('chai');
        pass(7 * HOUR);
        await changeOrdering(cafe, { payFirst: true });
        const payFirst = await live('dosa');
        const late = payment([{ orderId: ordinary.id }], 3_000, { told: false });
        pass(20);
        const later = payment([{ orderId: payFirst.id }], 12_000, { told: false });
        pass(10);
        for (const order of [ordinary, payFirst]) await closed(order, true);
        expect([(await send(late)).status, (await send(later)).status]).toEqual([200, 200]);
        expect(await stored(ordinary.id)).toMatchObject({ state: 'completed', paidAt: late.at });
        expect(await stored(payFirst.id)).toMatchObject({ state: 'placed', paidAt: later.at });
        expect((await board()).tickets.map((ticket) => ticket.number)).toEqual([payFirst.number]);
        const { open, done } = await today();
        expect([...open, ...done].map((row) => [row.paid, row.refundDue, row.refundPaise])).toEqual([[true, false, 0], [true, false, 0]]);
        expect((await bills()).map((bill) => bill.createdAt).sort()).toEqual([late.at, later.at]);
      });

      it('stays with the kitchen for 6 hours from then, however old a Pay first order is', async () => {
        await changeOrdering(cafe, { payFirst: true });
        const order = await live('dosa');
        pass(7 * HOUR);
        await send(payment([{ orderId: order.id }], 12_000, { minutesAgo: 10, told: false }));
        pass(5 * HOUR);
        expect(await stored(order.id)).toMatchObject({ state: 'placed' });
        expect((await today()).open).toMatchObject([{ orderId: order.id, paid: true, refundDue: false }]);
      });

      it('forgets the guest’s name and note 23 hours after a Pay first order was placed, even while the kitchen has it again', async () => {
        await changeOrdering(cafe, { payFirst: true });
        const order = await placeCounterOrder(cafe.restaurant, cart(dishes('dosa: for Meenakshi'), { service: 'takeaway', pickupName: 'Meenakshi' }), new Date());
        pass(20 * HOUR);
        await send(payment([{ orderId: order.id }], 12_000, { minutesAgo: 10, told: false }));
        expect(await stored(order.id)).toMatchObject({ state: 'placed', pickupName: 'Meenakshi' });
        pass(3 * HOUR);
        await getOrdersRepository().sweep(new Date());
        expect(await storedText()).not.toContain('Meenakshi');
        expect(await stored(order.id)).toMatchObject({ state: 'placed' });
      });

      it.each([
        { told: false, sentAfter: 30, state: 'placed', untold: false },
        { told: true, sentAfter: 30, state: 'completed', untold: false },
        { told: false, sentAfter: 3 * HOUR, state: 'completed', untold: true },
      ])('a Pay first one is $state when told is $told and it is sent $sentAfter minutes later', async ({ told, sentAfter, state, untold }) => {
        await changeOrdering(cafe, { payFirst: true });
        const order = await live('dosa');
        pass(5 + sentAfter);
        await closed(order, true);
        const made = payment([{ orderId: order.id }], 12_000, { minutesAgo: sentAfter, told });
        const first = await send(made);
        expect(first).toMatchObject({ status: 200, data: { servedUntold: untold ? [order.number] : [] } });
        expect(await send(made)).toEqual(first);
        expect(await stored(order.id)).toMatchObject({ state, paidAt: made.at, reason: null });
        const { tickets } = await board();
        expect(tickets).toHaveLength(state === 'placed' ? 1 : 0);
        if (state === 'placed') expect(tickets[0].queuedAt).toBe(new Date().toISOString());
        expect([...(await today()).open, ...(await today()).done]).toMatchObject([{ refundDue: false }]);
      });
    });

    it('the live page had taken for a Pay first order, then told to the kitchen in the cut, arrives as served, once', async () => {
      await changeOrdering(cafe, { payFirst: true });
      const order = await live('dosa');
      const made = payment([{ orderId: order.id }], 12_000, { told: true });
      await takePayment(cafe.restaurant, { key: made.key, orderIds: [order.id], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] }, true, new Date());
      expect((await board()).tickets).toHaveLength(1);
      pass(10);
      const first = await send(made);
      expect(first).toMatchObject({ status: 200, data: { servedUntold: [] } });
      const arrived = await stored(order.id);
      expect(arrived).toMatchObject({ state: 'completed' });
      expect((await board()).tickets).toEqual([]);
      expect((await today()).done).toMatchObject([{ orderId: order.id, paid: true, refundDue: false }]);
      expect(await send(made)).toEqual(first);
      expect(await stored(order.id)).toEqual(arrived);
    });

    it('sent again because staff told the kitchen while it was on its way isn’t cooked twice', async () => {
      await changeOrdering(cafe, { payFirst: true });
      const order = await live('dosa');
      const made = payment([{ orderId: order.id }], 12_000, { told: false });
      const first = await send(made);
      expect((await board()).tickets).toHaveLength(1);
      expect((await send({ ...made, told: true })).data).toEqual(first.data);
      expect((await board()).tickets).toEqual([]);
      expect(await stored(order.id)).toMatchObject({ state: 'completed', payment: { billId: first.data.billId } });
      expect(await bills()).toHaveLength(1);
    });

    it('for orders that come to more than one bill can be is refused, and nothing is recorded', async () => {
      const [dosa] = sale('dosa').lines;
      const lines = Array.from({ length: 6 }, () => ({ ...dosa, quantity: 20, paise: 10_000_000 }));
      const orders = [sale('dosa', { table: 0, lines, totalPaise: 1_200_000_000 }), sale('dosa', { table: 0, lines, totalPaise: 1_200_000_000 })];
      for (const order of orders) expect((await send(order)).status).toBe(200);
      expect(await send(payment(orders.map(({ secret }) => ({ secret })), 2_400_000_000))).toMatchObject({ status: 409, error: expect.stringContaining('fewer orders') });
      expect(await bills()).toEqual([]);
    });

    it('with half an emoji or a null character in the discount’s reason is recorded', async () => {
      const { id } = await live('dosa');
      const { data } = await send(payment([{ orderId: id }], 12_000, { discount: { kind: 'amount', value: 500, reason: 'Regular\u0000 \ud83c' }, payments: [{ method: 'cash', paise: 11_500 }] }));
      expect((await loadBill(cafe.restaurant, data.billId))?.bill.discount).toMatchObject({ reason: 'Regular \ufffd' });
    });

    describe('the live page took already, whose reply was lost', () => {
      /** Paid on the live page, then sent from the device with the reference on the paper the guest got. */
      const paidLive = async (orders: readonly Order[]): Promise<{ readonly billId: string; readonly resent: OfflinePayment }> => {
        const totalPaise = orders.reduce((sum, order) => sum + order.totalPaise, 0);
        const resent = payment(orders.map(({ id }) => ({ orderId: id })), totalPaise);
        const bill = await takePayment(cafe.restaurant, { key: resent.key, orderIds: orders.map(({ id }) => id), leftOutIds: [], seenTotalPaise: totalPaise, discount: null, payments: resent.payments }, true, new Date());
        expect((await loadBill(cafe.restaurant, bill.id))?.bill.slip).toBeUndefined();
        return { billId: bill.id, resent };
      };

      it('has the reference beside its bill, in the list, on its page and in print, and sending it again changes nothing', async () => {
        const { billId, resent } = await paidLive([await live('dosa', 0), await live('chai', 0)]);
        const other = await paidLive([await live('idli')]);
        expect((await send(resent)).data).toMatchObject({ billId });
        const shown = async () => (await bills()).map((bill) => [bill.billId, bill.slip]);
        expect(await shown()).toEqual([[other.billId, undefined], [billId, resent.ref]]);
        const page = await loadBill(cafe.restaurant, billId);
        expect(page && billRows(billSlip(page))).toContainEqual(expect.objectContaining({ text: `Slip ${resent.ref}` }));
        const saved = JSON.stringify(await storedOrders());
        pass(5);
        for (const again of [resent, { ...resent, ref: 'ZZZ-9' }]) expect((await send(again)).data).toMatchObject({ billId });
        expect(JSON.stringify(await storedOrders())).toBe(saved);
        expect(await shown()).toEqual([[other.billId, undefined], [billId, resent.ref]]);
      });

      it('finds the reference for an order sold a week before', async () => {
        const old = await send(sale('dosa', { minutesAgo: 7 * DAY, told: true }));
        const { billId, resent } = await paidLive([await stored(old.data.orderId)]);
        await send(resent);
        expect(await bills()).toMatchObject([{ billId, slip: resent.ref }]);
        expect((await loadBill(cafe.restaurant, billId))?.bill.slip).toBe(resent.ref);
      });

      it('leaves a bill that has its own reference as it is', async () => {
        const made = payment([{ orderId: (await live('dosa')).id }], 12_000);
        const { data } = await send(made);
        const saved = JSON.stringify(await storedOrders());
        await send({ ...made, ref: 'ZZZ-9' });
        expect(JSON.stringify(await storedOrders())).toBe(saved);
        expect(await bills()).toMatchObject([{ billId: data.billId, slip: made.ref }]);
      });
    });

    it('for a Pay first order that is still open reaches the kitchen, unless it was told', async () => {
      await changeOrdering(cafe, { payFirst: true });
      const [asked, told] = [await live('dosa'), await live('chai')];
      expect((await snapshot()).unpaid.map((order) => order.awaitingPayment)).toEqual([true, true]);
      pass(5);
      await send(payment([{ orderId: asked.id }], 12_000, { told: false }));
      await send(payment([{ orderId: told.id }], 3_000, { told: true }));
      expect((await board()).tickets.map((ticket) => ticket.number)).toEqual([asked.number]);
      expect((await stored(told.id)).state).toBe('completed');
    });
  });

  it('says when it was recorded, by our clock', async () => {
    const response = await post({ version: 1, restaurantId: cafe.id, sentAt: deviceTime(), sale: sale('dosa') });
    expect([response.status, response.headers.get(SERVER_TIME_HEADER)]).toEqual([200, new Date().toISOString()]);
  });

  describe('who may send', () => {
    it('is refused signed out, from another site, and for another restaurant, and nothing is saved', async () => {
      const made = { version: 1, restaurantId: cafe.id, sentAt: deviceTime(), sale: sale('dosa') };
      for (const headers of [{}, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site', origin: 'http://localhost:3000' }, { origin: 'https://evil.example' }, { origin: 'null' }] as Record<string, string>[]) expect((await post(made, headers)).status, JSON.stringify(headers)).toBe(403);
      const other = await openCafe();
      session.token = other.token;
      expect((await post(made)).status).toBe(403);
      session.token = null;
      const [posted, read] = [await post(made), await GET(new Request('http://internal/api'))];
      expect([posted.status, read.status]).toEqual([401, 401]);
      expect(await posted.json()).toEqual({ success: false, error: expect.stringContaining('Sign in again') });
      expect(await today()).toMatchObject({ open: [], done: [] });
    });

    it('can’t find or pay another restaurant’s order', async () => {
      const made = sale('dosa');
      const { data } = await send(made);
      const other = await openCafe();
      session.token = other.token;
      const change = { restaurantId: other.id };
      expect(await send(made, change)).toMatchObject({ status: 409 });
      expect(await send(payment([{ secret: made.secret }], 12_000), change)).toMatchObject({ status: 409, refusal: { kind: 'order-first' } });
      expect(await send(payment([{ orderId: data.orderId }], 12_000), change)).toMatchObject({ status: 409 });
      expect(await stored(data.orderId)).toMatchObject({ paidAt: null });
    });

    it('is asked to wait, and nothing is lost, when too much is going on', async () => {
      vi.spyOn(Object.getPrototypeOf(getOrdersRepository()) as OrdersRepository, 'place').mockRejectedValueOnce(new BusyError());
      const made = sale('dosa');
      const response = await post({ version: 1, restaurantId: cafe.id, sentAt: deviceTime(), sale: made });
      expect([response.status, response.headers.get('retry-after')]).toEqual([503, '2']);
      expect((await send(made)).status).toBe(200);
      // A minute's sending is used up on the limiter itself: 1,200 requests, each with a session to look up, took up to 5 seconds.
      const taken = vi.spyOn(RateLimiter.prototype, 'take');
      await post('nonsense');
      const [limiter, [restaurant, now]] = [taken.mock.contexts[0] as RateLimiter, taken.mock.calls[0]];
      while (limiter.take(restaurant, now).remaining > 0);
      const last = await post('nonsense');
      expect([last.status, Number(last.headers.get('retry-after')) > 0]).toEqual([429, true]);
    });

    it('is told when a sale can’t be read or doesn’t add up', async () => {
      expect((await post('nonsense')).status).toBe(422);
      expect(await send(sale('dosa', { totalPaise: 1 }))).toMatchObject({ status: 422 });
      expect(await send(sale('dosa'), { version: 2 })).toMatchObject({ status: 422 });
    });
  });

  describe('whether our server works, which a page asks before each refresh', () => {
    it('says yes to whoever may sell and nothing else, and tells apart who is signed out', async () => {
      const response = await HEAD();
      expect([response.status, (await response.json()).data]).toEqual([200, null]);
      session.token = null;
      expect((await HEAD()).status).toBe(401);
    });

    it('fails when orders can’t be read', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const pool = databasePool();
      const real = pool?.query.bind(pool);
      if (pool && real) vi.spyOn(pool, 'query').mockImplementation((text, values) => (/FROM orders/.test(text) ? Promise.reject(new Error('connection refused')) : real(text, values)));
      // A folder can't be read as a file.
      else process.env.ORDERS_DATA_FILE = tmpdir();
      expect((await HEAD()).status).toBe(500);
    });

    it.runIf(store === 'Postgres')('reads who is asking and no order, and never the menu', async () => {
      const pool = databasePool() as NonNullable<ReturnType<typeof databasePool>>;
      const read = vi.spyOn(pool, 'query');
      await HEAD();
      expect(read.mock.calls.map(([, values]) => values)).toEqual([['accounts'], [cafe.id, []]]);
      expect((await read.mock.results[1].value).rows).toEqual([]);
    });
  });

  describe('what the device takes along', () => {
    it('has the unpaid orders with no guest’s name or note, and doesn’t change until something does', async () => {
      await placeCounterOrder(cafe.restaurant, cart(dishes('2 dosa: Meenakshi is allergic'), { service: 'takeaway', pickupName: 'Meenakshi' }), new Date());
      const response = await GET(new Request('http://internal/api'));
      const text = await response.text();
      expect(text).not.toContain('Meenakshi');
      expect(response.headers.get('cache-control')).toBe('private, no-cache');
      expect(response.headers.get(SERVER_TIME_HEADER)).toBe(new Date().toISOString());
      const known = offlineSnapshotSchema.parse(JSON.parse(text).data);
      expect(known).toMatchObject({ restaurantId: cafe.id, timeZone: 'Asia/Kolkata', canDiscount: true, isOwner: true, savedAt: new Date().toISOString(), unpaid: [{ totalPaise: 24_000, awaitingPayment: false, lines: [{ name: 'Masala dosa', quantity: 2, paise: 12_000 }] }] });
      expect(known.tables).toHaveLength(12);
      pass(1);
      const again = (): Promise<Response> => GET(new Request('http://internal/api', { headers: { 'if-none-match': response.headers.get('etag') ?? '' } }));
      const same = await again();
      expect([same.status, same.headers.get(SERVER_TIME_HEADER)]).toEqual([304, new Date().toISOString()]);
      await setPrice(cafe, 'chai', 3_500);
      expect((await again()).status).toBe(200);
    });

    it('says which order is which by the hash of its secret, never the secret', async () => {
      const made = sale('dosa');
      const { data } = await send(made);
      const taken = cart(dishes('chai'), { service: 'takeaway' });
      const order = await placeCounterOrder(cafe.restaurant, taken, new Date());
      const known = await snapshot();
      expect(known.unpaid.map(({ orderId, secretHash }) => [orderId, secretHash])).toEqual(expect.arrayContaining([[data.orderId, hashSecret(made.secret)], [order.id, hashSecret(taken.secret)]]));
      for (const secret of [made.secret, taken.secret]) expect(JSON.stringify(known)).not.toContain(secret);
      const logged = JSON.stringify(vi.mocked(console.info).mock.calls);
      for (const secret of [made.secret, taken.secret]) expect(logged).not.toContain(hashSecret(secret));
    });

    it('has the reference on paper of an order that was sold without internet, and only of those', async () => {
      const made = sale('dosa');
      const { data } = await send(made);
      const { id } = await live('chai');
      const refs = new Map((await snapshot()).unpaid.map(({ orderId, ref: slip }) => [orderId, slip]));
      expect([refs.get(data.orderId), refs.get(id)]).toEqual([made.ref, undefined]);
    });

    it('says which dishes of an order that waits for payment aren’t veg, for its ticket', async () => {
      await changeOrdering(cafe, { payFirst: true });
      await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.map((item) => (item.id === 'biryani' ? { ...item, diet: 'nonveg' as const } : item)) })) }));
      await live('biryani, dosa');
      expect((await snapshot()).unpaid[0].lines).toMatchObject([{ name: 'Biryani', diet: 'nonveg' }, { name: 'Masala dosa', diet: 'veg' }]);
    });

    it('has a guest’s note only on its own dish in an order that waits for payment', async () => {
      await live('dosa: extra hot');
      await changeOrdering(cafe, { payFirst: true });
      const waiting = await live('dosa: no nuts, dosa, chai');
      const linesNow = async () => (await snapshot()).unpaid.find(({ orderId }) => orderId === waiting.id)?.lines;
      expect((await linesNow())?.map(({ name, quantity, note }) => [name, quantity, note])).toEqual([['Masala dosa', 1, 'no nuts'], ['Masala dosa', 1, undefined], ['Chai', 1, undefined]]);
      expect(JSON.stringify(await snapshot())).not.toContain('extra hot');
      await send(payment([{ orderId: waiting.id }], 27_000, { told: false }));
      expect(JSON.stringify(await snapshot())).not.toContain('no nuts');
    });
  });
});
