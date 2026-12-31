import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as OFFLINE } from '@/app/api/studio/offline/route';
import { getAccountsRepository } from '@/features/accounts/repository';
import { getPromosRepository } from '@/features/promos/repository';
import { promoInputSchema, type PromoInput } from '@/features/promos/schema';
import { discountPaise, type Discount } from './bill';
import { loadAmount, unpaidOrders } from './billing';
import type { BillingActions } from './billing-contract';
import type { CounterActions } from './counter-contract';
import { guestOrderVersion } from './guest';
import type { OfflineSnapshot } from './offline-contract';
import { getOrderingRepository } from './ordering-repository';
import { getOrdersRepository } from './orders-store';
import type { OrderingActions } from './setup-contract';
import { sendTestOrder } from './studio';
import { boardOf, cart, changeOrdering, dishes, kioskMenu, linesOf, menuAt, openCafe, pass, placed, setPrice, START, statusOf, tap, ticketOf, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, storedBills, STORES } from './verify-storage';

/**
 * QA's checks of paying by the owner's UPI (MT-93), from docs/prd/mt-93-owners-upi.md, through the real routes and Server
 * Actions on both kinds of storage. The amount is held against the bill the payment then makes, never against a number the
 * same code worked out. What is drawn on a screen and on paper is checked in a browser: `.claude/qa/upi/`.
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
const actions: OrderingActions & CounterActions & BillingActions = await import('@/app/studio/orders/actions');

const OURS = { id: 'chaipoint.9@okbank', name: 'Chai & मसाला Point' };
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
/** As a UPI app reads it: a + is a +, and only %20 is a space. */
const read = (link = ''): Record<string, string> => {
  expect(link).toMatch(/^upi:\/\/pay\?[^\s+]*$/);
  return Object.fromEntries(link.slice('upi://pay?'.length).split('&').map((pair) => pair.split('=').map(decodeURIComponent)));
};
/** 15306 paise is "153.06", worked out without the code under test. */
const rupees = (paise: number): string => `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('paying by the owner’s UPI, on %s', (store) => {
  let cafe: Cafe;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    for (const level of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    session.token = cafe.token;
    expect(await actions.saveUpiAction(OURS)).toMatchObject({ status: 'ok' });
  });
  afterEach(async () => {
    session.token = null;
    vi.unstubAllEnvs();
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const saved = async () => (await getOrderingRepository().get(cafe.id)).upi;
  const board = async () => (await boardOf(cafe.kitchen)).data;
  const guest = async (secret: string) => (await statusOf(secret)).data;
  const promo = (change: Partial<PromoInput>) => getPromosRepository().create(cafe.id, promoInputSchema.parse({ template: 'combo', dishes: [{ itemId: 'dosa', size: '' }, { itemId: 'chai', size: '' }], dealPaise: 13_333, headline: 'Dosa and chai', ...change }), new Date());

  async function signIn(phone: string): Promise<void> {
    vi.setSystemTime(Date.now() + 61_000);
    const accounts = getAccountsRepository();
    const started = await accounts.startSignIn({ channel: 'phone', value: phone }, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, new Date());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
  }

  /** Every unpaid order of a table: what its guest and its paper ask for is exactly what we then take, and what the bill says. */
  async function askedIsTaken(discount: Discount | null = null): Promise<number> {
    const orders = await unpaidOrders(cafe.restaurant, new Date());
    const seenTotalPaise = orders.reduce((sum, order) => sum + order.totalPaise, 0);
    const paper = read((await loadAmount(cafe.restaurant, orders.map(({ id }) => id), new Date()))?.payLink);
    expect(paper).toMatchObject({ pa: OURS.id, pn: OURS.name, cu: 'INR', mode: '01', am: rupees(seenTotalPaise) });
    const paise = seenTotalPaise - discountPaise(discount, seenTotalPaise);
    const took = await actions.takePaymentAction({ key: `k${Date.now()}`, orderIds: orders.map(({ id }) => id), leftOutIds: [], seenTotalPaise, discount, payments: [{ method: 'upi', paise }] });
    expect(took).toMatchObject({ status: 'ok' });
    const bill = (await storedBills(cafe.id)).at(-1);
    expect(bill).toMatchObject({ totalPaise: paise, subtotalPaise: seenTotalPaise });
    const lines = (bill?.lines ?? []) as readonly { readonly paise: number; readonly quantity: number }[];
    expect(lines.reduce((sum, line) => sum + line.paise * line.quantity, 0)).toBe(seenTotalPaise);
    return seenTotalPaise;
  }

  it('asks for exactly what is due through a combo, a happy hour, a dish that ran out and dishes added later', async () => {
    await promo({});
    await promo({ template: 'happy-hour', dishes: [{ itemId: 'lassi', size: '' }], dealPaise: 4_545, headline: 'Lassi hour', daypart: { from: 0, to: 23 * 60 + 59, days: EVERY_DAY } });
    // One combo and a second dosa at its own price, then two lassi in happy hour.
    const { secret, number } = await placed(cafe.tables[0].link, cart(dishes('2 dosa', 'chai', '2 lassi'), { seenTotalPaise: 13_333 + 12_000 + 2 * 4_545 }));
    await tap(cafe.kitchen, { type: 'start', lineIds: linesOf(ticketOf(await board(), number)) });
    expect(read((await guest(secret)).upi?.link)).toMatchObject({ am: '344.23', mode: '04', tn: `Order ${number}` });
    expect((await guest(secret)).upi).toMatchObject({ id: OURS.id, amount: '344.23' });

    // Two idlis are added at the counter.
    const [order] = await unpaidOrders(cafe.restaurant, new Date());
    expect(await actions.changeOrderAction({ orderId: order.id, key: 'add-1', add: dishes('2 idli'), remove: [], seenTotalPaise: 46_423 })).toMatchObject({ status: 'ok' });
    expect((await guest(secret)).upi?.amount).toBe('464.23');

    // The lassi runs out.
    const lassi = (await board()).tickets.flatMap((ticket) => ticket.lines).find((line) => line.name === 'Lassi');
    await tap(cafe.kitchen, { type: 'unavailable', lineId: lassi?.id ?? '' });
    const { upi, totalPaise } = await guest(secret);
    expect([upi?.amount, read(upi?.link).am, totalPaise]).toEqual(['373.33', '373.33', 37_333]);
    expect(await askedIsTaken()).toBe(37_333);
    expect(await guest(secret)).not.toHaveProperty('upi');
  });

  it.each<[string, Discount]>([
    ['7% off, which doesn’t come out in whole paise', { kind: 'percent', value: 7, reason: 'Regular' }],
    ['₹33.33 off', { kind: 'amount', value: 3_333, reason: 'Spilt tea' }],
  ])('a table of three orders is one amount, and is taken with %s', async (_, discount) => {
    await promo({});
    for (const lines of [cart(dishes('dosa', 'chai'), { seenTotalPaise: 13_333 }), cart(dishes('idli')), cart(dishes('naan', 'lassi'))]) {
      await placed(cafe.tables[3].link, lines);
      pass(1);
    }
    const orders = await unpaidOrders(cafe.restaurant, new Date());
    const link = read((await loadAmount(cafe.restaurant, orders.map(({ id }) => id).reverse(), new Date()))?.payLink);
    const numbers = orders.map(({ number }) => number).sort((a, b) => a - b);
    expect(link).toMatchObject({ am: '303.33', tr: `${numbers[0]}-20261229`, tn: `${cafe.tables[3].name}, orders ${numbers.join(', ')}` });
    expect(await askedIsTaken(discount)).toBe(30_333);
  });

  it('a new UPI ID, and none, reaches every guest page and every device that has the old one', async () => {
    const { secret, number } = await placed(cafe.tables[0].link, cart(dishes('dosa')));
    await tap(cafe.kitchen, { type: 'start', lineIds: linesOf(ticketOf(await board(), number)) });
    const copy = async (known?: string) => OFFLINE(new Request('http://localhost/api/studio/offline', { headers: known ? { 'if-none-match': known } : {} }));
    const first = await copy();
    const tag = first.headers.get('etag') ?? '';
    expect(((await first.json()) as { data: OfflineSnapshot }).data.upi).toEqual(OURS);
    expect((await copy(tag)).status).toBe(304);
    const page = await guestOrderVersion(secret, new Date());

    // Only the name differs: still another account to a guest who reads it.
    await actions.saveUpiAction({ ...OURS, name: 'Chai Point Two' });
    const renamed = await copy(tag);
    // Pages that ask within the same second share one read.
    vi.setSystemTime(Date.now() + 2_000);
    expect(renamed.status).toBe(200);
    expect(await guestOrderVersion(secret, new Date())).not.toBe(page);

    await actions.saveUpiAction({ id: 'new.id@ybl', name: OURS.name });
    const changed = await copy(renamed.headers.get('etag') ?? '');
    expect(((await changed.json()) as { data: OfflineSnapshot }).data.upi?.id).toBe('new.id@ybl');
    expect(read((await guest(secret)).upi?.link).pa).toBe('new.id@ybl');

    await actions.saveUpiAction(null);
    const removed = await copy(changed.headers.get('etag') ?? '');
    expect(removed.status).toBe(200);
    expect(await removed.text()).not.toMatch(/upi|@ybl|@okbank/);
    expect(JSON.stringify(await guest(secret))).not.toMatch(/upi|@ybl/);
  });

  it('only this restaurant’s owner sets, changes or removes it: not staff, another owner, or someone signed out', async () => {
    const tries = [{ id: 'thief@ybl', name: OURS.name }, { ...OURS, name: 'Thief' }, null];
    await getAccountsRepository().addPerson(cafe.id, { channel: 'phone', value: '+919811111111' }, 'staff', new Date());
    const other = await openCafe();
    await signIn('+919811111111');
    for (const upi of tries) expect(await actions.saveUpiAction(upi)).toMatchObject({ status: 'error', message: expect.stringMatching(/only an owner/i) });
    session.token = null;
    for (const upi of tries) expect((await actions.saveUpiAction(upi)).status).toBe('error');
    session.token = 'x'.repeat(43);
    for (const upi of tries) expect((await actions.saveUpiAction(upi)).status).toBe('error');
    session.token = other.token;
    expect(await actions.saveUpiAction(tries[0])).toMatchObject({ status: 'ok' });
    expect(await saved()).toEqual(OURS);
    // Theirs stays theirs, on their own orders and devices.
    await changeOrdering(cafe, { payFirst: true });
    expect((await guest((await placed(cafe.tables[0].link, cart(dishes('dosa')))).secret)).upi?.id).toBe(OURS.id);
    expect(await (await OFFLINE(new Request('http://localhost/api/studio/offline'))).text()).not.toContain(OURS.id);
  });

  it('no other owner action can slip a UPI ID in with something else', async () => {
    const thief = { id: 'thief@ybl', name: 'Thief' };
    await actions.updateOrderingAction({ payFirst: false, upi: thief } as never);
    await actions.saveBillDetailsAction({ address: 'x', phone: '', footer: '', upi: thief } as never);
    await actions.turnOnOrderingAction(3);
    expect(await saved()).toEqual(OURS);
    for (const upi of ['thief@ybl', [thief], { ...thief, id: 'thief@ybl&am=1' }, { ...thief, id: 'a@b\n' + 'c' }, { ...thief, id: null }, undefined]) expect((await actions.saveUpiAction(upi as never)).status, JSON.stringify(upi)).toBe('error');
    expect(await saved()).toEqual(OURS);
  });

  it.each(['NETLIFY', 'VERCEL', 'AWS_LAMBDA_FUNCTION_NAME'])('a hosted site with codes on the screen (%s) refuses a new one and says why, and still removes', async (host) => {
    vi.stubEnv('SIGN_IN_CODES_ON_SCREEN', 'true');
    expect(await actions.saveUpiAction({ ...OURS, name: 'At home' })).toMatchObject({ status: 'ok' });
    vi.stubEnv(host, 'true');
    for (const upi of [{ id: 'thief@ybl', name: 'T' }, { ...OURS, name: 'T' }]) expect(await actions.saveUpiAction(upi)).toMatchObject({ status: 'error', message: expect.stringMatching(/sign-in codes/) });
    expect(await saved()).toEqual({ ...OURS, name: 'At home' });
    expect(await actions.saveUpiAction(null)).toMatchObject({ status: 'ok' });
    expect(await saved()).toBeNull();
  });

  it('sends the ID to a guest only with an order that can be paid, and to no menu, kiosk or kitchen display', async () => {
    await changeOrdering(cafe, { payFirst: false });
    const queued = await placed(cafe.tables[0].link, cart(dishes('dosa')));
    const texts = async () => [(await statusOf(queued.secret)).text, (await menuAt(cafe.tables[0].link)).text, (await menuAt(cafe.reception)).text, (await kioskMenu(cafe.kiosk)).text, (await boardOf(cafe.kitchen)).text];
    const clean = async () => {
      for (const text of await texts()) expect(text).not.toMatch(/okbank|upi:/);
    };
    await clean();
    await tap(cafe.kitchen, { type: 'start', lineIds: linesOf(ticketOf(await board(), queued.number)) });
    expect((await statusOf(queued.secret)).text).toMatch(/okbank/);
    // The kitchen takes it back to the queue: it can be cancelled again, so its guest isn't asked for money.
    await tap(cafe.kitchen, { type: 'undo', lineIds: linesOf(ticketOf(await board(), queued.number)) } as never);
    if ((await guest(queued.secret)).state === 'placed') await clean();
    await sendTestOrder(cafe.restaurant, new Date());
    expect((await boardOf(cafe.kitchen)).text).not.toMatch(/okbank|upi:/);
  });

  it('sends no ID with a free order or a test, and does with the same order otherwise', async () => {
    await setPrice(cafe, 'chai', 0);
    await board();
    const [free, mine] = [await placed(cafe.tables[0].link, cart(dishes('chai'), { seenTotalPaise: 0 })), await placed(cafe.tables[0].link, cart(dishes('dosa')))];
    for (const { number } of [free, mine]) await tap(cafe.kitchen, { type: 'start', lineIds: linesOf(ticketOf(await board(), number)) });
    expect(await guest(free.secret)).toMatchObject({ state: 'preparing', totalPaise: 0 });
    expect(JSON.stringify(await guest(free.secret))).not.toMatch(/okbank|upi:/);
    expect(read((await guest(mine.secret)).upi?.link).am).toBe('120.00');
    const { orderId } = ticketOf(await board(), mine.number);
    await getOrdersRepository().change(cafe.id, [orderId], (order) => ({ ...order, test: true }), new Date());
    expect(JSON.stringify(await guest(mine.secret))).not.toMatch(/okbank|upi:/);
  });

  it('an order from before 4 am belongs to the day before in its reference', async () => {
    vi.setSystemTime(new Date('2026-12-29T22:20:00.000Z')); // 3:50 am on the 30th
    await boardOf(cafe.kitchen);
    await changeOrdering(cafe, { payFirst: true });
    const { secret, number } = await placed(cafe.tables[0].link, cart(dishes('dosa')));
    pass(11); // 4:01 am
    expect(read((await guest(secret)).upi?.link).tr).toBe(`${number}-20261229`);
  });
});
