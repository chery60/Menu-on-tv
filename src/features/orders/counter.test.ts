import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPromosRepository } from '@/features/promos/repository';
import { promoInputSchema } from '@/features/promos/schema';
import { withoutLines } from './amend';
import { changeCounterOrder, loadCounter, loadCounterOrder, placeCounterOrder } from './counter';
import { getOrdersRepository } from './orders-store';
import { placeOrderSchema } from './schema';
import { boardOf, cart, changeOrdering, dishes, kioskMenu, kioskOrder, linesOf, menuAt, openCafe, orderAt, pass, placed, PRICES, sellOut, setClock, setPrice, START, statusOf, tap, ticketOf, withTimes, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

vi.mock('server-only', () => ({}));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('orders staff take, on %s', (store) => {
  let cafe: Cafe;
  const now = (): Date => new Date();
  const take = (lines: Parameters<typeof cart>[0], change: Parameters<typeof cart>[1] = { service: 'takeaway' }) => placeCounterOrder(cafe.restaurant, cart(lines, change), now());

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await openStorage(store);
    cafe = await openCafe(withTimes);
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await closeStorage();
  });

  it('go to the same kitchen with their own number, at a table or to take away', async () => {
    const { number } = await placed(cafe.tables[0].link, cart(dishes('dosa')));
    const order = await take(dishes('2 dosa: less spicy', 'chai'), { service: 'dine-in', tableId: cafe.tables[3].id });
    expect(order).toMatchObject({ number: number + 1, source: 'counter', table: { name: 'Table 4' }, totalPaise: 27_000 });
    expect(ticketOf((await boardOf(cafe.kitchen)).data, order.number)).toMatchObject({ table: 'Table 4', lines: [{ note: 'less spicy' }, { name: 'Chai' }] });
    await expect(take(dishes('dosa'), { service: 'dine-in' })).rejects.toThrow('Pick the guest’s table');
  });

  it('aren’t stopped by a pause, a full kitchen or no display, and staff are told', async () => {
    expect((await loadCounter(cafe.restaurant, now()))?.warning).toBeNull();
    await changeOrdering(cafe, { mode: 'paused', maxWaiting: 5 });
    for (let count = 0; count < 12; count += 1) await take(dishes('dosa'));
    expect((await loadCounter(cafe.restaurant, now()))?.warning).toBe('full');
    pass(3);
    expect((await loadCounter(cafe.restaurant, now()))?.warning).toBe('no-display');
    expect((await take(dishes('dosa'))).state).toBe('placed');
    await changeOrdering(cafe, { mode: 'off' });
    expect(await loadCounter(cafe.restaurant, now())).toBeNull();
    await expect(take(dishes('dosa'))).rejects.toThrow('Ordering is off');
  });

  it('and guests’ orders keep their words without the half emoji or null character a phone may send', async () => {
    const typed = { pickupName: 'Asha\u0000 \ud83c', lines: dishes('dosa').map((line) => ({ ...line, note: 'no\u0000 chilli \ud83c' })), seenTotalPaise: 12_000 };
    const words = { pickupName: 'Asha \ufffd', lines: [{ note: 'no chilli \ufffd' }] };
    for (const number of [(await orderAt(cafe.tables[0].link, cart([], typed))).data?.number, (await kioskOrder(cafe.kiosk, cart([], { ...typed, service: 'takeaway' }))).data?.number]) expect((await getOrdersRepository().open(cafe.id, now())).find((order) => order.number === number)).toMatchObject(words);
    expect(await placeCounterOrder(cafe.restaurant, placeOrderSchema.parse(cart([], { ...typed, service: 'takeaway' })), now())).toMatchObject(words);
  });

  it('still refuse what can’t be made, and a total staff didn’t see', async () => {
    await sellOut(cafe, 'dosa');
    await expect(take(dishes('dosa'))).rejects.toThrow('just sold out');
    await expect(take(dishes('poha'))).rejects.toThrow('isn’t served right now');
    await expect(take(dishes('chai'), { service: 'takeaway', seenTotalPaise: 1 })).rejects.toThrow('Prices changed');
  });

  it('are made once when a lost reply is sent again, even after the dish sold out', async () => {
    const input = cart(dishes('dosa'), { service: 'takeaway' });
    const first = await placeCounterOrder(cafe.restaurant, input, now());
    await sellOut(cafe, 'dosa');
    expect((await placeCounterOrder(cafe.restaurant, input, now())).id).toBe(first.id);
    expect(await getOrdersRepository().open(cafe.id, now())).toHaveLength(1);
  });

  it('are the same order when sent again at another price or after the kitchen and staff changed it, but not with other dishes', async () => {
    const input = cart(dishes('2 dosa', 'chai: less sugar'), { service: 'takeaway' });
    const { id, number, lines } = await placeCounterOrder(cafe.restaurant, input, now());
    const again = (change: object = {}) => placeCounterOrder(cafe.restaurant, { ...input, ...change }, now());
    await setPrice(cafe, 'dosa', 14_000);
    await tap(cafe.kitchen, { type: 'unavailable', lineId: lines[0].id });
    await changeCounterOrder(cafe.restaurant, { orderId: id, key: 'k', add: dishes('idli'), remove: [lines[1].id], seenTotalPaise: PRICES.idli }, now());
    expect((await again({ lines: [...input.lines].reverse() })).id).toBe(id);
    for (const other of [dishes('2 dosa', 'chai: less sugar', 'idli'), dishes('2 dosa'), dishes('dosa', 'chai: less sugar'), dishes('2 dosa', 'chai: no nuts')]) {
      await expect(again({ lines: other })).rejects.toMatchObject({ message: `Order ${number} was already sent with other dishes. Change it in Orders.`, refusal: { kind: 'other-dishes', orderId: id, orderNumber: number } });
    }
    expect(await getOrdersRepository().open(cafe.id, now())).toHaveLength(1);
  });

  it('refuse the later of two tries with other dishes that arrive together', async () => {
    const input = cart(dishes('dosa'), { service: 'takeaway' });
    const tries = await Promise.allSettled([placeCounterOrder(cafe.restaurant, input, now()), placeCounterOrder(cafe.restaurant, { ...cart(dishes('2 dosa'), { service: 'takeaway' }), secret: input.secret }, now())]);
    expect(tries.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('take more dishes: a Ready order goes back, not late, and the guest’s page follows', async () => {
    const { secret, number } = await placed(cafe.tables[0].link, cart(dishes('dosa')));
    const ticket = ticketOf((await boardOf(cafe.kitchen)).data, number);
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticket) });
    pass(20);
    const change = { orderId: ticket.orderId, key: 'once', add: dishes('biryani', 'chai'), remove: [], seenTotalPaise: 40_000 };
    await changeCounterOrder(cafe.restaurant, change, now());
    await sellOut(cafe, 'biryani');
    await changeCounterOrder(cafe.restaurant, change, now());
    expect((await statusOf(secret)).data).toMatchObject({ state: 'preparing', totalPaise: 40_000, lines: [{ state: 'done' }, { state: 'waiting' }, { state: 'waiting' }] });
    const back = ticketOf((await boardOf(cafe.kitchen)).data, number);
    expect(back).toMatchObject({ cooking: false, queuedAt: new Date().toISOString() });
    expect(Date.parse(back.dueAt) - Date.now()).toBe(25 * 60_000);
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(back) });
    expect((await statusOf(secret)).data.state).toBe('ready');
  });

  it('change only this restaurant’s open, unpaid orders', async () => {
    const order = await take(dishes('dosa'));
    const other = await openCafe();
    const add = { orderId: order.id, key: 'k', add: dishes('chai'), remove: [], seenTotalPaise: 15_000 };
    await expect(changeCounterOrder(other.restaurant, add, now())).rejects.toThrow('isn’t open any more');
    expect(await loadCounterOrder(other.restaurant, order.id, now())).toBeNull();
    expect(await loadCounterOrder(cafe.restaurant, order.id, now())).toMatchObject({ number: order.number, lines: [{ name: 'Masala dosa' }] });
  });

  it('cost the same as on the phone and the kiosk while a combo is on the TV', async () => {
    await getPromosRepository().create(cafe.id, promoInputSchema.parse({ template: 'combo', dishes: [{ itemId: 'dosa', size: '' }, { itemId: 'chai', size: '' }], dealPaise: 13_000, headline: 'Morning combo' }), now());
    const lines = dishes('2 dosa', 'chai');
    const total = { seenTotalPaise: 25_000 };
    const [deal] = (await menuAt(cafe.tables[0].link)).data.deals;
    expect(deal).toMatchObject({ name: 'Morning combo', dealPaise: 13_000 });
    expect((await kioskMenu(cafe.kiosk)).data.deals).toEqual([deal]);
    expect((await orderAt(cafe.tables[0].link, cart(lines))).refusal).toMatchObject({ kind: 'total', totalPaise: 25_000 });
    const own = await placed(cafe.tables[0].link, cart(lines, total));
    expect((await kioskOrder(cafe.kiosk, cart(lines, { ...total, service: 'takeaway' }))).status).toBe(201);
    const order = await take(lines, { ...total, service: 'takeaway' });
    expect(order.lines.reduce((sum, line) => sum + line.paise * line.quantity, 0)).toBe(25_000);
    expect((await statusOf(own.secret)).data.lines.map((line) => line.deal)).toEqual(['Morning combo', undefined, 'Morning combo']);
    await sellOut(cafe, 'chai');
    expect((await menuAt(cafe.tables[0].link)).data.deals).toEqual([]);
  });

  it('charge the happy-hour price of when it was placed once a combo is broken, though the happy hour is over', async () => {
    const promos = getPromosRepository();
    await promos.create(cafe.id, promoInputSchema.parse({ template: 'combo', dishes: [{ itemId: 'dosa', size: '' }, { itemId: 'chai', size: '' }], dealPaise: 13_000, headline: 'Morning combo' }), now());
    const happy = await promos.create(cafe.id, promoInputSchema.parse({ template: 'happy-hour', dishes: [{ itemId: 'dosa', size: '' }], dealPaise: 10_500, headline: 'Dosa hour', daypart: { from: 0, to: 23 * 60 + 59, days: [0, 1, 2, 3, 4, 5, 6] } }), now());
    const order = await take(dishes('dosa', 'chai'), { service: 'takeaway', seenTotalPaise: 13_000 });
    await promos.setPaused(cafe.id, happy.id, true, now());
    const chai = order.lines.find(({ itemId }) => itemId === 'chai')?.id ?? '';
    const shown = withoutLines((await loadCounterOrder(cafe.restaurant, order.id, now()))?.lines ?? [], [chai]);
    expect(shown.map(({ paise }) => paise)).toEqual([10_500]);
    const changed = await changeCounterOrder(cafe.restaurant, { orderId: order.id, key: 'k', add: [], remove: [chai], seenTotalPaise: 10_500 }, now());
    expect(changed).toMatchObject({ totalPaise: 10_500, lines: [{ paise: 10_500, deal: { id: happy.id, name: 'Dosa hour', menuPaise: 12_000 } }] });
  });
});
