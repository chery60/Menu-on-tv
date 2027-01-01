import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { loadPickup } from '@/features/pickup/live';
import { generateToken, hashSecret } from '@/features/screens/tokens';
import { loadBill, loadBills } from './billing';
import type { BillingActions } from './billing-contract';
import type { CounterActions } from './counter-contract';
import type { DoneBy } from './done-by';
import { loadOfflineSnapshot } from './offline-sales';
import { getOrdersRepository } from './orders-store';
import { loadPastDay } from './past-orders';
import { salesFile } from './sales-file';
import type { OrderingActions } from './setup-contract';
import { loadOrdersToday } from './studio';
import { boardOf, cancelOf, cart, changeOrdering, dishes, linesOf, openCafe, pass, placed, START, userOf, statusOf, tap, ticketOf, type Cafe } from './verify-harness';
import { closeStorage, openStorage, putBill, rewriteOrders, startPostgres, stopPostgres, storedOrders, STORES } from './verify-storage';

/** Who did what on orders, bills and payments (MT-118, ADR-017), through the real actions, on both kinds of storage. */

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

const STAFF = '+919811111111';
const NAME = 'Zarina Who';
const now = (): Date => new Date();

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('who did it, on %s', (store) => {
  let cafe: Cafe;
  let staffId: string;
  let logs: ReturnType<typeof vi.spyOn>[];

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    logs = (['info', 'warn', 'error'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));
    await openStorage(store);
    cafe = await openCafe();
    const accounts = getAccountsRepository();
    await accounts.addPerson(cafe.id, { channel: 'phone', value: STAFF }, 'staff', now(), NAME);
    const started = await accounts.startSignIn({ channel: 'phone', value: STAFF }, now());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, now());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    staffId = verified.userId;
    session.token = verified.token;
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const zarina = (): DoneBy => ({ kind: 'person', id: staffId, name: NAME });
  const kitchen: DoneBy = { kind: 'display', name: 'Pass' };
  const ok = async (done: Promise<{ readonly status: string }>): Promise<void> => expect(await done).toMatchObject({ status: 'ok' });
  const take = async (...lines: string[]): Promise<{ readonly orderId: string; readonly number: number; readonly totalPaise: number }> => {
    const { sent } = await actions.placeCounterOrderAction(cart(dishes(...lines), { service: 'takeaway' }));
    if (!sent) throw new Error('The order was refused.');
    return sent;
  };
  const pay = async ({ orderId, totalPaise }: { readonly orderId: string; readonly totalPaise: number }, discount: { readonly kind: 'percent'; readonly value: number; readonly reason: string } | null = null): Promise<string> => {
    const { bill } = await actions.takePaymentAction({ key: generateToken(), orderIds: [orderId], leftOutIds: [], seenTotalPaise: totalPaise, discount, payments: [{ method: 'cash', paise: discount ? (totalPaise * (100 - discount.value)) / 100 : totalPaise }] });
    if (!bill) throw new Error('The payment was refused.');
    return bill.billId;
  };
  const rowOf = async (orderId: string, seesWho = true) => {
    const { open, done } = await loadOrdersToday(cafe.restaurant, now(), seesWho);
    return [...open, ...done].find((row) => row.orderId === orderId);
  };
  const pastOf = async (orderId: string) => (await loadPastDay({ restaurant: cafe.restaurant, role: 'owner' } as Parameters<typeof loadPastDay>[0], '2026-12-29', now()))?.orders.find((order) => order.orderId === orderId)?.who;

  it('is on the order and the bill: who took it, gave the discount, took the money, cancelled it and gave the money back', async () => {
    await changeOrdering(cafe, { staffDiscounts: true });
    const order = await take('dosa');
    expect((await rowOf(order.orderId))?.who).toEqual({ placedBy: zarina(), dishesOff: [] });
    const billId = await pay(order, { kind: 'percent', value: 10, reason: 'Regular' });
    expect((await loadBill(cafe.restaurant, billId, true))?.who).toEqual({ payments: [zarina()], discount: zarina() });

    session.token = cafe.token;
    pass(1);
    await ok(actions.moveOrderAction({ type: 'cancel', orderId: order.orderId, reason: 'Guest left' }));
    await ok(actions.moveOrderAction({ type: 'refunded', orderId: order.orderId, amountPaise: 10_800, method: 'cash', key: 'back' }));
    // The owner has no name yet: shown as People shows them.
    const owner = { kind: 'person', id: expect.any(String), name: cafe.phone.replace('+91', '+91 ').replace(/(\d{5})(\d{5})$/, '$1 $2') };
    const who = (await rowOf(order.orderId))?.who;
    expect(who).toMatchObject({ placedBy: zarina(), paidBy: zarina(), cancelledBy: owner, refundedBy: owner });
    expect((await loadBill(cafe.restaurant, billId, true))?.who).toEqual({ payments: [zarina(), who?.refundedBy], discount: zarina() });
    expect(await pastOf(order.orderId)).toEqual(who);
    expect(JSON.stringify(await storedOrders())).not.toContain(cafe.phone);
  });

  it('says which dishes were taken off and by whom, on the order staff changed and where the kitchen ran out', async () => {
    const changed = await take('dosa', '2 chai');
    const [, chai] = (await getOrdersRepository().byIds(cafe.id, [changed.orderId], now()))[0].lines;
    await ok(actions.changeOrderAction({ orderId: changed.orderId, key: 'off', add: [], remove: [chai.id], seenTotalPaise: 12_000 }));
    const { secret } = await placed(cafe.tables[0].link, cart(dishes('biryani', 'lassi')));
    const guest = await getOrdersRepository().bySecret(hashSecret(secret), now());
    if (!guest) throw new Error('expected an order');
    await tap(cafe.kitchen, { type: 'unavailable', lineId: guest.lines[0].id });
    expect((await rowOf(changed.orderId))?.who?.dishesOff).toEqual([{ text: '2 × Chai', by: zarina() }]);
    expect((await rowOf(guest.id))?.who).toEqual({ dishesOff: [{ text: '1 × Biryani', by: kitchen }] });
    // The last dish took the order with it.
    await tap(cafe.kitchen, { type: 'unavailable', lineId: guest.lines[1].id });
    expect((await rowOf(guest.id))?.who).toMatchObject({ cancelledBy: kitchen, dishesOff: [{ by: kitchen }, { by: kitchen }] });
  });

  it('names the kitchen display, the guest and the clock where there was no person', async () => {
    const paid = await take('dosa');
    await tap(cafe.kitchen, { type: 'paid', orderId: paid.orderId, amountPaise: 12_000, method: 'upi', key: 'tap' });
    const { secret } = await placed(cafe.tables[1].link, cart(dishes('chai')));
    await cancelOf(secret);
    await placed(cafe.tables[2].link, cart(dishes('chai')));
    const { open, done } = await loadOrdersToday(cafe.restaurant, now(), true);
    const [, cancelled, left] = [...open, ...done].sort((a, b) => a.number - b.number);
    expect((await rowOf(paid.orderId))?.who?.paidBy).toEqual(kitchen);
    expect(cancelled.who?.cancelledBy).toEqual({ kind: 'guest' });
    pass(6 * 60 + 1);
    expect(await pastOf(left.orderId)).toEqual({ cancelledBy: { kind: 'clock' }, dishesOff: [] });
  });

  it('stays as it was that day when they are renamed, and when they leave', async () => {
    const order = await take('dosa');
    const billId = await pay(order);
    const accounts = getAccountsRepository();
    expect(await accounts.changePerson(cafe.id, staffId, { name: 'Someone Else' })).toBe('changed');
    expect((await loadBill(cafe.restaurant, billId, true))?.who?.payments).toEqual([zarina()]);
    expect((await rowOf(order.orderId))?.who?.placedBy).toEqual(zarina());
    await accounts.removePerson(cafe.id, staffId);
    expect((await loadBill(cafe.restaurant, billId, true))?.who?.payments).toEqual([zarina()]);
  });

  it('is not recorded on what an older version made', async () => {
    const order = await take('dosa');
    const billId = await pay(order);
    await rewriteOrders(({ payment, ...kept }) => ({ ...kept, placedBy: undefined, payment: { ...(payment as object), by: undefined } }));
    expect((await rowOf(order.orderId))?.who).toEqual({ placedBy: null, paidBy: null, dishesOff: [] });
    // As it wrote them: `putBill` names the columns it knew.
    const { bill, payments } = (await getOrdersRepository().bill(cafe.id, billId)) ?? {};
    if (!bill || !payments) throw new Error('expected a bill');
    await putBill({ ...bill, id: 'before', number: 2, discount: { paise: 100, percent: null, reason: 'Friend' } }, payments.map((payment) => ({ ...payment, by: undefined, id: 'before:1', key: 'before:1', billId: 'before' })));
    expect((await loadBill(cafe.restaurant, 'before', true))?.who).toEqual({ payments: [null], discount: null });
  });

  describe('a sale made without internet', () => {
    const at = (): string => now().toISOString();
    const dosa = { itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', quantity: 1, note: '', paise: 12_000 };
    const sold = (change: object = {}) => ({ kind: 'order', secret: generateToken(), ref: 'KTP-1', at: at(), service: 'takeaway', table: null, pickupName: '', lines: [dosa], totalPaise: 12_000, told: true, ...change });
    const paidFor = ({ secret }: { readonly secret: string }, change: object = {}) => ({ kind: 'payment', key: generateToken(), ref: 'KTP-2', at: at(), orders: [{ secret }], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }], told: true, ...change });
    const headers = { 'content-type': 'application/json', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' };
    const send = async (sale: object, beside: object = {}): Promise<{ readonly orderId: string; readonly billId: string }> => {
      const response = await POST(new Request('http://localhost:3000/api/studio/offline', { method: 'POST', headers, body: JSON.stringify({ version: 1, restaurantId: cafe.id, sentAt: at(), sale, ...beside }) }));
      expect(response.status).toBe(200);
      return ((await response.json()) as { data: { orderId: string; billId: string } }).data;
    };

    it('is under whoever made it, with who sent it beside the money, and stays so when it is sent again', async () => {
      // Theirs to give, or the owner who sends it would have to allow it.
      await getAccountsRepository().changePerson(cafe.id, staffId, { role: 'manager' });
      const { data } = (await (await GET(new Request('http://localhost:3000/api/studio/offline'))).json()) as { data: { personId: string } };
      expect(data.personId).toBe(staffId);
      session.token = cafe.token;
      const order = sold();
      const payment = paidFor(order, { discount: { kind: 'percent', value: 10, reason: 'Friend' }, payments: [{ method: 'cash', paise: 10_800 }] });
      const { orderId } = await send(order, { madeById: data.personId });
      const { billId } = await send(payment, { madeById: data.personId });
      await send(order);
      expect(await send(payment, { madeById: generateToken() })).toMatchObject({ billId });
      // The owner has no name yet, so it shows as People shows them.
      const sent = { ...zarina(), sentBy: { id: await userOf(cafe.token), name: expect.stringContaining(cafe.phone.slice(-4)) } };
      expect((await rowOf(orderId))?.who).toEqual({ placedBy: zarina(), paidBy: sent, dishesOff: [] });
      expect((await loadBill(cafe.restaurant, billId, true))?.who).toEqual({ payments: [sent], discount: sent });
    });

    it('says who cancelled it on the device, who may be someone else', async () => {
      const { orderId } = await send(sold({ cancelled: true }), { madeById: staffId, cancelledById: (await getAccountsRepository().access(cafe.token, now()))?.user.id });
      expect((await rowOf(orderId))?.who).toMatchObject({ placedBy: zarina(), cancelledBy: { kind: 'person', id: expect.not.stringMatching(staffId) } });
    });

    it('is taken as not recorded when it doesn’t say, or names someone who isn’t one of this restaurant’s people', async () => {
      const theirs = await openCafe();
      const other = (await getAccountsRepository().access(theirs.token, now()))?.user.id;
      for (const madeById of [undefined, other, 'made-up', '', 7, null, { id: staffId }, 'x'.repeat(200)]) {
        const order = sold();
        const { orderId } = await send(order, { madeById });
        const { billId } = await send(paidFor(order), { madeById });
        expect((await rowOf(orderId))?.who).toMatchObject({ placedBy: null, paidBy: null });
        expect((await loadBill(cafe.restaurant, billId, true))?.who).toEqual({ payments: [null] });
      }
    });

    it('still arrives once they have another job or name, and once they have left', async () => {
      const [first, second, third] = [sold(), sold(), sold()];
      const accounts = getAccountsRepository();
      session.token = cafe.token;
      await accounts.removePerson(cafe.id, staffId);
      expect(await accounts.addPerson(cafe.id, { channel: 'phone', value: STAFF }, 'owner', now(), NAME)).toBe('added');
      expect((await accounts.team(cafe.id)).members.find(({ userId }) => userId === staffId)?.role).toBe('owner');
      expect((await rowOf((await send(first, { madeById: staffId })).orderId))?.who?.placedBy).toEqual(zarina());
      await accounts.changePerson(cafe.id, staffId, { name: 'Zarina K' });
      expect((await rowOf((await send(second, { madeById: staffId })).orderId))?.who?.placedBy).toEqual({ ...zarina(), name: 'Zarina K' });
      await accounts.removePerson(cafe.id, staffId);
      const { orderId } = await send(third, { madeById: staffId });
      const { billId } = await send(paidFor(third), { madeById: staffId });
      expect((await rowOf(orderId))?.who).toMatchObject({ placedBy: null, paidBy: null });
      expect((await loadBill(cafe.restaurant, billId, true))?.bill.totalPaise).toBe(12_000);
      expect(JSON.stringify(logs.map((log) => log.mock.calls))).not.toContain(staffId);
    });

    it('keeps who we recorded when a live order or payment, whose answer was lost, is sent again from the device', async () => {
      const ownerId = (await getAccountsRepository().access(cafe.token, now()))?.user.id;
      const order = sold();
      const live = await actions.placeCounterOrderAction(cart(dishes('dosa'), { service: 'takeaway', secret: order.secret }));
      expect((await send(order, { madeById: ownerId })).orderId).toBe(live.sent?.orderId);
      const payment = paidFor(order);
      const { bill } = await actions.takePaymentAction({ key: payment.key, orderIds: [live.sent?.orderId ?? ''], leftOutIds: [], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }] });
      expect((await send(payment, { madeById: ownerId })).billId).toBe(bill?.billId);
      expect((await rowOf(live.sent?.orderId ?? ''))?.who).toEqual({ placedBy: zarina(), paidBy: zarina(), dishesOff: [] });
      expect((await loadBill(cafe.restaurant, bill?.billId ?? '', true))?.who).toEqual({ payments: [zarina()] });
    });

    it('is under whoever took the money when the clock had closed the order before its payment came', async () => {
      const order = sold({ told: false });
      const { orderId } = await send(order, { madeById: staffId });
      const payment = paidFor(order);
      pass(24 * 60 + 1);
      expect(await pastOf(orderId)).toMatchObject({ cancelledBy: { kind: 'clock' } });
      await send(payment, { madeById: staffId });
      expect(await pastOf(orderId)).toEqual({ placedBy: zarina(), paidBy: zarina(), dishesOff: [] });
    });
  });

  it('reaches nobody but who may see it: no slip, guest, kitchen, TV, sales file, device, log, or anyone who didn’t ask as an owner', async () => {
    const order = await take('dosa', '2 chai');
    const [, chai] = (await getOrdersRepository().byIds(cafe.id, [order.orderId], now()))[0].lines;
    await ok(actions.changeOrderAction({ orderId: order.orderId, key: 'off', add: [], remove: [chai.id], seenTotalPaise: 12_000 }));
    const guest = await placed(cafe.tables[0].link, cart(dishes('chai')));
    const { data } = await boardOf(cafe.kitchen);
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticketOf(data, order.number)) });
    const row = (await loadOrdersToday(cafe.restaurant, now())).open.find((entry) => entry.number === guest.number);
    const billId = await pay({ orderId: row?.orderId ?? '', totalPaise: 3_000 });
    await ok(actions.moveOrderAction({ type: 'unavailable', lineId: (await getOrdersRepository().bySecret(hashSecret(guest.secret), now()))?.lines[0].id ?? '' }));
    expect(JSON.stringify(await storedOrders())).toContain(NAME);

    const given = await Promise.all([
      actions.billSlipAction(billId),
      loadBill(cafe.restaurant, billId),
      loadBills(cafe.restaurant, null, now()),
      loadOrdersToday(cafe.restaurant, now()),
      loadPastDay({ restaurant: cafe.restaurant, role: 'staff' } as Parameters<typeof loadPastDay>[0], undefined, now()),
      statusOf(guest.secret),
      boardOf(cafe.kitchen),
      loadPickup({ screen: { restaurantId: cafe.id, showReady: true, showWait: true }, called: [] } as unknown as Parameters<typeof loadPickup>[0], now()),
      salesFile(cafe.restaurant, { by: 'day', on: null }, now()),
    ]);
    expect(given[0]).toMatchObject({ status: 'ok' });
    for (const answer of given) expect(JSON.stringify(answer)).not.toContain(NAME);
    for (const answer of given) expect(JSON.stringify(answer)).not.toContain(staffId);
    expect(JSON.stringify(await loadOfflineSnapshot(cafe.restaurant, false, now(), staffId))).not.toContain(NAME);
    expect(JSON.stringify(logs.map((log) => log.mock.calls))).not.toContain(NAME);
  });
});
