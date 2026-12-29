import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as KITCHEN_EVENTS } from '@/app/api/kitchen/[token]/events/route';
import { GET as ORDER_EVENTS } from '@/app/api/o/[secret]/events/route';
import { GET as TV_BUNDLE } from '@/app/api/s/[token]/bundle/route';
import { getScreensRepository } from '@/features/screens/repository';
import { getOrderingRepository } from './ordering-repository';
import type { KitchenMove } from './schema';
import { loadOrdersToday } from './studio';
import type { OrderRow } from './setup-contract';
import { addDisplay, boardOf, cancelOf, cart, changeOrdering, dishes, get, kioskMenu, linesOf, menuAt, MINUTE, openCafe, orderAt, pass, placed, START, statusOf, tap, ticketOf, withStations, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

/** QA's checks of the kitchen display and the money it moves (MT-107 "How we'll know it works" 3, 4, 5, 7, 8 and 11), through the real routes, on both kinds of storage. */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

const quiet = (): void => {
  for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
};

describe.each(STORES)('the kitchen, on %s', (store) => {
  let cafe: Cafe;
  let table: string;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    quiet();
    cafe = await openCafe();
    table = cafe.tables[0].link;
  });

  afterEach(async () => {
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const board = async (token = cafe.kitchen) => (await boardOf(token)).data;
  const state = async (secret: string) => (await statusOf(secret)).data.state;
  /** One tap a few seconds after the last, as a cook makes them. */
  const press = async (move: KitchenMove, token = cafe.kitchen) => {
    pass(0.1);
    return tap(token, move);
  };
  const row = async (number: number): Promise<OrderRow> => {
    const { open, done } = await loadOrdersToday(cafe.restaurant, new Date());
    const found = [...open, ...done].find((entry) => entry.number === number);
    if (!found) throw new Error(`Order ${number} is not on the Orders page.`);
    return found;
  };

  describe('a new order (3)', () => {
    it('shows with its table or takeaway, its name and every note', async () => {
      await placed(table, cart(dishes('2 dosa: less spicy', 'thali Full: no onion', 'chai')));
      await placed(cafe.reception, cart(dishes('idli'), { service: 'takeaway', pickupName: 'Asha' }));
      const { tickets } = await board();
      expect(tickets[0]).toMatchObject({ number: 1, table: 'Table 1', service: 'dine-in', cooking: false });
      expect(tickets[0].lines.map(({ name, size, quantity, note }) => [name, size, quantity, note])).toEqual([
        ['Masala dosa', '', 2, 'less spicy'],
        ['Thali', 'Full', 1, 'no onion'],
        ['Chai', '', 1, ''],
      ]);
      expect(tickets[1]).toMatchObject({ number: 2, table: null, service: 'takeaway', pickupName: 'Asha' });
    });

    it('is totalled by dish and size, and those lines start together in one tap', async () => {
      const secrets = [];
      for (const wanted of [['3 dosa'], ['2 dosa', 'thali Half'], ['thali Full']]) secrets.push((await placed(table, cart(dishes(...wanted)))).secret);
      const totals = (await board()).totals;
      expect(totals.map(({ name, size, quantity }) => [name, size, quantity])).toEqual(expect.arrayContaining([['Masala dosa', '', 5], ['Thali', 'Half', 1], ['Thali', 'Full', 1]]));
      expect(totals[0].name).toBe('Masala dosa');
      const after = (await press({ type: 'start', lineIds: [...totals[0].waitingLineIds] })).data;
      expect(after.totals[0]).toMatchObject({ quantity: 5, waitingLineIds: [] });
      expect(await Promise.all(secrets.map(state))).toEqual(['preparing', 'preparing', 'placed']);
    });
  });

  describe('Start, Done and Undo (7)', () => {
    it('the order is made from the first Start to the last Done, and the guest’s page follows, there and back', async () => {
      const { secret } = await placed(table, cart(dishes('dosa', 'chai')));
      const [dosa, chai] = linesOf((await board()).tickets[0]);
      expect(await state(secret)).toBe('placed');
      await press({ type: 'start', lineIds: [dosa] });
      expect(await state(secret)).toBe('preparing');
      await press({ type: 'done', lineIds: [dosa] });
      expect(await state(secret)).toBe('preparing');
      const ready = (await press({ type: 'done', lineIds: [chai] })).data;
      expect(await state(secret)).toBe('ready');
      expect(ready.tickets).toEqual([]);
      expect(ready.ready).toMatchObject([{ number: 1, table: 'Table 1' }]);
      const back = (await press({ type: 'undo', lineIds: [chai] })).data;
      expect(back.ready).toEqual([]);
      expect(ticketOf(back, 1).lines.map((line) => line.state)).toEqual(['done', 'cooking']);
      expect((await statusOf(secret)).data).toMatchObject({ state: 'preparing', readyAt: null });
      const readyAt = Date.now() + 0.1 * MINUTE;
      await press({ type: 'done', lineIds: [chai] });
      expect((await statusOf(secret)).data).toMatchObject({ state: 'ready', readyAt: new Date(readyAt).toISOString() });
    });

    it('a Done without a Start counts; a late or repeated tap changes nothing', async () => {
      const { secret } = await placed(table, cart(dishes('dosa', 'chai')));
      const [dosa, chai] = linesOf((await board()).tickets[0]);
      await press({ type: 'start', lineIds: [dosa] });
      const { startedAt } = (await board()).tickets[0].lines[0];
      expect((await press({ type: 'start', lineIds: [dosa] })).status).toBe(409);
      expect((await board()).tickets[0].lines[0].startedAt).toBe(startedAt);
      expect((await press({ type: 'undo', lineIds: [chai] })).status).toBe(409);
      await press({ type: 'done', lineIds: [dosa, chai, dosa] });
      expect(await state(secret)).toBe('ready');
      expect((await press({ type: 'done', lineIds: [dosa, chai] })).status).toBe(409);
      expect((await press({ type: 'start', lineIds: [dosa, chai] })).status).toBe(409);
      expect(await state(secret)).toBe('ready');
    });

    it('undo never lets the guest cancel an order the kitchen had started, however often it is tapped', async () => {
      const cooked = await placed(table, cart(dishes('dosa')));
      const begun = await placed(table, cart(dishes('dosa', 'chai')));
      const [one, two] = (await board()).tickets.map(linesOf);
      await press({ type: 'done', lineIds: one });
      await press({ type: 'start', lineIds: [two[0]] });
      expect((await statusOf(cooked.secret)).data.canCancel).toBe(false);
      for (const lineIds of [one, one, [two[0]]]) await press({ type: 'undo', lineIds });
      for (const { secret } of [cooked, begun]) {
        expect((await statusOf(secret)).data.canCancel).toBe(false);
        expect((await cancelOf(secret)).status).toBe(409);
        expect(await state(secret)).not.toBe('cancelled');
      }
      expect((await board()).tickets.map((ticket) => ticket.number)).toEqual([1, 2]);
    });

    it('collected comes only after Ready, once; and nothing moves a finished order', async () => {
      const { secret } = await placed(table, cart(dishes('dosa')));
      const { orderId, lines } = (await board()).tickets[0];
      const lineIds = lines.map((line) => line.id);
      expect((await press({ type: 'complete', orderId })).status).toBe(409);
      await press({ type: 'done', lineIds });
      expect((await Promise.all([tap(cafe.kitchen, { type: 'complete', orderId }), tap(cafe.kitchen, { type: 'complete', orderId })])).map((reply) => reply.status).sort()).toEqual([200, 409]);
      for (const move of [{ type: 'undo', lineIds }, { type: 'start', lineIds }, { type: 'unavailable', lineId: lineIds[0] }, { type: 'cancel', orderId, reason: 'Mistake' }] as const) expect((await press({ ...move } as KitchenMove)).status).toBe(409);
      expect(await state(secret)).toBe('completed');
    });

    it('one tap over several orders moves the ones it can, even when one was cancelled a moment before', async () => {
      const [first, second] = [await placed(table, cart(dishes('dosa'))), await placed(table, cart(dishes('dosa')))];
      const lineIds = [...(await board()).totals[0].waitingLineIds];
      await cancelOf(first.secret);
      expect((await press({ type: 'start', lineIds })).status).toBe(200);
      expect([await state(first.secret), await state(second.secret)]).toEqual(['cancelled', 'preparing']);
    });

    it('a cancel says its reason to the guest, as typed', async () => {
      const { secret } = await placed(table, cart(dishes('dosa')));
      const { orderId } = (await board()).tickets[0];
      expect((await press({ type: 'cancel', orderId, reason: 'x'.repeat(81) })).status).toBe(422);
      expect((await press({ type: 'cancel', orderId, reason: '  ' })).status).toBe(422);
      await press({ type: 'cancel', orderId, reason: '<b>Guest left</b>' });
      expect((await statusOf(secret)).data).toMatchObject({ state: 'cancelled', reason: '<b>Guest left</b>', refundDue: false });
    });
  });

  describe('two stations (4, 5)', () => {
    let grill: string;
    let drinks: string;

    beforeEach(async () => {
      await changeOrdering(cafe, withStations);
      [grill, drinks] = [await addDisplay(cafe.id, ['Grill']), await addDisplay(cafe.id, ['Drinks'])];
      await Promise.all([boardOf(grill), boardOf(drinks)]);
    });
    const shown = async (token: string) => (await board(token)).tickets.map((ticket) => [ticket.number, ticket.station, ticket.covering, ticket.lines.map((line) => line.itemId).join('+')]);

    it('each display shows only its dishes, and says who else is still cooking', async () => {
      await placed(table, cart(dishes('naan', 'chai', 'kebab')));
      await placed(table, cart(dishes('lassi')));
      expect(await shown(grill)).toEqual([[1, 'Grill', false, 'naan+kebab']]);
      expect(await shown(drinks)).toEqual(expect.arrayContaining([[1, 'Drinks', false, 'chai'], [2, 'Drinks', false, 'lassi']]));
      expect((await board(grill)).totals.map((total) => total.name).sort()).toEqual(['Kebab', 'Naan']);
      expect(ticketOf(await board(grill), 1).waitingOn).toEqual(['Drinks']);
    });

    it.each([
      ['Grill last', ['Drinks', 'Grill']],
      ['Drinks last', ['Grill', 'Drinks']],
    ])('it is Ready only when both are done, with %s', async (_name, order) => {
      const { secret } = await placed(table, cart(dishes('naan', 'chai')));
      const token: Record<string, string> = { Grill: grill, Drinks: drinks };
      const finish = async (station: string) => press({ type: 'done', lineIds: linesOf(ticketOf(await board(token[station]), 1)) }, token[station]);
      const half = (await finish(order[0])).data;
      expect(half.tickets).toEqual([]);
      expect(half.ready).toEqual([]);
      expect(await state(secret)).toBe('preparing');
      await finish(order[1]);
      expect(await state(secret)).toBe('ready');
      expect((await board(grill)).ready.map((entry) => entry.number)).toEqual([1]);
      expect((await board(drinks)).ready.map((entry) => entry.number)).toEqual([1]);
    });

    it('both finishing at the same moment loses neither tap', async () => {
      const orders = [];
      for (let index = 0; index < 8; index += 1) orders.push(await placed(cafe.tables[index].link, cart(dishes('naan', 'chai'))));
      const [atGrill, atDrinks] = [await board(grill), await board(drinks)];
      const replies = await Promise.all(orders.flatMap(({ number }) => [tap(grill, { type: 'done', lineIds: linesOf(ticketOf(atGrill, number)) }), tap(drinks, { type: 'done', lineIds: linesOf(ticketOf(atDrinks, number)) })]));
      expect(replies.map((reply) => reply.status)).toEqual(Array.from({ length: 16 }, () => 200));
      for (const { secret } of orders) expect(await state(secret)).toBe('ready');
    });

    it('one station’s undo from Ready brings back only its own dish', async () => {
      const { secret } = await placed(table, cart(dishes('naan', 'chai')));
      await press({ type: 'done', lineIds: linesOf(ticketOf(await board(grill), 1)) }, grill);
      await press({ type: 'done', lineIds: linesOf(ticketOf(await board(drinks), 1)) }, drinks);
      await press({ type: 'undo', lineIds: [...(await board(drinks)).ready[0].lineIds] }, drinks);
      expect(await shown(drinks)).toEqual([[1, 'Drinks', false, 'chai']]);
      expect(await shown(grill)).toEqual([]);
      expect(await state(secret)).toBe('preparing');
    });

    it('2 minutes after the Drinks display goes off, its dishes are on the Grill display under its name, and back when it returns', async () => {
      const allDay = cafe.kitchen;
      await placed(table, cart(dishes('naan', 'chai')));
      await getOrderingRepository().update(cafe.id, (ordering) => ({ ...ordering, devices: ordering.devices.filter((device) => device.name !== 'Pass') }));
      expect((await boardOf(allDay)).status).toBe(404);
      pass(1.9);
      expect(await shown(grill)).toEqual([[1, 'Grill', false, 'naan']]);
      pass(0.2);
      expect((await shown(grill)).sort()).toEqual([[1, 'Drinks', true, 'chai'], [1, 'Grill', false, 'naan']]);
      const { secret, number } = await placed(cafe.tables[1].link, cart(dishes('lassi')));
      const covered = ticketOf(await board(grill), number, 'Drinks');
      expect((await press({ type: 'done', lineIds: linesOf(covered) }, grill)).status).toBe(200);
      expect(await state(secret)).toBe('ready');
      expect(await shown(drinks)).toEqual([[1, 'Drinks', false, 'chai']]);
      expect(await shown(grill)).toEqual([[1, 'Grill', false, 'naan']]);
      pass(2.1);
      expect((await menuAt(table)).data.ordering.open).toBe(false);
      expect((await orderAt(table, cart(dishes('chai')))).refusal.kind).toBe('closed');
    });

    it('a station no display was ever set to show is on every display that is on', async () => {
      pass(3); // the display for everything is off now
      await Promise.all([boardOf(grill), boardOf(drinks)]);
      await placed(table, cart(dishes('dosa', 'chai')));
      expect(await shown(grill)).toEqual([[1, 'Kitchen', true, 'dosa']]);
      expect((await shown(drinks)).sort()).toEqual([[1, 'Drinks', false, 'chai'], [1, 'Kitchen', true, 'dosa']]);
    });

    it('a display can show several stations, and a new category cooks at the first station', async () => {
      const both = await addDisplay(cafe.id, ['Grill', 'Drinks']);
      await placed(table, cart(dishes('naan', 'chai', 'biryani')));
      expect((await shown(both)).map(([, station]) => station).sort()).toEqual(['Drinks', 'Grill']);
      expect((await shown(cafe.kitchen)).find(([, station]) => station === 'Kitchen')).toEqual([1, 'Kitchen', false, 'biryani']);
    });
  });

  describe('“We’re out of this” (8)', () => {
    it('lowers the total, tells the guest, and marks the dish sold out on the table’s, the reception’s, the kiosk’s and the TV’s menu', async () => {
      const { token } = await getScreensRepository().createScreen(cafe.id, { name: 'Counter TV', layout: 'split', theme: 'paper', language: 'en' } as never, new Date());
      const { secret } = await placed(table, cart(dishes('2 dosa', 'chai')));
      const [dosa] = linesOf((await board()).tickets[0]);
      const after = (await press({ type: 'unavailable', lineId: dosa })).data;
      expect(after.tickets[0].lines.map((line) => line.itemId)).toEqual(['chai']);
      expect(after.totals.map((total) => total.name)).toEqual(['Chai']);
      expect((await statusOf(secret)).data).toMatchObject({ state: 'placed', totalPaise: 3_000, lines: [{ name: 'Masala dosa', state: 'unavailable' }, { state: 'waiting' }] });
      for (const { data } of [await menuAt(table), await menuAt(cafe.reception), await kioskMenu(cafe.kiosk)]) {
        expect(data.categories.flatMap((entry) => entry.dishes).filter((dish) => dish.soldOut).map((dish) => dish.id)).toEqual(['dosa']);
      }
      const tv = JSON.stringify(((await (await TV_BUNDLE(get(), { params: Promise.resolve({ token }) })).json()) as { data: unknown }).data);
      expect(tv).toMatch(/"name":"Masala dosa"[^{}]*(\{[^{}]*\}[^{}]*)*"soldOut":true/);
      expect((await orderAt(table, cart(dishes('dosa')))).refusal).toMatchObject({ kind: 'dish', itemId: 'dosa' });
      expect((await orderAt(table, cart(dishes('idli')))).status).toBe(201);
    });

    it('drops the dish from the whole order, also when the guest asked for it twice with different notes', async () => {
      const { secret } = await placed(table, cart(dishes('dosa: less spicy', 'dosa: extra crisp', 'chai')));
      const [first] = linesOf((await board()).tickets[0]);
      await press({ type: 'unavailable', lineId: first });
      expect((await statusOf(secret)).data).toMatchObject({ totalPaise: 3_000, lines: [{ state: 'unavailable' }, { state: 'unavailable' }, { state: 'waiting' }] });
    });

    it('the last dish left cancels the order and says why', async () => {
      const { secret } = await placed(table, cart(dishes('dosa')));
      const after = (await press({ type: 'unavailable', lineId: linesOf((await board()).tickets[0])[0] })).data;
      expect(after.tickets).toEqual([]);
      const { data } = await statusOf(secret);
      expect(data).toMatchObject({ state: 'cancelled', totalPaise: 0 });
      expect(data.reason).toBeTruthy();
    });

    it('makes the order Ready when everything else is already done', async () => {
      const { secret } = await placed(table, cart(dishes('dosa', 'chai')));
      const [dosa, chai] = linesOf((await board()).tickets[0]);
      await press({ type: 'done', lineIds: [chai] });
      await press({ type: 'unavailable', lineId: dosa });
      expect((await statusOf(secret)).data).toMatchObject({ state: 'ready', totalPaise: 3_000 });
    });

    it('works on a dish already cooking, not on one already done, and a repeated tap takes nothing more off', async () => {
      const { secret } = await placed(table, cart(dishes('dosa', 'chai', 'idli')));
      const [dosa, chai] = linesOf((await board()).tickets[0]);
      await press({ type: 'start', lineIds: [dosa] });
      await press({ type: 'unavailable', lineId: dosa });
      await press({ type: 'unavailable', lineId: dosa });
      expect((await statusOf(secret)).data.totalPaise).toBe(9_000);
      await press({ type: 'done', lineIds: [chai] });
      expect((await press({ type: 'unavailable', lineId: chai })).status).toBe(409);
      expect((await statusOf(secret)).data.totalPaise).toBe(9_000);
      await press({ type: 'undo', lineIds: [dosa] });
      await press({ type: 'start', lineIds: [dosa] });
      expect((await statusOf(secret)).data).toMatchObject({ totalPaise: 9_000, lines: [{ state: 'unavailable' }, {}, {}] });
    });
  });

  describe('Pay first and refunds', () => {
    beforeEach(() => changeOrdering(cafe, { payFirst: true }));
    const due = async (number: number) => {
      const { refundDue, refundPaise } = await row(number);
      return [refundDue, refundPaise ?? 0];
    };
    async function unpaid(...wanted: string[]) {
      const order = await placed(table, cart(dishes(...wanted)));
      const waiting = (await board()).awaitingPayment.find((entry) => entry.number === order.number);
      if (!waiting) throw new Error('expected it to wait for payment');
      return { ...order, orderId: waiting.orderId, lineIds: [...waiting.lineIds] };
    }

    it('is off until an owner turns it on', async () => {
      const other = await openCafe();
      expect((await menuAt(other.tables[0].link)).data.payFirst).toBe(false);
      const { secret } = await placed(other.tables[0].link, cart(dishes('dosa')));
      expect((await statusOf(secret)).data.awaitingPayment).toBe(false);
    });

    it('keeps an unpaid order out of the queue, whatever is tapped, until it is marked paid', async () => {
      const order = await unpaid('dosa');
      expect((await statusOf(order.secret)).data).toMatchObject({ state: 'placed', awaitingPayment: true, paid: false, ahead: null });
      expect((await board()).tickets).toEqual([]);
      for (const type of ['start', 'done', 'undo'] as const) await press({ type, lineIds: order.lineIds });
      expect((await press({ type: 'complete', orderId: order.orderId })).status).toBe(409);
      expect(await state(order.secret)).toBe('placed');
      const paid = (await press({ type: 'paid', orderId: order.orderId, amountPaise: 12_000 })).data;
      expect(paid.tickets.map((ticket) => ticket.number)).toEqual([order.number]);
      expect(paid.awaitingPayment).toEqual([]);
      expect((await statusOf(order.secret)).data).toMatchObject({ awaitingPayment: false, paid: true });
      expect((await press({ type: 'paid', orderId: order.orderId, amountPaise: 12_000 })).status).toBe(409);
    });

    it('owes the whole total when a paid order is cancelled by staff or by the guest, until it is marked refunded, once', async () => {
      const [byStaff, byGuest] = [await unpaid('2 dosa'), await unpaid('chai')];
      await press({ type: 'paid', orderId: byStaff.orderId, amountPaise: 24_000 });
      await press({ type: 'paid', orderId: byGuest.orderId, amountPaise: 3_000 });
      expect(await due(byStaff.number)).toEqual([false, 0]);
      expect((await press({ type: 'refunded', orderId: byStaff.orderId, amountPaise: 24_000 })).status).toBe(409);
      await press({ type: 'cancel', orderId: byStaff.orderId, reason: 'Too busy' });
      pass(0.1);
      await cancelOf(byGuest.secret);
      expect(await due(byStaff.number)).toEqual([true, 24_000]);
      expect(await due(byGuest.number)).toEqual([true, 3_000]);
      expect((await statusOf(byGuest.secret)).data).toMatchObject({ paid: true, refundDue: true });
      expect((await press({ type: 'refunded', orderId: byStaff.orderId, amountPaise: 24_000 })).status).toBe(200);
      expect(await due(byStaff.number)).toEqual([false, 0]);
      expect((await statusOf(byStaff.secret)).data.refundDue).toBe(false);
      expect((await press({ type: 'refunded', orderId: byStaff.orderId, amountPaise: 24_000 })).status).toBe(409);
    });

    it('owes nothing for an order cancelled before it was paid, and can’t take money for it after', async () => {
      const order = await unpaid('dosa');
      await press({ type: 'cancel', orderId: order.orderId, reason: 'Guest left' });
      expect(await due(order.number)).toEqual([false, 0]);
      expect((await press({ type: 'paid', orderId: order.orderId, amountPaise: 12_000 })).status).toBe(409);
    });

    it('owes only the dish that ran out after paying, and never one dropped before', async () => {
      const order = await unpaid('dosa', '2 idli', 'chai');
      await press({ type: 'unavailable', lineId: order.lineIds[2] });
      await press({ type: 'paid', orderId: order.orderId, amountPaise: 24_000 });
      expect(await due(order.number)).toEqual([false, 0]);
      await press({ type: 'unavailable', lineId: order.lineIds[1] });
      expect(await due(order.number)).toEqual([true, 12_000]);
      expect((await statusOf(order.secret)).data).toMatchObject({ refundDue: true, totalPaise: 12_000 });
    });

    it('a part refund, then a cancel, give back exactly what was paid', async () => {
      const order = await unpaid('dosa', 'idli', 'chai');
      await press({ type: 'paid', orderId: order.orderId, amountPaise: 21_000 });
      await press({ type: 'unavailable', lineId: order.lineIds[1] });
      const first = (await due(order.number))[1] as number;
      await press({ type: 'refunded', orderId: order.orderId, amountPaise: 6_000 });
      expect(await due(order.number)).toEqual([false, 0]);
      await press({ type: 'unavailable', lineId: order.lineIds[2] });
      await press({ type: 'cancel', orderId: order.orderId, reason: 'Guest left' });
      const second = (await due(order.number))[1] as number;
      expect(first).toBe(6_000);
      expect(first + second).toBe(21_000);
      await press({ type: 'refunded', orderId: order.orderId, amountPaise: 15_000 });
      expect(await due(order.number)).toEqual([false, 0]);
    });

    it('every dish running out after paying owes everything', async () => {
      const order = await unpaid('dosa', 'chai');
      await press({ type: 'paid', orderId: order.orderId, amountPaise: 15_000 });
      for (const lineId of order.lineIds) await press({ type: 'unavailable', lineId });
      expect(await state(order.secret)).toBe('cancelled');
      expect(await due(order.number)).toEqual([true, 15_000]);
    });

    it('today’s takings are completed orders at what was left of them, without cancelled ones', async () => {
      const [kept, dropped] = [await unpaid('dosa', 'chai'), await unpaid('kebab')];
      await press({ type: 'paid', orderId: kept.orderId, amountPaise: 15_000 });
      await press({ type: 'paid', orderId: dropped.orderId, amountPaise: 22_000 });
      await press({ type: 'cancel', orderId: dropped.orderId, reason: 'Mistake' });
      await press({ type: 'unavailable', lineId: kept.lineIds[1] });
      await press({ type: 'done', lineIds: [kept.lineIds[0]] });
      expect(await loadOrdersToday(cafe.restaurant, new Date())).toMatchObject({ completedCount: 0, completedPaise: 0 });
      await press({ type: 'complete', orderId: kept.orderId });
      expect(await loadOrdersToday(cafe.restaurant, new Date())).toMatchObject({ completedCount: 1, completedPaise: 12_000 });
    });
  });

  describe('another restaurant’s kitchen (11)', () => {
    it('sees and moves nothing here, even with this restaurant’s ids mixed into its own tap', async () => {
      const other = await openCafe();
      const mine = await placed(table, cart(dishes('dosa', 'chai')));
      const theirs = await placed(other.tables[0].link, cart(dishes('dosa')));
      const { orderId, lines } = (await board()).tickets[0];
      const lineIds = lines.map((line) => line.id);
      expect((await board(other.kitchen)).tickets).toHaveLength(1);
      for (const move of [{ type: 'start', lineIds }, { type: 'done', lineIds }, { type: 'unavailable', lineId: lineIds[0] }, { type: 'paid', orderId, amountPaise: 15_000 }, { type: 'cancel', orderId, reason: 'x' }] as KitchenMove[]) {
        const reply = await press(move, other.kitchen);
        expect(reply.status).toBe(409);
        expect(reply.text).not.toContain('Table 1');
      }
      expect((await press({ type: 'done', lineIds: [...lineIds, ...linesOf((await board(other.kitchen)).tickets[0])] }, other.kitchen)).status).toBe(200);
      expect([await state(mine.secret), await state(theirs.secret)]).toEqual(['placed', 'ready']);
      for (const link of [table, other.tables[0].link]) expect((await menuAt(link)).text).not.toContain('"soldOut":true');
    });

    it('a kiosk’s link is no kitchen display, a display’s is no kiosk, and a removed display does nothing at once', async () => {
      const { secret } = await placed(table, cart(dishes('dosa')));
      const { orderId } = (await board()).tickets[0];
      const move: KitchenMove = { type: 'cancel', orderId, reason: 'x' };
      expect((await tap(cafe.kiosk, move)).status).toBe(404);
      expect((await kioskMenu(cafe.kitchen)).status).toBe(404);
      expect((await menuAt(cafe.kitchen)).status).toBe(404);
      await changeOrdering(cafe, { devices: [] });
      expect((await boardOf(cafe.kitchen)).status).toBe(404);
      expect((await tap(cafe.kitchen, move)).status).toBe(404);
      expect((await kioskMenu(cafe.kiosk)).status).toBe(404);
      expect(await state(secret)).toBe('placed');
      expect((await menuAt(table)).data.ordering.open).toBe(false);
    });
  });
});

describe('within 5 seconds, on the real clock (3, 7, 11)', () => {
  const LIMIT_MS = 5_000;
  let stop: AbortController;

  beforeEach(async () => {
    await openStorage('the JSON file');
    quiet();
    stop = new AbortController();
  });
  afterEach(async () => {
    stop.abort();
    await closeStorage();
    vi.restoreAllMocks();
  });

  /** Follows a stream as a page does. `after` runs a change and says how long the stream took to tell. */
  function follow(response: Response) {
    const reader = response.body!.getReader();
    const next = async (event: string): Promise<void> => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) throw new Error(`The stream ended before "${event}".`);
        if (new TextDecoder().decode(value).includes(`event: ${event}`)) return;
      }
    };
    return {
      next,
      after: async (change: () => Promise<unknown>, event = 'version'): Promise<number> => {
        const told = next(event);
        await change();
        const from = Date.now();
        await told;
        return Date.now() - from;
      },
    };
  }

  it('a new order reaches the display; Start, Ready and Undo reach the guest; a removed display is told', async () => {
    const cafe = await openCafe();
    const kitchen = follow(await KITCHEN_EVENTS(get(undefined, stop.signal), { params: Promise.resolve({ token: cafe.kitchen }) }));
    await kitchen.next('version');
    const input = cart(dishes('dosa'));
    expect(await kitchen.after(() => placed(cafe.tables[0].link, input))).toBeLessThan(LIMIT_MS);
    const guest = follow(await ORDER_EVENTS(get(undefined, stop.signal), { params: Promise.resolve({ secret: input.secret }) }));
    await guest.next('version');
    const lineIds = linesOf((await boardOf(cafe.kitchen)).data.tickets[0]);
    for (const type of ['start', 'done', 'undo'] as const) expect(await guest.after(() => tap(cafe.kitchen, { type, lineIds }))).toBeLessThan(LIMIT_MS);
    expect(await kitchen.after(() => changeOrdering(cafe, { devices: [] }), 'revoked')).toBeLessThan(LIMIT_MS);
  }, 40_000);

  it('a made-up link has no stream', async () => {
    expect((await KITCHEN_EVENTS(get(), { params: Promise.resolve({ token: 'x'.repeat(43) }) })).status).toBe(404);
    expect((await ORDER_EVENTS(get(), { params: Promise.resolve({ secret: 'x'.repeat(43) }) })).status).toBe(404);
  });
});
