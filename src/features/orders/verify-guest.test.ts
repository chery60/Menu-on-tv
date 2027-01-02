import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as ORDER_EVENTS } from '@/app/api/o/[secret]/events/route';
import { GET as MENU } from '@/app/api/t/[link]/menu/route';
import { generateToken } from '@/features/screens/tokens';
import { boardOf, cancelOf, cart, changeOrdering, dishes, editMenu, kioskMenu, kioskOrder, linesOf, menuAt, openCafe, orderAt, pass, placed, sellOut, setClock, setPrice, START, statusOf, tap, ticketOf, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, storedOrders, STORES } from './verify-storage';

/**
 * QA's checks of what a guest's phone and a kiosk can do (MT-107 "How we'll know it works" 2, 5, 9 and 10, and the
 * limits and money rules of MT-90 it keeps), through the real routes, on both kinds of storage.
 */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

const PAUSED = 'Ordering is paused. Please order at the counter.';
const count = async (): Promise<number> => (await storedOrders()).length;

describe.each(STORES)('a guest ordering, on %s', (store) => {
  let cafe: Cafe;
  let table: string;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    cafe = await openCafe();
    table = cafe.tables[0].link;
  });

  afterEach(async () => {
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('where from, how served and which table (2)', () => {
    it('a table’s QR opens the menu with the table’s name and nothing to choose', async () => {
      const { data } = await menuAt(cafe.tables[3].link);
      expect(data).toMatchObject({ source: 'table', table: { name: 'Table 4' }, tables: [], services: ['dine-in'], ordering: { open: true } });
      const names = data.categories.flatMap((entry) => entry.dishes.map((dish) => dish.name));
      expect(names).toEqual(['Masala dosa', 'Idli', 'Thali', 'Biryani', 'Naan', 'Kebab', 'Chai', 'Lassi']);
    });

    it('the reception’s QR offers takeaway or eat in, then the tables, and never a table’s link', async () => {
      const reply = await menuAt(cafe.reception);
      expect(reply.data).toMatchObject({ source: 'reception', table: null });
      expect([...reply.data.services].sort()).toEqual(['dine-in', 'takeaway']);
      expect(reply.data.tables.map((entry) => entry.name)).toEqual(cafe.tables.map((entry) => entry.name));
      for (const entry of reply.data.tables) expect(Object.keys(entry).sort()).toEqual(['id', 'name']);
      for (const { link } of cafe.tables) expect(reply.text).not.toContain(link);
    });

    it('source, service and table reach the kitchen as three separate facts', async () => {
      await placed(table, cart(dishes('dosa')));
      await placed(cafe.reception, cart(dishes('dosa'), { tableId: cafe.tables[6].id }));
      await placed(cafe.reception, cart(dishes('dosa'), { service: 'takeaway', pickupName: 'Asha' }));
      await kioskOrder(cafe.kiosk, cart(dishes('dosa'), { service: 'takeaway' }));
      const { tickets } = (await boardOf(cafe.kitchen)).data;
      expect(tickets.map(({ source, service, table: at }) => [source, service, at])).toEqual([
        ['table', 'dine-in', 'Table 1'],
        ['reception', 'dine-in', 'Table 7'],
        ['reception', 'takeaway', null],
        ['kiosk', 'takeaway', null],
      ]);
    });

    it('eat in from the reception needs one of this restaurant’s own tables', async () => {
      const other = await openCafe();
      for (const tableId of [null, 'made-up', other.tables[0].id, cafe.tables[0].link]) {
        const reply = await orderAt(cafe.reception, cart(dishes('dosa'), { tableId }));
        expect(reply.status).toBe(409);
        expect(reply.refusal.kind).toBe('table');
      }
      expect(await count()).toBe(0);
    });

    it('a table’s QR orders for its own table, whatever the phone says', async () => {
      const { secret } = await placed(table, cart(dishes('dosa'), { tableId: cafe.tables[8].id }));
      expect((await statusOf(secret)).data).toMatchObject({ table: 'Table 1', service: 'dine-in' });
    });

    it('a kiosk is for takeaway only (10)', async () => {
      expect((await kioskMenu(cafe.kiosk)).data).toMatchObject({ source: 'kiosk', services: ['takeaway'], table: null, tables: [] });
      const input = cart(dishes('dosa'), { service: 'dine-in', tableId: cafe.tables[0].id });
      expect((await kioskOrder(cafe.kiosk, input)).status).toBe(201);
      expect((await statusOf(input.secret)).data).toMatchObject({ service: 'takeaway', table: null });
    });
  });

  describe('money (9, MT-90)', () => {
    it('the total is the menu’s prices, sizes and quantities, on every page that shows it', async () => {
      const { secret, number } = await placed(table, cart(dishes('thali Full', '2 idli: less spicy', '3 chai')));
      const expected = 15_000 + 2 * 6_000 + 3 * 3_000;
      const { data } = await statusOf(secret);
      expect(data.totalPaise).toBe(expected);
      expect(data.lines.map(({ name, size, quantity, paise, note }) => [name, size, quantity, paise, note])).toEqual([
        ['Thali', 'Full', 1, 15_000, ''],
        ['Idli', '', 2, 6_000, 'less spicy'],
        ['Chai', '', 3, 3_000, ''],
      ]);
      await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticketOf((await boardOf(cafe.kitchen)).data, number)) });
      expect((await boardOf(cafe.kitchen)).data.ready[0].totalPaise).toBe(expected);
    });

    it('ignores every price the phone sends', async () => {
      const input = cart(dishes('kebab'));
      const crafted = { ...input, totalPaise: 1, paidAt: new Date().toISOString(), number: 7, state: 'ready', lines: input.lines.map((line) => ({ ...line, paise: 1, price: 1, state: 'done' })) };
      expect((await orderAt(table, crafted)).status).toBe(201);
      expect((await statusOf(input.secret)).data).toMatchObject({ totalPaise: 22_000, lines: [{ paise: 22_000, state: 'waiting' }], paid: false, state: 'placed', number: 1 });
    });

    it('refuses a total the menu no longer agrees with, says the new one, and charges only that', async () => {
      const input = cart(dishes('2 dosa'));
      await setPrice(cafe, 'dosa', 13_500);
      const reply = await orderAt(table, input);
      expect(reply.status).toBe(409);
      expect(reply.refusal).toMatchObject({ kind: 'total', totalPaise: 27_000 });
      expect(await count()).toBe(0);
      await placed(table, { ...input, seenTotalPaise: 27_000 });
      expect((await statusOf(input.secret)).data.totalPaise).toBe(27_000);
    });

    it('a price drop is not charged at the old price either', async () => {
      const input = cart(dishes('dosa'));
      await setPrice(cafe, 'dosa', 9_900);
      expect((await orderAt(table, input)).refusal).toMatchObject({ kind: 'total', totalPaise: 9_900 });
    });

    it('a later price change leaves a placed order alone', async () => {
      const { secret } = await placed(table, cart(dishes('dosa')));
      await setPrice(cafe, 'dosa', 99_900);
      expect((await statusOf(secret)).data.totalPaise).toBe(12_000);
    });
  });

  describe('what can’t be ordered (9)', () => {
    it.each([
      ['a hidden dish', 'chefs-secret', ''],
      ['a breakfast dish at 1 pm', 'poha', ''],
      ['a size the dish doesn’t have', 'thali', 'Mini'],
      ['no size, for a dish sold by size', 'thali', ''],
      ['a dish that was never on the menu', 'made-up', ''],
    ])('%s is refused, naming the line, and nothing is made', async (_what, itemId, size) => {
      const lines = [...dishes('dosa'), { itemId, size, quantity: 1, note: '' }];
      const reply = await orderAt(table, cart(lines));
      expect(reply.status).toBe(409);
      expect(reply.refusal).toMatchObject({ kind: 'dish', itemId });
      expect(reply.refusal.message.length).toBeGreaterThan(20);
      expect(await count()).toBe(0);
    });

    it('a dish that sold out while in the cart is refused by name; the menu marks it and keeps its place', async () => {
      await sellOut(cafe, 'dosa');
      const reply = await orderAt(table, cart(dishes('idli', 'dosa')));
      expect(reply.refusal).toMatchObject({ kind: 'dish', itemId: 'dosa', message: 'Masala dosa just sold out. Remove it to place your order.' });
      expect(await count()).toBe(0);
      expect((await menuAt(table)).data.categories[0].dishes[0]).toMatchObject({ id: 'dosa', soldOut: true });
    });

    it('breakfast is on the menu and orderable in its hours, and gone at 11:00', async () => {
      setClock('2026-12-29T05:29:00.000Z'); // 10:59
      await boardOf(cafe.kitchen);
      expect((await menuAt(table)).data.categories.map((entry) => entry.id)).toContain('breakfast');
      expect((await orderAt(table, cart(dishes('poha')))).status).toBe(201);
      setClock('2026-12-29T05:30:00.000Z');
      expect((await menuAt(table)).data.categories.map((entry) => entry.id)).not.toContain('breakfast');
      expect((await orderAt(table, cart(dishes('poha')))).refusal.kind).toBe('dish');
    });

    it('a dish hidden after the guest loaded the menu is refused', async () => {
      await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((entry) => ({ ...entry, items: entry.items.map((item) => ({ ...item, hidden: item.id === 'chai' || item.hidden })) })) }));
      expect((await orderAt(table, cart(dishes('chai')))).refusal).toMatchObject({ kind: 'dish', itemId: 'chai' });
    });
  });

  describe('limits (MT-90)', () => {
    it('takes exactly 30 lines, 20 of a dish, an 80-character note and a 30-character name', async () => {
      const lines = Array.from({ length: 30 }, (_, index) => dishes(index % 2 ? 'idli' : 'chai')[0]);
      const input = cart([{ ...lines[0], note: 'n'.repeat(80) }, ...lines.slice(1)], { pickupName: 'x'.repeat(30) });
      expect((await orderAt(table, input)).status).toBe(201);
      expect((await orderAt(table, cart(dishes('20 dosa')))).status).toBe(201);
    });

    it.each([
      ['31 lines', () => cart(Array.from({ length: 31 }, (_, index) => dishes(['dosa', 'idli', 'chai'][index % 3])[0])), '30'],
      ['21 of one dish', () => cart(dishes('21 dosa')), '20'],
      ['21 of one dish across two lines', () => cart(dishes('11 dosa', '10 dosa: crisp')), '20'],
      ['21 of one dish across two sizes', () => cart(dishes('11 thali Half', '10 thali Full')), '20'],
      ['a 31-character name', () => cart(dishes('dosa'), { pickupName: 'x'.repeat(31) }), '30'],
      ['an 81-character note', () => cart(dishes(`dosa: ${'n'.repeat(81)}`)), '80'],
    ])('refuses %s and says the limit', async (_what, input, limit) => {
      const reply = await orderAt(table, input());
      expect([409, 422]).toContain(reply.status);
      expect(reply.text).toContain(limit);
      expect(await count()).toBe(0);
    });

    it('refuses quantities and bodies that make no sense', async () => {
      const [line] = dishes('dosa');
      for (const quantity of [0, -1, 1.5, '2', null]) expect((await orderAt(table, { ...cart([line]), lines: [{ ...line, quantity }] })).status).toBe(422);
      for (const body of [null, [], 'x', {}, { ...cart([line]), lines: [] }, { ...cart([line]), secret: 'short' }]) expect((await orderAt(table, body)).status).toBe(422);
      expect(await count()).toBe(0);
    });

    it('keeps a note typed as HTML exactly as typed, trimmed', async () => {
      const { secret } = await placed(table, cart([{ ...dishes('dosa')[0], note: '  <b>hi</b> & "no onion"  ' }]));
      expect((await statusOf(secret)).data.lines[0].note).toBe('<b>hi</b> & "no onion"');
      expect((await boardOf(cafe.kitchen)).data.tickets[0].lines[0].note).toBe('<b>hi</b> & "no onion"');
    });
  });

  describe('caps on orders nobody has started', () => {
    const many = (total: number, send: (index: number) => Promise<{ status: number }>) => Promise.all(Array.from({ length: total }, (_, index) => send(index)));
    const taken = (replies: readonly { status: number }[]): number => replies.filter((reply) => reply.status === 201).length;

    it('15 at once at one table make exactly 10, and the next table still orders', async () => {
      const replies = await many(15, () => orderAt(table, cart(dishes('chai'))));
      expect(taken(replies)).toBe(10);
      expect(await count()).toBe(10);
      const refused = await orderAt(table, cart(dishes('chai')));
      expect(refused.refusal).toEqual({ kind: 'busy', message: 'Lots of orders are waiting right now. You can order here again in a few minutes, or ask at the counter.' });
      expect((await orderAt(cafe.tables[1].link, cart(dishes('chai')))).status).toBe(201);
    });

    it('a started or cancelled order frees its place', async () => {
      const inputs = Array.from({ length: 10 }, () => cart(dishes('chai')));
      for (const input of inputs) await placed(table, input);
      expect((await orderAt(table, cart(dishes('chai')))).status).toBe(409);
      await cancelOf(inputs[0].secret);
      await placed(table, cart(dishes('chai')));
      expect((await orderAt(table, cart(dishes('chai')))).status).toBe(409);
      await tap(cafe.kitchen, { type: 'start', lineIds: linesOf(ticketOf((await boardOf(cafe.kitchen)).data, 2)) });
      expect((await orderAt(table, cart(dishes('chai')))).status).toBe(201);
    });

    it('the reception takes 40 from one café Wi-Fi, not 41; a kiosk has its own 40; the restaurant stops at 60', async () => {
      const takeaway = () => cart(dishes('chai'), { service: 'takeaway' });
      expect(taken(await many(41, () => orderAt(cafe.reception, takeaway(), '203.0.113.5')))).toBe(40);
      expect(taken(await many(25, () => kioskOrder(cafe.kiosk, takeaway())))).toBe(20);
      expect(await count()).toBe(60);
      expect((await orderAt(table, cart(dishes('chai')))).refusal.kind).toBe('busy');
      const other = await openCafe();
      expect((await orderAt(other.tables[0].link, cart(dishes('chai')))).status).toBe(201);
    });

    it('says the kitchen is full before a guest chooses, at the owner’s limit, and opens again by itself (rush hour)', async () => {
      await changeOrdering(cafe, { maxWaiting: 7 });
      const ordering = async () => (await menuAt(cafe.tables[2].link)).data.ordering;
      for (let index = 0; index < 4; index += 1) await placed(table, cart(dishes('chai')));
      expect(await ordering()).toEqual({ open: true });
      for (let index = 0; index < 2; index += 1) await placed(cafe.tables[1].link, cart(dishes('chai')));
      expect(await ordering()).toEqual({ open: true, ahead: 5 });
      await placed(cafe.tables[1].link, cart(dishes('chai')));
      expect(await ordering()).toEqual({ open: false, message: 'Lots of orders are waiting right now. You can order here again in a few minutes, or ask at the counter.' });
      expect((await menuAt(cafe.tables[2].link)).data.categories.length).toBeGreaterThan(0);
      expect((await orderAt(cafe.tables[2].link, cart(dishes('chai')))).refusal.kind).toBe('busy');
      await tap(cafe.kitchen, { type: 'start', lineIds: linesOf(ticketOf((await boardOf(cafe.kitchen)).data, 1)) });
      expect(await ordering()).toEqual({ open: true, ahead: 5 });
      expect((await orderAt(cafe.tables[2].link, cart(dishes('chai')))).status).toBe(201);
    });

    it('the same order sent 10 times at once is one order (rush hour)', async () => {
      const input = cart(dishes('chai'));
      const replies = await many(10, () => orderAt(table, input));
      expect(taken(replies)).toBe(10);
      expect(await count()).toBe(1);
    });

    it('a kiosk stops at 40', async () => {
      expect(taken(await many(45, () => kioskOrder(cafe.kiosk, cart(dishes('chai')))))).toBe(40);
    });

    it.each([
      ['a table', 20, () => [table, orderAt] as const],
      ['the reception', 60, () => [cafe.reception, orderAt] as const],
      ['a kiosk', 60, () => [cafe.kiosk, kioskOrder] as const],
    ])('%s places at most %i orders in 10 minutes, cancelled ones included, and its menu still loads', async (what, limit, door) => {
      const [link, order] = door();
      const place = async (): Promise<number> => {
        const input = cart(dishes('chai'), { service: 'takeaway' });
        const { status } = await order(link, input);
        if (status === 201) await cancelOf(input.secret);
        return status;
      };
      for (let index = 0; index < limit; index += 1) expect(await place(), `order ${index + 1}`).toBe(201);
      const refused = await order(link, cart(dishes('chai'), { service: 'takeaway' }));
      expect([refused.status, refused.refusal.kind]).toEqual([409, 'busy']);
      expect((await (what === 'a kiosk' ? kioskMenu : menuAt)(link)).status).toBe(200);
      expect((await orderAt(cafe.tables[1].link, cart(dishes('chai')))).status).toBe(201);
      pass(10.1);
      await boardOf(cafe.kitchen);
      expect(await place()).toBe(201);
    });

    it('a busy link is told so, never turned away by the minute, and its menu still loads', async () => {
      const replies = [];
      for (let index = 0; index < 150; index += 1) replies.push(await orderAt(table, cart(dishes('chai'))));
      expect(replies.map((reply) => reply.status)).toEqual([...Array<number>(10).fill(201), ...Array<number>(140).fill(409)]);
      expect(replies.at(-1)?.refusal.kind).toBe('busy');
      expect((await menuAt(table)).status).toBe(200);
      expect((await orderAt(cafe.tables[1].link, cart(dishes('chai')))).status).toBe(201);
    });

    it('many streams a second from one address get 429 (MT-92)', async () => {
      const ask = () => ORDER_EVENTS(new Request('http://localhost/', { headers: { 'x-forwarded-for': `203.0.113.7 ${store}` } }), { params: Promise.resolve({ secret: generateToken() }) });
      const statuses = [];
      for (let index = 0; index < 650; index += 1) statuses.push((await ask()).status);
      expect(statuses[0]).toBe(404);
      expect(statuses.at(-1)).toBe(429);
    }, 30_000);

    it('one address reads the menu 3,000 times a minute, unchanged ones included, and no more', async () => {
      const ask = (etag = '') => MENU(new Request('http://localhost/', { headers: { 'x-forwarded-for': `203.0.113.8 ${store}`, 'if-none-match': etag } }), { params: Promise.resolve({ link: table }) });
      const etag = (await ask()).headers.get('etag') ?? '';
      const statuses = [];
      for (let index = 0; index < 2999; index += 1) statuses.push((await ask(etag)).status);
      expect(new Set(statuses)).toEqual(new Set([304]));
      expect([(await ask(etag)).status, (await ask()).status]).toEqual([429, 429]);
      expect((await menuAt(table)).status).toBe(200);
      pass(1.1);
      expect((await ask(etag)).status).toBe(304);
    }, 60_000);

    it('retries and refused orders don’t use up a table’s 20', async () => {
      const input = cart(dishes('chai'));
      for (let index = 0; index < 30; index += 1) {
        expect((await orderAt(table, input)).status).toBe(201);
        expect((await orderAt(table, cart(dishes('chai'), { seenTotalPaise: 1 }))).status).toBe(409);
      }
      expect((await orderAt(table, cart(dishes('chai')))).status).toBe(201);
    });
  });

  describe('numbers and retries (9)', () => {
    it('20 orders at once get 20 numbers, from the owner’s start number', async () => {
      await changeOrdering(cafe, { startNumber: 501 });
      const replies = await Promise.all(Array.from({ length: 20 }, (_, index) => orderAt(cafe.tables[index % 12].link, cart(dishes('chai')))));
      expect(replies.map((reply) => reply.data.number).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, index) => 501 + index));
      expect(await count()).toBe(20);
    });

    it('two restaurants count separately', async () => {
      const other = await openCafe();
      expect((await placed(table, cart(dishes('chai')))).number).toBe(1);
      expect((await placed(other.tables[0].link, cart(dishes('chai')))).number).toBe(1);
    });

    it('a double tap makes one order with one number', async () => {
      const input = cart(dishes('dosa'));
      const replies = await Promise.all(Array.from({ length: 5 }, () => orderAt(table, input)));
      expect(new Set(replies.map((reply) => reply.data.number))).toEqual(new Set([1]));
      expect(await count()).toBe(1);
    });

    it('a retry after a lost reply finds its order, even once the dish sold out, the price changed and the kitchen went off', async () => {
      const input = cart(dishes('dosa'));
      const { number } = await placed(table, input);
      await sellOut(cafe, 'dosa');
      await setPrice(cafe, 'dosa', 50_000);
      await changeOrdering(cafe, { mode: 'paused' });
      pass(5);
      expect((await orderAt(table, input)).data).toEqual({ number });
      expect(await count()).toBe(1);
      expect((await statusOf(input.secret)).data.totalPaise).toBe(12_000);
    });

    it('a retry never adds dishes to the first order', async () => {
      const input = cart(dishes('dosa'));
      await placed(table, input);
      const more = cart(dishes('dosa', 'kebab'), { secret: input.secret });
      expect((await orderAt(table, more)).data.number).toBe(1);
      expect((await statusOf(input.secret)).data).toMatchObject({ totalPaise: 12_000, lines: [{ name: 'Masala dosa' }] });
    });
  });

  describe('when ordering is closed (5)', () => {
    it('the kitchen display is on for exactly 2 minutes after it was last seen, then every door is closed until it is back', async () => {
      pass(2);
      expect((await menuAt(table)).data.ordering).toEqual({ open: true });
      setClock(Date.now() + 1_000);
      for (const menu of [await menuAt(table), await menuAt(cafe.reception), await kioskMenu(cafe.kiosk)]) expect(menu.data.ordering).toEqual({ open: false, message: PAUSED });
      for (const reply of [await orderAt(table, cart(dishes('dosa'))), await orderAt(cafe.reception, cart(dishes('dosa'), { service: 'takeaway' })), await kioskOrder(cafe.kiosk, cart(dishes('dosa')))]) {
        expect(reply.status).toBe(409);
        expect(reply.refusal).toEqual({ kind: 'closed', message: PAUSED });
      }
      await boardOf(cafe.kitchen);
      expect((await orderAt(table, cart(dishes('dosa')))).status).toBe(201);
    });

    it('a kiosk being on doesn’t keep ordering open, and neither does another restaurant’s display', async () => {
      const other = await openCafe();
      pass(3);
      await kioskMenu(cafe.kiosk);
      await boardOf(other.kitchen);
      expect((await menuAt(table)).data.ordering.open).toBe(false);
    });

    it('off and paused refuse every order; the menu still shows', async () => {
      for (const mode of ['off', 'paused'] as const) {
        await changeOrdering(cafe, { mode });
        for (const link of [table, cafe.reception]) {
          const { data } = await menuAt(link);
          expect(data.ordering.open).toBe(false);
          expect(data.categories.length).toBeGreaterThan(0);
          expect((await orderAt(link, cart(dishes('dosa'), { service: 'takeaway' }))).refusal.kind).toBe('closed');
        }
        expect((await kioskOrder(cafe.kiosk, cart(dishes('dosa')))).refusal.kind).toBe('closed');
      }
      expect(await count()).toBe(0);
    });

    it('pausing the reception leaves tables ordering; pausing a table takes it off the reception’s list too', async () => {
      await changeOrdering(cafe, (ordering) => ({ ...ordering, reception: { ...ordering.reception, paused: true } }));
      expect((await orderAt(cafe.reception, cart(dishes('dosa'), { service: 'takeaway' }))).refusal).toEqual({ kind: 'closed', message: PAUSED });
      expect((await orderAt(table, cart(dishes('dosa')))).status).toBe(201);
      await changeOrdering(cafe, (ordering) => ({ ...ordering, reception: { ...ordering.reception, paused: false }, tables: ordering.tables.map((entry, index) => ({ ...entry, paused: index === 0 })) }));
      expect((await orderAt(table, cart(dishes('dosa')))).refusal.kind).toBe('closed');
      expect((await orderAt(cafe.reception, cart(dishes('dosa'), { tableId: cafe.tables[0].id }))).status).toBe(409);
      expect((await orderAt(cafe.reception, cart(dishes('dosa'), { tableId: cafe.tables[1].id }))).status).toBe(201);
    });

    it('with table orders off only takeaway works, and the reverse', async () => {
      await changeOrdering(cafe, { dineIn: false });
      expect((await orderAt(table, cart(dishes('dosa')))).status).toBe(409);
      expect((await orderAt(cafe.reception, cart(dishes('dosa'), { tableId: cafe.tables[0].id }))).status).toBe(409);
      expect((await menuAt(cafe.reception)).data.services).toEqual(['takeaway']);
      expect((await orderAt(cafe.reception, cart(dishes('dosa'), { service: 'takeaway' }))).status).toBe(201);
      await changeOrdering(cafe, { dineIn: true, takeaway: false });
      expect((await orderAt(cafe.reception, cart(dishes('dosa'), { service: 'takeaway' }))).status).toBe(409);
      expect((await kioskOrder(cafe.kiosk, cart(dishes('dosa')))).status).toBe(409);
      expect((await orderAt(table, cart(dishes('dosa')))).status).toBe(201);
    });
  });

  describe('cancelling', () => {
    it('works until the first Start, then says why not, and the kitchen’s board follows', async () => {
      const [first, second] = [cart(dishes('dosa')), cart(dishes('dosa', 'chai'))];
      await placed(table, first);
      await placed(table, second);
      expect((await statusOf(first.secret)).data.canCancel).toBe(true);
      expect((await cancelOf(first.secret)).data).toMatchObject({ state: 'cancelled', canCancel: false });
      const { data } = await boardOf(cafe.kitchen);
      expect(data.tickets.map((ticket) => ticket.number)).toEqual([2]);
      await tap(cafe.kitchen, { type: 'start', lineIds: [data.tickets[0].lines[1].id] });
      const refused = await cancelOf(second.secret);
      expect(refused.status).toBe(409);
      expect(refused.error).toMatch(/started/);
      expect((await statusOf(second.secret)).data).toMatchObject({ state: 'preparing', canCancel: false });
      expect((await cancelOf(first.secret)).status).toBe(409);
    });

    it('at the same moment as Start, exactly one of them wins', async () => {
      for (let round = 0; round < 5; round += 1) {
        const input = cart(dishes('dosa'));
        const { number } = await placed(table, input);
        const lineIds = linesOf(ticketOf((await boardOf(cafe.kitchen)).data, number));
        const [cancel, start] = await Promise.all([cancelOf(input.secret), tap(cafe.kitchen, { type: 'start', lineIds })]);
        expect([cancel.status, start.status].sort()).toEqual([200, 409]);
        expect((await statusOf(input.secret)).data.state).toBe(cancel.status === 200 ? 'cancelled' : 'preparing');
      }
    });
  });

  it('a made-up, short or empty link does nothing at any door (11)', async () => {
    for (const link of ['x', 'x'.repeat(22), generateToken(), '__proto__', cafe.tables[0].id]) {
      expect((await menuAt(link)).status).toBe(404);
      expect((await orderAt(link, cart(dishes('dosa')))).status).toBe(404);
      expect((await kioskMenu(link)).status).toBe(404);
      expect((await kioskOrder(link, cart(dishes('dosa')))).status).toBe(404);
      expect((await boardOf(link)).status).toBe(404);
      expect((await tap(link, { type: 'start', lineIds: ['x'] })).status).toBe(404);
      expect((await statusOf(link)).status).toBe(404);
      expect((await cancelOf(link)).status).toBe(404);
    }
    expect(await count()).toBe(0);
  });
});

describe('the Postgres checks', () => {
  it('really write to the orders table', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await openStorage('Postgres');
    const cafe = await openCafe();
    await placed(cafe.tables[0].link, cart(dishes('dosa')));
    expect(await storedOrders()).toMatchObject([{ restaurant_id: cafe.id, number: 1, ended_at: null }]);
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
});
