import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { currentAccess, hasRestaurant } from '@/features/accounts/session';
import type { Order, OrderLine } from '@/features/orders/schema';
import { boardOf, cancelOf, cart, dishes, kioskOrder, pass, placed, setClock, START, statusOf, tap } from '@/features/orders/verify-harness';
import { breakStock, closeStorage, openStorage, startPostgres, stopPostgres, storedStock, STORES } from '@/features/orders/verify-storage';
import { generateToken } from '@/features/screens/tokens';
import sweepOrders from '../../../netlify/functions/sweep-orders';
import type { OwnerStock } from './contract';
import { portionsHeld, Shop, works, type AllActions, type AllStockActions } from './verify-shop';

/**
 * QA's checks that sales take the right stock, once, and that stock never gets in a sale's way (MT-116: "What takes
 * stock", checks 3 to 7, 11, 12, 16 and 19, and ADR-016). Every figure is worked out by hand from a 100 g dosa. What is left is
 * read from storage without opening Stock, except where opening it is the point, so a sale that forgot to tell stock fails here.
 */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
const later = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[] }));
vi.mock('next/server', async (original) => ({ ...(await original<{ NextRequest: typeof NextRequest }>()), connection: async () => undefined, after: (task: () => Promise<void>) => void later.tasks.push(task) }));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
const orders: AllActions = await import('@/app/studio/orders/actions');
const stock: AllStockActions = await import('@/app/studio/stock/actions');
const { POST } = await import('@/app/api/studio/offline/route');
const { loadStock } = await import('./studio');
const { LowStockToday } = await import('./components/low-stock-today');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('what sales take, on %s', (store) => {
  let shop: Shop;
  /** 3 kg counted, 100 g in a dosa. */
  let paneer: string;
  let logged: { readonly mock: { readonly calls: readonly unknown[][] } };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    for (const level of ['info', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    later.tasks = [];
    await openStorage(store);
    shop = await Shop.open(orders, stock, later.tasks, (cafe) => void (session.token = cafe.token));
    paneer = await shop.track('Paneer', { count: '3 kg', uses: { dosa: '100 g' } });
  });
  afterEach(async () => {
    session.token = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    await closeStorage();
  });

  const open = async (): Promise<OwnerStock> => {
    const access = await currentAccess();
    if (!hasRestaurant(access)) throw new Error('Nobody is signed in.');
    return (await loadStock(access, new Date())) as OwnerStock;
  };
  const shown = async (): Promise<number | null | undefined> => (await open()).ingredients.find(({ id }) => id === paneer)?.level;
  const send = async (sale: object): Promise<number> => {
    const body = { version: 1, restaurantId: shop.cafe.id, sentAt: new Date().toISOString(), sale };
    return (await POST(new Request('http://localhost:3000/api/studio/offline', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify(body) }))).status;
  };
  const roll = { itemId: 'dosa', categoryId: 'mains', categoryName: 'Mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', paise: 12_000, quantity: 1, note: '' };
  const offline = (at: string) => {
    const secret = generateToken();
    return {
      order: { kind: 'order', secret, ref: 'KTP-1', at, service: 'takeaway', table: null, pickupName: '', lines: [roll], totalPaise: 12_000, told: true },
      payment: { kind: 'payment', key: generateToken(), ref: 'KTP-2', at, orders: [{ secret }], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }], told: true },
    };
  };
  const wasLogged = (event: string): boolean => logged.mock.calls.some((call) => String(call[0]).includes(event));

  describe.each(['recipes', 'movements', 'all'] as const)('with stock’s storage down: %s', (part) => {
    it('orders are placed, cooked, paid, cancelled and sent after a cut as usual, and Stock is right once it is back (check 12)', async () => {
      const down = breakStock(part);
      // A guest at a table: 1 roll, cooked and paid.
      const guest = await placed(shop.cafe.tables[0].link, cart(dishes('dosa')));
      const ticket = (await shop.board()).data.tickets.find(({ number }) => number === guest.number);
      const lineIds = ticket?.lines.map(({ id }) => id) ?? [];
      const orderId = ticket?.orderId ?? '';
      for (const type of ['start', 'undo', 'start', 'done'] as const) expect(await shop.taps({ type, lineIds })).toBe(200);
      expect((await tap(shop.cafe.kitchen, { type: 'paid', orderId, amountPaise: 12_000 })).status).toBe(200);
      expect(await shop.taps({ type: 'complete', orderId })).toBe(200);
      expect((await statusOf(guest.secret)).data.state).toBe('completed');
      // The kiosk: 2 rolls, waiting.
      expect((await kioskOrder(shop.cafe.kiosk, cart(dishes('2 dosa')))).status).toBe(201);
      // The counter: 3 rolls paid; then 4 paid and cancelled before anyone cooked.
      await shop.pay((await shop.sell('3 dosa')).id, 36_000);
      const four = await shop.sell('4 dosa');
      await shop.pay(four.id, 48_000);
      expect(await shop.taps({ type: 'cancel', orderId: four.id, reason: 'They left' })).toBe(200);
      // A guest who changes their mind.
      const gone = await placed(shop.cafe.tables[1].link, cart(dishes('5 dosa')));
      expect((await cancelOf(gone.secret)).data.state).toBe('cancelled');
      // One sold in a cut, with its payment.
      const cut = offline(new Date().toISOString());
      expect([await send(cut.order), await send(cut.payment)]).toEqual([200, 200]);
      // Today still opens, without its card.
      await expect(LowStockToday({ restaurant: shop.cafe.restaurant, now: new Date() })).resolves.toBeTruthy();

      await shop.settle();
      expect(wasLogged('stock.follow_failed')).toBe(true);
      down.mend();
      expect((await storedStock(shop.cafe.id)).levels.get(paneer)).toBe(3_000);

      // 1 for the guest, 3 paid at the counter, 1 from the cut: 500 g. The kiosk's 2 wait, and the other 9 were cancelled.
      expect(await shown()).toBe(2_500);
      await sweepOrders();
      expect(await shown()).toBe(2_500);
    });

    it('the hourly clean-up still ends orders, and catches up by itself once stock is back', async () => {
      const down = breakStock(part);
      const paid = await shop.sell('2 dosa');
      await shop.pay(paid.id, 24_000);
      const unpaid = await shop.sell('dosa');
      await shop.settle();
      pass(6 * 60 + 1);
      await sweepOrders().catch(() => undefined);
      expect([(await shop.order(paid.id)).state, (await shop.order(unpaid.id)).state]).toEqual(['completed', 'closed']);
      down.mend();
      await sweepOrders();
      expect((await storedStock(shop.cafe.id)).levels.get(paneer)).toBe(2_800);
    });

    it('what someone typed is refused with “Try again”, and the same save goes in once afterwards', async () => {
      const key = generateToken();
      const down = breakStock(part);
      expect(await shop.record('bought', paneer, '2 kg', { key })).toMatchObject({ status: 'error', message: expect.stringMatching(/Try again\.$/) });
      down.mend();
      await works(shop.record('bought', paneer, '2 kg', { key }));
      await works(shop.record('bought', paneer, '2 kg', { key }));
      expect(await shop.left(paneer)).toBe(5_000);
    });
  });

  it('a sale from a cut that ended days ago is caught too, though stock was down when it arrived', async () => {
    const cut = offline(new Date().toISOString());
    pass(4 * 24 * 60);
    await boardOf(shop.cafe.kitchen);
    const down = breakStock('all');
    expect([await send(cut.order), await send(cut.payment)]).toEqual([200, 200]);
    await shop.settle();
    down.mend();
    await sweepOrders();
    expect(await shown()).toBe(2_900);
  });

  it('a sale is answered before stock is even looked at', async () => {
    await shop.pay((await shop.sell('2 dosa')).id, 24_000);
    expect((await storedStock(shop.cafe.id)).levels.get(paneer)).toBe(3_000);
    expect(await shop.left(paneer)).toBe(2_800);
  });

  describe('the table of what takes stock', () => {
    it('2 rolls started take 200 g; done, paid and completed take no more (check 3)', async () => {
      const sold = await shop.sell('2 dosa');
      expect(await shop.left(paneer)).toBe(3_000);
      const lineIds = (await shop.lines(sold.id)).map(({ id }) => id);
      await shop.taps({ type: 'start', lineIds });
      expect(await shop.left(paneer)).toBe(2_800);
      await shop.taps({ type: 'done', lineIds });
      expect(await shop.left(paneer)).toBe(2_800);
      await shop.pay(sold.id, 24_000);
      expect(await shop.left(paneer)).toBe(2_800);
      await shop.taps({ type: 'complete', orderId: sold.id });
      expect(await shop.left(paneer)).toBe(2_800);
      await shop.taps({ type: 'reopen', orderId: sold.id });
      expect(await shop.left(paneer)).toBe(2_800);
    });

    it('a paid order takes it before it is cooked, and gives all of it back when it is cancelled (check 4)', async () => {
      const sold = await shop.sell('2 dosa', 'dosa: crisp');
      await shop.pay(sold.id, 36_000);
      expect(await shop.left(paneer)).toBe(2_700);
      await shop.taps({ type: 'cancel', orderId: sold.id, reason: 'They left' });
      expect(await shop.left(paneer)).toBe(3_000);
    });

    it('cancelled with 1 of 2 dishes started, paid or not, keeps only that one (check 5)', async () => {
      const none = await shop.sell('2 dosa');
      await shop.taps({ type: 'cancel', orderId: none.id, reason: 'They left' });
      expect(await shop.left(paneer)).toBe(3_000);
      for (const [paid, after] of [[false, 2_900], [true, 2_800]] as const) {
        const sold = await shop.sell('dosa: one', 'dosa: two');
        await shop.taps({ type: 'start', lineIds: [(await shop.lines(sold.id))[0].id] });
        if (paid) await shop.pay(sold.id, 24_000);
        await shop.taps({ type: 'cancel', orderId: sold.id, reason: 'They left' });
        expect(await shop.left(paneer)).toBe(after);
      }
    });

    it('a start undone puts it back; on a paid order it stays taken, once (check 6)', async () => {
      const sold = await shop.sell('dosa');
      const lineIds = (await shop.lines(sold.id)).map(({ id }) => id);
      await shop.taps({ type: 'start', lineIds });
      expect(await shop.left(paneer)).toBe(2_900);
      await shop.taps({ type: 'undo', lineIds });
      expect(await shop.left(paneer)).toBe(3_000);
      await shop.pay(sold.id, 12_000);
      pass(1);
      await shop.taps({ type: 'start', lineIds });
      expect(await shop.left(paneer)).toBe(2_900);
      await shop.taps({ type: 'undo', lineIds });
      expect(await shop.left(paneer)).toBe(2_900);
      await shop.taps({ type: 'cancel', orderId: sold.id, reason: 'They left' });
      expect(await shop.left(paneer)).toBe(3_000);
    });

    it('a dish that ran out is put back, from a started one and from a paid one', async () => {
      const started = await shop.sell('2 dosa');
      const [line] = await shop.lines(started.id);
      await shop.taps({ type: 'start', lineIds: [line.id] });
      const paid = await shop.sell('dosa', 'chai');
      await shop.pay(paid.id, 15_000);
      expect(await shop.left(paneer)).toBe(2_700);
      await shop.taps({ type: 'unavailable', lineId: line.id });
      expect(await shop.left(paneer)).toBe(2_900);
      await shop.taps({ type: 'unavailable', lineId: (await shop.lines(paid.id))[0].id });
      expect(await shop.left(paneer)).toBe(3_000);
    });

    it('after 6 hours a paid order is completed and stays taken; an unpaid one keeps only what was started', async () => {
      const paid = await shop.sell('2 dosa');
      await shop.pay(paid.id, 24_000);
      const half = await shop.sell('dosa: one', '3 dosa: two');
      await shop.taps({ type: 'start', lineIds: [(await shop.lines(half.id))[0].id] });
      expect(await shop.left(paneer)).toBe(2_700);
      pass(6 * 60 + 1);
      await sweepOrders();
      expect([(await shop.order(paid.id)).state, (await shop.order(half.id)).state]).toEqual(['completed', 'closed']);
      expect(await shop.left(paneer)).toBe(2_700);
      expect(await shown()).toBe(2_700);
    });

    it('a dish with no recipe takes nothing, and one with two sizes takes what its own size does (check 16)', async () => {
      await shop.teach(paneer, { 'thali Half': '50 g', 'thali Full': '80 g' });
      pass(1);
      await shop.pay((await shop.sell('biryani', '2 chai')).id, 31_000);
      expect(await shop.left(paneer)).toBe(3_000);
      await shop.pay((await shop.sell('3 thali Half', '2 thali Full')).id, 57_000);
      // 3 × 50 + 2 × 80 = 310.
      expect(await shop.left(paneer)).toBe(2_690);
    });

    it('a changed recipe gives back what the dish took, and the next takes the new amount (check 7)', async () => {
      const lineIds = (await shop.lines((await shop.sell('dosa')).id)).map(({ id }) => id);
      await shop.taps({ type: 'start', lineIds });
      expect(await shop.left(paneer)).toBe(2_900);
      pass(1);
      await shop.teach(paneer, { dosa: '150 g' });
      expect(await shop.left(paneer)).toBe(2_900);
      await shop.taps({ type: 'undo', lineIds });
      expect(await shop.left(paneer)).toBe(3_000);
      pass(1);
      await shop.pay((await shop.sell('2 dosa')).id, 24_000);
      expect(await shop.left(paneer)).toBe(2_700);
    });

    it('below zero is kept, and the dish still sells (check 11)', async () => {
      await works(shop.record('counted', paneer, '100 g', { seenCountAt: (await open()).ingredients[0].lastCount?.at }));
      pass(1);
      for (const left of [0, -100, -200]) {
        await shop.pay((await shop.sell('dosa')).id, 12_000);
        expect(await shop.left(paneer)).toBe(left);
      }
    });
  });

  describe('a count settles what was made before it (check 19)', () => {
    const count = async (amount: string) => works(shop.record('counted', paneer, amount, { seenCountAt: (await open()).ingredients[0].lastCount?.at }));

    it('a roll sold in a cut at 1:00 and sent at 2:00 leaves the 3 kg counted at 1:30; the next takes 100 g', async () => {
      const cut = offline(new Date().toISOString());
      pass(30);
      await count('3 kg');
      pass(30);
      expect([await send(cut.order), await send(cut.payment)]).toEqual([200, 200]);
      expect(await shop.left(paneer)).toBe(3_000);
      await shop.pay((await shop.sell('dosa')).id, 12_000);
      expect(await shop.left(paneer)).toBe(2_900);
    });

    it('a dish started before it and undone after it changes nothing', async () => {
      const lineIds = (await shop.lines((await shop.sell('5 dosa')).id)).map(({ id }) => id);
      await shop.taps({ type: 'start', lineIds });
      expect(await shop.left(paneer)).toBe(2_500);
      pass(5);
      await count('2 kg');
      pass(5);
      await shop.taps({ type: 'undo', lineIds });
      expect(await shop.left(paneer)).toBe(2_000);
      await shop.taps({ type: 'start', lineIds });
      expect(await shop.left(paneer)).toBe(1_500);
      await shop.taps({ type: 'undo', lineIds });
      expect(await shop.left(paneer)).toBe(2_000);
    });
  });

  describe('two at once', () => {
    it('the same taps and payment from two devices, with Stock opened and the clean-up running over them, take it once', async () => {
      const sold = await shop.sell('2 dosa', 'dosa: crisp');
      const lineIds = (await shop.lines(sold.id)).map(({ id }) => id);
      const request = { key: generateToken(), orderIds: [sold.id], leftOutIds: [], seenTotalPaise: 36_000, discount: null, payments: [{ method: 'cash' as const, paise: 36_000 }] };
      await Promise.all([shop.taps({ type: 'start', lineIds }), shop.taps({ type: 'start', lineIds }), orders.takePaymentAction(request), orders.takePaymentAction(request), open(), sweepOrders(), shop.settle()]);
      await Promise.all([shop.settle(), open(), open(), sweepOrders()]);
      expect(await shop.left(paneer)).toBe(2_700);
      expect([...(await portionsHeld(shop.cafe.id)).values()].sort()).toEqual([1, 2]);
    });

    it('the same sale from a cut sent by two pages at once takes it once', async () => {
      const cut = offline(new Date().toISOString());
      await Promise.all([send(cut.order), send(cut.order)]);
      await Promise.all([send(cut.payment), send(cut.payment), shop.settle(), open()]);
      expect(await shop.left(paneer)).toBe(2_900);
    });

    it('purchases and wastage saved together all count', async () => {
      await Promise.all([...Array.from({ length: 6 }, () => works(shop.record('bought', paneer, '500 g'))), ...Array.from({ length: 4 }, () => works(shop.record('wasted', paneer, '200 g')))]);
      // 3,000 + 6 × 500 − 4 × 200.
      expect(await shop.left(paneer)).toBe(5_200);
    });
  });

  /** The PRD's table, for one line: whether its portions are taken. */
  const isTaken = (order: Order, line: OrderLine): boolean => {
    if (line.state === 'unavailable') return false;
    const started = line.startedAt !== null;
    return order.state === 'cancelled' ? started : started || order.paidAt !== null || order.state === 'completed';
  };

  // Each story is 90 taps on a night's orders, in an order nobody chose. The level is worked out here from the table alone, after every tap.
  it.each([1, 2, 3, 4, 5, 6].map((seed) => [seed, seed % 2 === 0] as const))('any order of taps keeps the level right: story %i, with half of the updates lost: %s', { timeout: 60_000 }, async (seed, lossy) => {
    let state = seed * 7_919;
    const random = (below: number): number => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((state / 2_147_483_648) * below);
    };
    let level = 3_000;
    let gram = 100;
    let countedAt = 0;
    let counts = 0;
    let takings = 0;
    const taken = new Map<string, { readonly amount: number; readonly at: number }>();
    const ids: string[] = [];
    for (let i = 0; i < 4; i += 1) ids.push((await shop.sell('dosa: a', '2 dosa: b', 'chai')).id);
    for (let step = 0; step < 90; step += 1) {
      pass(1);
      const orderId = ids[random(ids.length)];
      const order = await shop.order(orderId);
      const line = order.lines[random(order.lines.length)];
      const move = random(12);
      if (move <= 2) await shop.taps({ type: 'start', lineIds: [line.id] });
      else if (move === 3) await shop.taps({ type: 'done', lineIds: [line.id] });
      else if (move <= 5) await shop.taps({ type: 'undo', lineIds: [line.id] });
      else if (move === 6 && random(3) === 0) await shop.taps({ type: 'cancel', orderId, reason: 'They left' });
      else if (move === 7) await tap(shop.cafe.kitchen, { type: 'paid', orderId, amountPaise: order.lines.reduce((sum, { state: made, paise, quantity }) => sum + (made === 'unavailable' ? 0 : paise * quantity), 0) });
      else if (move === 8) await shop.taps({ type: 'complete', orderId });
      else if (move === 9) await shop.taps({ type: 'reopen', orderId });
      else if (move === 10 && random(3) === 0) {
        await shop.taps({ type: 'unavailable', lineId: line.id });
        // It sells out everywhere; the next batch is made.
        await works(stock.undoSellOutAction(['dosa', 'chai']));
      }
      else if (move === 11) {
        await works(shop.record('bought', paneer, '250 g'));
        level += 250;
      }
      const now = Date.now();
      for (const id of ids) {
        const current = await shop.order(id);
        for (const part of current.lines.filter(({ itemId }) => itemId === 'dosa')) {
          const key = `${id}/${part.id}`;
          const held = taken.get(key);
          if (isTaken(current, part) && !held) {
            takings += 1;
            taken.set(key, { amount: gram * part.quantity, at: now });
            level -= gram * part.quantity;
          } else if (!isTaken(current, part) && held) {
            taken.delete(key);
            if (held.at > countedAt) level += held.amount;
          }
        }
      }
      await shop.settle(lossy && random(2) === 0);
      if (!lossy) expect(await shop.left(paneer), `step ${step}, move ${move}`).toBe(level);
      if (!lossy && step % 20 === 19) {
        // Someone counts what they find, which is never what we think.
        pass(1);
        counts += 1;
        level = 2_000 + counts;
        await works(shop.record('counted', paneer, `${level} g`, { seenCountAt: (await open()).ingredients[0].lastCount?.at }));
        countedAt = Date.now();
      }
      if (step === 30) {
        pass(1);
        gram = 130;
        await shop.teach(paneer, { dosa: '130 g' });
      }
      if (step % 9 === 8) ids.push((await shop.sell('dosa: a', '3 dosa: b')).id);
    }
    expect(takings).toBeGreaterThan(8);
    if (lossy) expect(await shown()).toBe(level);
    await sweepOrders();
    expect(await shop.left(paneer)).toBe(level);
    expect([...(await portionsHeld(shop.cafe.id)).values()].every((portions) => portions >= 0 && portions <= 3)).toBe(true);
  });
});
