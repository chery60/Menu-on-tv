import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { BillingActions } from './billing-contract';
import { loadAmount, loadBill } from './billing';
import type { GuestOrder } from './contract';
import { guestOrderVersion } from './guest';
import { offlineSnapshotSchema } from './offline-contract';
import { amountSlip, paidSlip, tabsHere } from './offline/selling';
import type { KeptSale } from './offline/sales';
import { loadOfflineSnapshot } from './offline-sales';
import { getOrdersRepository } from './orders-store';
import { billRows, billSlip, type SlipRow } from './print/slip';
import type { PlaceOrderInput } from './schema';
import { loadOrderingSetup, sendTestOrder } from './studio';
import { boardOf, cancelOf, cart, changeOrdering, dishes, linesOf, openCafe, pass, placed, setPrice, START, statusOf, tap, ticketOf, type Cafe } from './verify-harness';
import { breakStorage, closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

/** Paying by the owner's UPI (MT-93): where the ID goes, and where it never does, on both kinds of storage. */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
const actions: BillingActions = await import('@/app/studio/orders/actions');

const UPI = { id: 'chaipoint.9@okbank', name: 'Chai Point' };
const read = (link: string | undefined): Record<string, string> => Object.fromEntries((link ?? '').slice('upi://pay?'.length).split('&').map((pair) => pair.split('=').map(decodeURIComponent)));
const codes = (rows: readonly SlipRow[]): readonly SlipRow[] => rows.filter((row) => 'qr' in row);

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('paying by UPI, on %s', (store) => {
  let cafe: Cafe;
  const logs: string[] = [];

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    logs.length = 0;
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...parts) => void logs.push(parts.map(String).join(' ')));
    cafe = await openCafe((ordering) => ({ ...ordering, upi: UPI }));
    session.token = cafe.token;
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const guestSees = async (secret: string): Promise<GuestOrder> => (await statusOf(secret)).data;
  const order = async (input: PlaceOrderInput = cart(dishes('dosa', 'chai')), table = 0) => {
    const { secret, number } = await placed(cafe.tables[table].link, input);
    const { tickets, awaitingPayment } = (await boardOf(cafe.kitchen)).data;
    const orderId = [...tickets, ...awaitingPayment].find((entry) => entry.number === number)?.orderId ?? '';
    return { secret, number, orderId, start: async () => tap(cafe.kitchen, { type: 'start', lineIds: linesOf(ticketOf((await boardOf(cafe.kitchen)).data, number)) }) };
  };
  const pay = (orderId: string, paise: number) => actions.takePaymentAction({ key: `pay-${orderId}`, orderIds: [orderId], leftOutIds: [], seenTotalPaise: paise, discount: null, payments: [{ method: 'upi', paise }] });

  it('is saved, changed and removed by an owner only, and an email address is refused', async () => {
    const saved = async () => (await loadOrderingSetup(cafe.restaurant, new Date())).upi;
    expect(await actions.saveUpiAction({ id: ' new@ybl ', name: ' Chai & Co ' })).toMatchObject({ status: 'ok' });
    expect(await saved()).toEqual({ id: 'new@ybl', name: 'Chai & Co' });
    expect(await actions.saveUpiAction({ id: 'name@gmail.com', name: 'Chai' })).toEqual({ status: 'error', message: 'That’s an email address. A UPI ID looks like name@bank.' });
    expect((await actions.saveUpiAction({ id: 'name', name: 'Chai' })).status).toBe('error');
    expect((await actions.saveUpiAction({ id: 'new@ybl' } as never)).status).toBe('error');
    expect(await saved()).toEqual({ id: 'new@ybl', name: 'Chai & Co' });

    vi.setSystemTime(Date.now() + 61_000);
    const accounts = getAccountsRepository();
    await accounts.addPerson(cafe.id, { channel: 'phone', value: '+919811111111' }, 'staff', new Date());
    const started = await accounts.startSignIn({ channel: 'phone', value: '+919811111111' }, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, new Date());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
    for (const upi of [{ id: 'thief@ybl', name: 'Chai' }, null]) expect((await actions.saveUpiAction(upi)).message).toMatch(/only an owner/i);
    expect(await saved()).toEqual({ id: 'new@ybl', name: 'Chai & Co' });

    session.token = cafe.token;
    expect(await actions.saveUpiAction(null)).toMatchObject({ status: 'ok' });
    expect(await saved()).toBeNull();
  });

  it('can’t be set on a hosted site that shows sign-in codes on the screen, only removed', async () => {
    const setup = () => loadOrderingSetup(cafe.restaurant, new Date());
    const mine = { id: 'mine@ybl', name: 'Mine' };
    const open = [
      { host: '', codes: 'true' },
      { host: 'web', codes: '' },
      { host: '', codes: '' },
    ];
    try {
      for (const { host, codes } of open) {
        vi.stubEnv('AWS_LAMBDA_FUNCTION_NAME', host);
        vi.stubEnv('SIGN_IN_CODES_ON_SCREEN', codes);
        expect(await actions.saveUpiAction(UPI)).toMatchObject({ status: 'ok' });
        expect((await setup()).canSetUpi).toBe(true);
      }
      // As the founder tests: a production build on their own computer.
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('AWS_LAMBDA_FUNCTION_NAME', '');
      vi.stubEnv('SIGN_IN_CODES_ON_SCREEN', 'true');
      expect(await actions.saveUpiAction(UPI)).toMatchObject({ status: 'ok' });

      vi.stubEnv('AWS_LAMBDA_FUNCTION_NAME', 'web');
      expect(await actions.saveUpiAction(mine)).toEqual({ status: 'error', message: 'You can add a UPI ID once sign-in codes are sent to you instead of shown on the screen.' });
      expect(await setup()).toMatchObject({ upi: UPI, canSetUpi: false });
      expect(await actions.saveUpiAction(null)).toMatchObject({ status: 'ok' });
      expect((await actions.saveUpiAction(UPI)).status).toBe('error');
      expect(await setup()).toMatchObject({ upi: null, canSetUpi: false });
      session.token = null;
      expect((await actions.saveUpiAction(mine)).message).not.toMatch(/UPI/);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('is on a guest’s order once the kitchen starts it, follows the total, and goes when it is paid', async () => {
    const mine = await order();
    expect(await guestSees(mine.secret)).not.toHaveProperty('upi');
    const queued = await guestOrderVersion(mine.secret, new Date());
    await mine.start();
    const started = await guestSees(mine.secret);
    expect(started.upi).toMatchObject({ id: UPI.id, amount: '150.00' });
    expect(read(started.upi?.link)).toEqual({ pa: UPI.id, pn: UPI.name, tr: `${mine.number}-20261229`, tn: `Order ${mine.number}`, am: '150.00', cu: 'INR', mode: '04' });
    // The live page hears of it, and the version it hears is the one it then loads.
    const version = await guestOrderVersion(mine.secret, new Date());
    expect([version === queued, version]).toEqual([false, started.version]);

    const [, chai] = linesOf(ticketOf((await boardOf(cafe.kitchen)).data, mine.number));
    await tap(cafe.kitchen, { type: 'unavailable', lineId: chai });
    expect((await guestSees(mine.secret)).upi).toMatchObject({ amount: '120.00', link: expect.stringContaining('am=120.00') });

    expect(await pay(mine.orderId, 12_000)).toMatchObject({ status: 'ok' });
    const paid = await guestSees(mine.secret);
    expect(paid.paid).toBe(true);
    expect(JSON.stringify(paid)).not.toContain(UPI.id);
  });

  it('is there at once for an order that is paid for first, and still there when it was served unpaid', async () => {
    await changeOrdering(cafe, { payFirst: true });
    expect((await guestSees((await order()).secret)).upi?.amount).toBe('150.00');
    await changeOrdering(cafe, { payFirst: false });
    const eaten = await order(undefined, 1);
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticketOf((await boardOf(cafe.kitchen)).data, eaten.number)) });
    await tap(cafe.kitchen, { type: 'complete', orderId: eaten.orderId });
    expect(await guestSees(eaten.secret)).toMatchObject({ state: 'completed', upi: { amount: '150.00' } });
  });

  it('never goes to a guest whose order is cancelled, closed, free or a test, or when there is no UPI ID', async () => {
    const [cancelled, stopped, closed, removed] = [await order(), await order(undefined, 1), await order(undefined, 2), await order(undefined, 4)];
    await removed.start();
    const texts = [(await cancelOf(cancelled.secret)).text];
    await stopped.start();
    await tap(cafe.kitchen, { type: 'cancel', orderId: stopped.orderId, reason: 'No gas' });
    await closed.start();
    await setPrice(cafe, 'chai', 0);
    const free = await order({ ...cart(dishes('chai')), seenTotalPaise: 0 }, 3);
    await free.start();
    expect((await guestSees(closed.secret)).upi).toBeDefined();
    texts.push(JSON.stringify([await guestSees(cancelled.secret), await guestSees(stopped.secret), await guestSees(free.secret)]));
    await changeOrdering(cafe, { upi: null });
    texts.push(JSON.stringify(await guestSees(removed.secret)));
    await changeOrdering(cafe, { upi: UPI });
    pass(6 * 60 + 1);
    expect((await guestSees(closed.secret)).state).toBe('closed');
    texts.push(JSON.stringify(await guestSees(closed.secret)));
    for (const text of texts) expect(text).not.toMatch(/upi|okbank/);
  });

  it('is on one amount to pay for a whole table and its paper, and never on the bill or for a test order', async () => {
    const first = await order();
    pass(1);
    const second = await order(cart(dishes('idli')));
    // The first is served, so it is no longer among the open orders.
    await tap(cafe.kitchen, { type: 'done', lineIds: linesOf(ticketOf((await boardOf(cafe.kitchen)).data, first.number)) });
    await tap(cafe.kitchen, { type: 'complete', orderId: first.orderId });
    const ids = [second.orderId, first.orderId];
    const amount = await loadAmount(cafe.restaurant, ids, new Date());
    expect(read(amount?.payLink)).toMatchObject({ tn: `Table 1, orders ${first.number}, ${second.number}`, tr: `${first.number}-20261229`, am: '210.00', mode: '01' });
    expect(codes(billRows({ ...amount!, number: null }))).toEqual([{ kind: 'text', text: 'Scan to pay ₹210 by UPI', bold: true, qr: amount?.payLink }]);

    const { bill } = await actions.takePaymentAction({ key: 'both', orderIds: ids, leftOutIds: [], seenTotalPaise: 21_000, discount: null, payments: [{ method: 'upi', paise: 21_000 }] });
    const page = await loadBill(cafe.restaurant, bill!.billId);
    expect(codes(billRows(billSlip(page!)))).toEqual([]);
    expect(JSON.stringify(page)).not.toContain(UPI.id);

    await sendTestOrder(cafe.restaurant, new Date());
    const [test] = (await getOrdersRepository().open(cafe.id, new Date())).filter((entry) => entry.test);
    expect(await loadAmount(cafe.restaurant, [test.id], new Date())).toBeNull();
    await changeOrdering(cafe, { upi: null });
    const later = await order(undefined, 1);
    expect(await loadAmount(cafe.restaurant, [later.orderId], new Date())).not.toHaveProperty('payLink');
  });

  it('goes with the device, so an amount printed without internet has the same code, and what was paid there has none', async () => {
    const mine = await order();
    const copy = offlineSnapshotSchema.parse(JSON.parse(JSON.stringify(await loadOfflineSnapshot(cafe.restaurant, false, new Date()))));
    expect(copy.upi).toEqual(UPI);
    const [tab] = tabsHere(copy, []);
    const live = await loadAmount(cafe.restaurant, [mine.orderId], new Date());
    expect(amountSlip(copy, tab.orders, new Date()).payLink).toBe(live?.payLink);

    const sale: KeptSale['sale'] = { kind: 'payment', key: 'k', ref: 'KTP-2', at: new Date().toISOString(), orders: [{ orderId: mine.orderId }], seenTotalPaise: 15_000, discount: null, payments: [{ method: 'upi', paise: 15_000 }], told: true };
    const slip = paidSlip(copy, [], sale);
    expect(JSON.stringify(slip)).not.toContain(UPI.id);
    expect(codes(billRows(slip!))).toEqual([]);
  });

  it('reads a device’s copy from before, a newer one with an older page, and one whose UPI ID it can’t read', async () => {
    const now = new Date();
    const copy = await loadOfflineSnapshot(cafe.restaurant, true, now);
    const { upi, ...before } = copy;
    expect(upi).toEqual(UPI);
    expect(offlineSnapshotSchema.parse(before)).toEqual(before);
    const olderPage = offlineSnapshotSchema.omit({ upi: true });
    expect(olderPage.parse(copy)).toEqual(before);
    const { upi: unread, ...rest } = offlineSnapshotSchema.parse({ ...copy, upi: { address: 1 } });
    expect([unread, rest]).toEqual([undefined, before]);

    // Without a UPI ID the copy is as it always was, so no device has to load it again.
    await changeOrdering(cafe, { upi: null });
    expect(Object.keys(await loadOfflineSnapshot(cafe.restaurant, true, now))).toEqual(Object.keys(before));
  });

  it('is in no log, when things work, are refused, or break', async () => {
    await actions.saveUpiAction({ id: 'secret.id@okbank', name: 'Hidden Name' });
    await actions.saveUpiAction({ id: 'secret.id@okbank.com', name: 'Hidden Name' });
    const mine = await order();
    await mine.start();
    await guestSees(mine.secret);
    await loadOfflineSnapshot(cafe.restaurant, true, new Date());
    await tap(cafe.kitchen, { type: 'unavailable', lineId: linesOf(ticketOf((await boardOf(cafe.kitchen)).data, mine.number))[1] });
    await pay(mine.orderId, 12_000);
    expect(logs.length).toBeGreaterThan(0);
    breakStorage();
    await expect(actions.saveUpiAction({ id: 'secret.id@okbank', name: 'Hidden Name' })).rejects.toThrow(/^(?!.*secret\.id)/);
    await statusOf(mine.secret);
    expect(logs.join('\n')).not.toMatch(/secret\.id|Hidden Name|upi:\/\//);
  });
});

it('settings saved before UPI read as having none', async () => {
  const { orderingSchema, newOrdering } = await import('./settings');
  const { upi, ...before } = newOrdering({ id: () => 'x', link: () => 'y'.repeat(22) });
  expect([upi, orderingSchema.parse(before).upi]).toEqual([null, null]);
});
