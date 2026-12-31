import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as NOTIFY } from '@/app/api/o/[secret]/notify/route';
import sweepOrders from '../../../netlify/functions/sweep-orders';
import { takePayment } from './billing';
import { placeCounterOrder } from './counter';
import { moveOrders } from './kitchen';
import { loadPastDay } from './past-orders';
import type { KitchenMove } from './schema';
import { loadOrdersToday } from './studio';
import { accessOf } from './verify-books';
import { boardOf, cart, changeOrdering, dishes, linesOf, menuAt, openCafe, orderAt, pass, placed, post, setClock, START, statusOf, tap, type Tap, ticketOf, type Cafe } from './verify-harness';
import { closeStorage, openStorage, rewriteOrders, startPostgres, stopPostgres, storedOrders, STORES } from './verify-storage';

/** QA's checks of what the clock does to an order (MT-107's order model, D3 and D5): the 04:00 day, 15 minutes unpaid, 45 minutes Ready, 6 hours unfinished (since 1 January 2027 a paid one completes, D10), 24 hours for names and notes, 30 days for orders. On both kinds of storage. */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

/** A time in Bengaluru on 29 (or 30) December 2026. */
const ist = (time: string, day = 29): string => new Date(`2026-12-${day}T${time}:00+05:30`).toISOString();
const HOUR = 60;
const DAY = 24 * HOUR;

describe.each(STORES)('the clock, on %s', (store) => {
  let cafe: Cafe;
  let table: string;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    table = cafe.tables[0].link;
  });
  afterEach(async () => {
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const board = async () => (await boardOf(cafe.kitchen)).data;
  const state = async (secret: string) => (await statusOf(secret)).data?.state;
  const press = async (move: Tap) => tap(cafe.kitchen, move);
  const today = () => loadOrdersToday(cafe.restaurant, new Date());
  /** The display is seen first, as it would be all day, so ordering is open. */
  const orderNow = async (...wanted: string[]) => {
    await board();
    return placed(table, cart(dishes(...wanted), { pickupName: 'Asha Rao' }));
  };
  const finish = async (number: number): Promise<string> => {
    const ticket = ticketOf(await board(), number);
    await press({ type: 'done', lineIds: linesOf(ticket) });
    return ticket.orderId;
  };

  describe('the ordering day turns over at 04:00, not at midnight', () => {
    it('numbers restart at 04:00 from the start number, past one still open', async () => {
      await changeOrdering(cafe, { startNumber: 501 });
      setClock(ist('23:50'));
      const open = await orderNow('dosa');
      expect(open.number).toBe(501);
      const second = await orderNow('dosa');
      setClock(ist('00:10', 30));
      expect((await orderNow('dosa')).number).toBe(503);
      setClock(ist('03:59', 30));
      expect((await menuAt(table)).data.businessDay).toBe('2026-12-29');
      expect((await orderNow('dosa')).number).toBe(504);
      await finish(second.number);
      await press({ type: 'complete', orderId: (await board()).ready[0].orderId });
      setClock(ist('04:00', 30));
      expect((await menuAt(table)).data.businessDay).toBe('2026-12-30');
      expect((await orderNow('dosa')).number).toBe(502);
      expect((await orderNow('dosa')).number).toBe(505);
    });

    it('an unfinished order from before stays on the board and can still be finished and followed', async () => {
      setClock(ist('03:50', 30));
      const { secret, number } = await orderNow('dosa');
      await press({ type: 'start', lineIds: linesOf(ticketOf(await board(), number)) });
      setClock(ist('04:10', 30));
      expect((await today()).open.map((row) => row.number)).toEqual([number]);
      await finish(number);
      expect(await state(secret)).toBe('ready');
    });

    it('a guest’s link works until the 04:00 after the order ended, then says it no longer works', async () => {
      setClock(ist('03:00', 30));
      const early = await orderNow('dosa');
      const late = await orderNow('dosa');
      const [earlyId, lateId] = [await finish(early.number), await finish(late.number)];
      await press({ type: 'complete', orderId: earlyId });
      setClock(ist('03:59', 30));
      expect(await state(early.secret)).toBe('completed');
      // Ready since 3:00, so it completed itself at 3:45; bring it back so it ends after the cutoff.
      await press({ type: 'reopen', orderId: lateId });
      setClock(ist('04:01', 30));
      const gone = await statusOf(early.secret);
      expect([gone.status, gone.error]).toEqual([404, 'This order link no longer works. Ask the staff if you need help.']);
      await press({ type: 'complete', orderId: lateId });
      expect(await state(late.secret)).toBe('completed');
      setClock(ist('03:59', 31));
      expect(await state(late.secret)).toBe('completed');
      setClock(ist('04:00', 31));
      expect((await statusOf(late.secret)).status).toBe(404);
    });

    it.each([
      ['before', '03:55'],
      ['after', '04:10'],
    ])('a refund owed for an order cancelled just %s 04:00 stays on the Orders page until staff mark it refunded', async (_name, cancelledAt) => {
      await changeOrdering(cafe, { payFirst: true });
      setClock(ist('03:50', 30));
      const { number } = await orderNow('2 dosa');
      const [{ orderId }] = (await board()).awaitingPayment;
      await press({ type: 'paid', orderId, amountPaise: 24_000 });
      setClock(ist(cancelledAt, 30));
      await press({ type: 'cancel', orderId, reason: 'Ran out of gas' });
      setClock(ist('04:15', 30));
      const { open, done } = await today();
      expect([...open, ...done].find((row) => row.orderId === orderId)).toMatchObject({ number, refundDue: true, refundPaise: 24_000 });
    });
  });

  describe('an order counts in the ordering day it ends in', () => {
    it('one placed before 04:00 and served after it is in the new day’s takings and lists, and can be brought back on the display', async () => {
      setClock(ist('03:50', 30));
      const { number } = await orderNow('2 dosa');
      setClock(ist('04:10', 30));
      const orderId = await finish(number);
      expect((await today()).completedPaise).toBe(0);
      const { recent } = (await press({ type: 'complete', orderId })).data;
      expect(recent.map((ticket) => ticket.orderId)).toEqual([orderId]);
      expect(await today()).toMatchObject({ completedCount: 1, completedPaise: 24_000, done: [{ orderId }] });
    });

    it.each([
      ['a tap', '03:50', true],
      ['the clock', '03:10', false],
    ])('one that %s ended before 04:00 stays in the day before, also when nobody looked until after', async (_name, readyAt, tapped) => {
      setClock(ist(readyAt, 30));
      const orderId = await finish((await orderNow('2 dosa')).number);
      if (tapped) {
        await press({ type: 'complete', orderId });
        expect(await today()).toMatchObject({ completedCount: 1, completedPaise: 24_000 });
      }
      setClock(ist('04:10', 30));
      // No sale of the new day, but still there to be paid for (MT-113).
      expect(await today()).toMatchObject({ completedCount: 0, completedPaise: 0, done: [{ orderId, paid: false, canReopen: false }] });
      expect((await board()).recent).toEqual([]);
    });

    it('one the clock completes after 04:00 is the new day’s', async () => {
      setClock(ist('03:30', 30));
      await finish((await orderNow('2 dosa')).number);
      setClock(ist('04:20', 30));
      expect(await today()).toMatchObject({ completedCount: 1, completedPaise: 24_000 });
    });
  });

  it('a refund owed is still on the Orders page days later, is no sale, and goes once marked refunded', async () => {
    await changeOrdering(cafe, { payFirst: true });
    await orderNow('2 dosa', 'chai');
    const [{ orderId }] = (await board()).awaitingPayment;
    await press({ type: 'paid', orderId, amountPaise: 27_000 });
    const [{ lines }] = (await board()).tickets;
    pass(1);
    await press({ type: 'done', lineIds: [lines[0].id] });
    await press({ type: 'unavailable', lineId: lines[1].id });
    await press({ type: 'complete', orderId });
    pass(3 * DAY);
    expect(await today()).toMatchObject({ completedCount: 0, completedPaise: 0, done: [{ orderId, refundDue: true, refundPaise: 3_000 }] });
    expect((await press({ type: 'refunded', orderId, amountPaise: 3_000 })).status).toBe(200);
    expect((await today()).done).toEqual([]);
  });

  it.each(['never started', 'started'])('a paid order the kitchen %s completes at 6 hours, is a sale and is owed nothing (D10)', async (how) => {
    await changeOrdering(cafe, { payFirst: true });
    const { secret } = await orderNow('2 dosa');
    const [{ orderId }] = (await board()).awaitingPayment;
    await press({ type: 'paid', orderId, amountPaise: 24_000 });
    if (how === 'started') await press({ type: 'start', lineIds: linesOf((await board()).tickets[0]) });
    pass(6 * HOUR - 0.1);
    expect((await today()).open).toMatchObject([{ orderId, refundDue: false }]);
    pass(0.1);
    expect(await today()).toMatchObject({ open: [], completedCount: 1, completedPaise: 24_000, done: [{ orderId, state: 'completed', refundDue: false }] });
    expect((await statusOf(secret)).data).toMatchObject({ state: 'completed', refundDue: false });
  });

  describe('a shop with no kitchen display, where nobody taps Start or Done (D10)', () => {
    const move = (change: KitchenMove) => moveOrders(cafe.restaurant, change, true, new Date(), { kind: 'person', id: 'u1', name: null });
    /** Taken and paid for at the counter. */
    const soldAtCounter = async (): Promise<string> => {
      await changeOrdering(cafe, (ordering) => ({ ...ordering, devices: [] }));
      const order = await placeCounterOrder(cafe.restaurant, cart(dishes('2 dosa'), { service: 'takeaway' }), new Date());
      await takePayment(cafe.restaurant, { key: 'at-the-till', orderIds: [order.id], leftOutIds: [], seenTotalPaise: 24_000, discount: null, payments: [{ method: 'cash', paise: 24_000 }] }, false, new Date());
      return order.id;
    };

    it('a paid counter order is owed nothing 7 hours later, is a sale, and is completed in Past orders', async () => {
      const orderId = await soldAtCounter();
      pass(7 * HOUR);
      expect(await today()).toMatchObject({ open: [], completedCount: 1, completedPaise: 24_000, done: [{ orderId, refundDue: false }] });
      expect(await loadPastDay(accessOf(cafe.restaurant), '2026-12-29', new Date())).toMatchObject({ completedCount: 1, completedPaise: 24_000, notMadeCount: 0, orders: [{ orderId, state: 'completed', paid: true }] });
    });

    it('brought back and cancelled, it shows the refund, with time to do both', async () => {
      const orderId = await soldAtCounter();
      pass(7 * HOUR);
      const [row] = (await today()).done;
      expect(row).toMatchObject({ orderId, canReopen: true });
      await move({ type: 'reopen', orderId });
      pass(2);
      expect((await today()).open).toMatchObject([{ orderId }]);
      await move({ type: 'cancel', orderId, reason: 'The guest got nothing' });
      expect(await today()).toMatchObject({ open: [], completedCount: 0, done: [{ orderId, state: 'cancelled', refundDue: true, refundPaise: 24_000 }] });
    });

    it('one cancelled before the 6 hours is owed its money too', async () => {
      const orderId = await soldAtCounter();
      pass(5 * HOUR);
      await move({ type: 'cancel', orderId, reason: 'The guest got nothing' });
      pass(3 * HOUR);
      expect((await today()).done).toMatchObject([{ orderId, state: 'cancelled', refundDue: true, refundPaise: 24_000 }]);
    });
  });

  it('a dish that ran out after payment is still owed after the 6 hours, and only that dish', async () => {
    await changeOrdering(cafe, { payFirst: true });
    await orderNow('2 dosa', 'chai');
    const [{ orderId }] = (await board()).awaitingPayment;
    await press({ type: 'paid', orderId, amountPaise: 27_000 });
    const [{ lines }] = (await board()).tickets;
    await press({ type: 'unavailable', lineId: lines[1].id });
    pass(7 * HOUR);
    expect((await today()).done).toMatchObject([{ orderId, state: 'completed', refundDue: true, refundPaise: 3_000 }]);
  });

  it('an order stored as closed and paid by the version before is owed nothing', async () => {
    await changeOrdering(cafe, { payFirst: true });
    await orderNow('2 dosa');
    const [{ orderId }] = (await board()).awaitingPayment;
    await press({ type: 'paid', orderId, amountPaise: 24_000 });
    pass(6 * HOUR);
    const endedAt = new Date().toISOString();
    await rewriteOrders((order) => ({ ...order, state: 'closed', endedAt, updatedAt: endedAt }));
    pass(5);
    const { open, done } = await today();
    expect([...open, ...done].filter((row) => row.refundDue || (row.refundPaise ?? 0) > 0)).toEqual([]);
    expect(await loadPastDay(accessOf(cafe.restaurant), '2026-12-29', new Date())).toMatchObject({ orders: [{ orderId, paid: true }] });
  });

  describe('an unpaid Pay first order', () => {
    it('closes at 15 minutes, frees its place at the table, and can no longer be paid', async () => {
      await changeOrdering(cafe, { payFirst: true });
      const orders = [];
      for (let index = 0; index < 10; index += 1) orders.push(await orderNow('dosa'));
      const [{ orderId }] = (await board()).awaitingPayment;
      setClock(START + 15 * 60_000 - 1_000);
      await board();
      expect(await state(orders[0].secret)).toBe('placed');
      expect((await orderAt(table, cart(dishes('dosa')))).refusal.kind).toBe('busy');
      setClock(START + 15 * 60_000);
      expect((await statusOf(orders[0].secret)).data).toMatchObject({ state: 'closed', awaitingPayment: false, refundDue: false });
      expect((await board()).awaitingPayment).toEqual([]);
      expect((await press({ type: 'paid', orderId, amountPaise: 12_000 })).status).toBe(409);
      expect((await orderAt(table, cart(dishes('dosa')))).status).toBe(201);
    });

    it('doesn’t close once paid, and an ordinary order waiting its turn never closes at 15 minutes (D5)', async () => {
      const ordinary = await orderNow('dosa');
      await changeOrdering(cafe, { payFirst: true });
      const paid = await orderNow('idli');
      pass(14);
      await press({ type: 'paid', orderId: (await board()).awaitingPayment[0].orderId, amountPaise: 6_000 });
      pass(120);
      expect([await state(ordinary.secret), await state(paid.secret)]).toEqual(['placed', 'placed']);
      expect((await board()).tickets.map((ticket) => ticket.number)).toEqual([1, 2]);
    });
  });

  it('a Ready order completes itself after 45 minutes, counted from the last time it became Ready, and is a sale', async () => {
    const { secret, number } = await orderNow('dosa');
    await finish(number);
    pass(40);
    await press({ type: 'undo', lineIds: [...(await board()).ready[0].lineIds] });
    await finish(number);
    pass(44.9);
    expect(await state(secret)).toBe('ready');
    pass(0.1);
    expect(await state(secret)).toBe('completed');
    expect((await board()).ready).toEqual([]);
    expect(await today()).toMatchObject({ open: [], completedCount: 1, completedPaise: 12_000 });
  });

  it('an unpaid order never finished closes at 6 hours, started or not, is no sale and is owed nothing', async () => {
    const [waiting, started] = [await orderNow('dosa'), await orderNow('idli')];
    await press({ type: 'start', lineIds: linesOf(ticketOf(await board(), started.number)) });
    pass(6 * HOUR - 0.1);
    expect([await state(waiting.secret), await state(started.secret)]).toEqual(['placed', 'preparing']);
    pass(0.1);
    expect([await state(waiting.secret), await state(started.secret)]).toEqual(['closed', 'closed']);
    expect((await board()).tickets).toEqual([]);
    const now = await today();
    expect(now).toMatchObject({ open: [], completedCount: 0, completedPaise: 0 });
    expect(now.done.filter((row) => row.refundDue)).toEqual([]);
  });

  describe('forgetting (D3)', () => {
    const words = async (): Promise<string> => JSON.stringify((await storedOrders())[0]);

    it.each(['completed', 'cancelled', 'never touched'])('an order that was %s keeps no name or note in storage after 24 hours, cleared by an order somewhere else', async (end) => {
      const other = await openCafe();
      const { number } = await orderNow('dosa: no garlic please', 'chai');
      if (end === 'completed') await press({ type: 'complete', orderId: await finish(number) });
      if (end === 'cancelled') await press({ type: 'cancel', orderId: ticketOf(await board(), number).orderId, reason: 'Mistake' });
      const elsewhere = async (minutes: number): Promise<void> => {
        setClock(START + minutes * 60_000);
        await boardOf(other.kitchen);
        await placed(other.tables[0].link, cart(dishes('chai')));
      };
      await elsewhere(20 * HOUR);
      expect(await words()).toContain('Asha Rao');
      await elsewhere(DAY + 1);
      const left = await words();
      expect(left).toContain('Masala dosa');
      for (const word of ['Asha', 'garlic']) expect(left).not.toContain(word);
      await elsewhere(30 * DAY - 1);
      expect(await words()).toContain(cafe.id);
      await elsewhere(30 * DAY + 1);
      expect(JSON.stringify(await storedOrders())).not.toContain(cafe.id);
    });

    it('the hourly job does it on days nobody orders', async () => {
      await orderNow('dosa: no garlic please');
      setClock(START + DAY * 60_000);
      await sweepOrders();
      expect(await words()).not.toMatch(/Asha|garlic/);
      setClock(START + (30 * DAY + 1) * 60_000);
      await sweepOrders();
      expect(await storedOrders()).toEqual([]);
    });

    it('a guest’s push address is kept with the open order only, and goes when it ends by a tap or by the clock', async () => {
      const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/guest-phone', keys: { p256dh: 'BPk', auth: 'xyz' } };
      const ask = (secret: string) => NOTIFY(post(subscription), { params: Promise.resolve({ secret }) });
      const saved = async () => (JSON.stringify(await storedOrders()).match(/guest-phone/g) ?? []).length;
      const [collected, forgotten] = [await orderNow('dosa'), await orderNow('idli')];
      for (const { secret } of [collected, forgotten]) expect((await ask(secret)).status).toBe(200);
      expect(await saved()).toBe(2);
      const orderId = await finish(collected.number);
      await finish(forgotten.number);
      await press({ type: 'complete', orderId });
      expect(await saved()).toBe(1);
      pass(46);
      await sweepOrders();
      expect(await saved()).toBe(0);
      expect((await ask(collected.secret)).status).toBe(409);
      expect(await saved()).toBe(0);
    });
  });
});
