import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { boardOf, cart, dishes, kioskOrder, linesOf, openCafe, pass, placed, setClock, START, tap, ticketOf, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import { generateToken } from '@/features/screens/tokens';
import { FunnelRepository, getFunnelRepository } from './repository';
import { funnelReport } from './sums';

/** MT-36: a day a restaurant took an order or a payment, by every way one comes in, and what doesn't count as one. */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
/** What runs once the reply has gone. */
const later = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[] }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined, after: (task: () => Promise<void>) => void later.tasks.push(task) }));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
const { POST: SEND } = await import('@/app/api/studio/offline/route');
const { billSlipAction, moveOrderAction, placeCounterOrderAction, sendTestOrderAction, setOrderingModeAction, takePaymentAction } = await import('@/app/studio/orders/actions');
const { setSoldOutAction } = await import('@/app/studio/menu/actions');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('the days a restaurant sells, on %s', (store) => {
  let cafe: Cafe;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    session.token = cafe.token;
    later.tasks = [];
  });
  afterEach(async () => {
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const runLater = async (): Promise<void> => void (await Promise.all(later.tasks.splice(0).map((task) => task())));
  const days = async () => {
    await runLater();
    return (await getFunnelRepository().read()).restaurants[cafe.id]?.active ?? {};
  };
  const atCounter = async () => {
    const { sent } = await placeCounterOrderAction(cart(dishes('dosa'), { service: 'takeaway' }));
    if (!sent) throw new Error('The order was not taken.');
    return sent;
  };
  const pay = (orderId: string, key = generateToken()) => takePaymentAction({ key, orderIds: [orderId], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] });
  const sendSale = async (sale: object): Promise<number> =>
    (await SEND(new Request('http://localhost:3000/api/studio/offline', { method: 'POST', headers: { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ version: 1, restaurantId: cafe.id, sentAt: new Date().toISOString(), sale }) }))).status;
  const TODAY = '2026-12-29';
  const sold = { [TODAY]: { sale: true } };

  it('counts an order from a guest, a kiosk or the counter', async () => {
    await placed(cafe.tables[0].link, cart(dishes('dosa')));
    expect(await days()).toEqual(sold);

    cafe = await openCafe();
    expect((await kioskOrder(cafe.kiosk, cart(dishes('dosa'), { service: 'takeaway' }))).status).toBe(201);
    expect(await days()).toEqual(sold);

    cafe = await openCafe();
    session.token = cafe.token;
    await atCounter();
    expect(await days()).toEqual(sold);
  });

  it('counts a payment, and not the same one sent again the next day', async () => {
    setClock('2026-12-29T18:00:00.000Z');
    const { orderId } = await atCounter();
    await days();
    // It is past midnight in India by now.
    setClock('2026-12-29T18:45:00.000Z');
    const key = generateToken();
    expect(await pay(orderId, key)).toMatchObject({ status: 'ok' });
    expect(await days()).toEqual({ ...sold, '2026-12-30': { sale: true } });
    pass(24 * 60);
    expect(await pay(orderId, key)).toMatchObject({ status: 'ok' });
    expect(Object.keys(await days())).toEqual([TODAY, '2026-12-30']);
  });

  it('counts a sale made without internet on the day it arrives, once', async () => {
    const at = new Date(START).toISOString();
    const order = { kind: 'order', secret: generateToken(), ref: 'KTP-1', at, service: 'takeaway', table: null, pickupName: 'Asha', lines: [{ itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', quantity: 1, note: '', paise: 12_000 }], totalPaise: 12_000, told: true };
    pass(24 * 60);
    expect(await sendSale(order)).toBe(200);
    expect(await days()).toEqual({ '2026-12-30': { sale: true } });
    pass(24 * 60);
    expect(await sendSale(order)).toBe(200);
    expect(Object.keys(await days())).toEqual(['2026-12-30']);
    expect(await sendSale({ kind: 'payment', key: generateToken(), ref: 'KTP-2', at, orders: [{ secret: order.secret }], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'upi', paise: 12_000 }], told: true })).toBe(200);
    expect(Object.keys(await days())).toEqual(['2026-12-30', '2026-12-31']);
  });

  it('counts nothing for a test order, cooking, printing a slip, pausing or an order that was refused', async () => {
    const { orderId } = await atCounter();
    const paid = await pay(orderId);
    if (!('bill' in paid) || !paid.bill) throw new Error('Not paid.');
    await days();
    pass(24 * 60);
    expect(await sendTestOrderAction()).toMatchObject({ status: 'ok' });
    const board = (await boardOf(cafe.kitchen)).data;
    for (const { number } of board.tickets) await tap(cafe.kitchen, { type: 'start', lineIds: linesOf(ticketOf(board, number)) });
    expect(await moveOrderAction({ type: 'done', lineIds: linesOf(board.tickets[0]) })).toMatchObject({ status: 'ok' });
    expect(await billSlipAction(paid.bill.billId)).toMatchObject({ status: 'ok' });
    expect(await placeCounterOrderAction(cart(dishes('dosa'), { service: 'takeaway', seenTotalPaise: 1 }))).toMatchObject({ status: 'error' });
    expect(await setOrderingModeAction('paused')).toMatchObject({ status: 'ok' });
    expect(await days()).toEqual(sold);
  });

  it('keeps a quick action and a sale on one day apart, for the week’s numbers', async () => {
    const form = new FormData();
    form.set('itemId', 'idli');
    form.set('soldOut', 'true');
    expect(await setSoldOutAction({ status: 'idle' }, form)).toMatchObject({ status: 'ok' });
    await atCounter();
    const other = await openCafe();
    await placed(other.tables[0].link, cart(dishes('dosa')));
    await runLater();
    const report = funnelReport({ funnel: await getFunnelRepository().read(), accounts: await getAccountsRepository().read(), screens: [] }, { now: new Date(), days: 7 });
    expect(report.weeks.at(-1)).toMatchObject({ restaurants: 2, active: 2, quick: 1, sales: 2 });
  });

  it('is read and written once for a hundred orders at once, after their replies, and never again that day', async () => {
    setClock('2026-12-29T18:20:00.000Z');
    const marks = vi.spyOn(FunnelRepository.prototype, 'active');
    const replies = await Promise.all(Array.from({ length: 100 }, () => placeCounterOrderAction(cart(dishes('dosa'), { service: 'takeaway' }))));
    expect(replies.every(({ status }) => status === 'ok')).toBe(true);
    expect(marks).not.toHaveBeenCalled();
    await runLater();
    await atCounter();
    await runLater();
    expect(marks).toHaveBeenCalledTimes(1);
    // Ten minutes to midnight in India, then past it.
    pass(15);
    await atCounter();
    expect(await days()).toEqual({ ...sold, '2026-12-30': { sale: true } });
  });

  it('never stops an order or a payment when it can’t be saved, and is saved by the next one', async () => {
    vi.spyOn(FunnelRepository.prototype, 'active').mockRejectedValueOnce(new Error('disk full'));
    const { orderId } = await atCounter();
    expect(await days()).toEqual({});
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('funnel.activity_failed'));
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining(cafe.id));
    expect(await pay(orderId)).toMatchObject({ status: 'ok' });
    expect(await days()).toEqual(sold);
  });
});
