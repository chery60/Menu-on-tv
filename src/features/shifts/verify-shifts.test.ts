import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { currentAccess, hasRestaurant } from '@/features/accounts/session';
import type { BillingActions } from '@/features/orders/billing-contract';
import type { CounterActions } from '@/features/orders/counter-contract';
import { getOrdersRepository } from '@/features/orders/orders-store';
import type { OrderingActions } from '@/features/orders/setup-contract';
import { boardOf, cart, dishes, MINUTE, openCafe, orderAt, pass, setClock, setPrice, START, tap, ticketOf, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, query, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import { generateToken } from '@/features/screens/tokens';
import type { CountShift, Drawer, EndShift, MoveCash, ShiftActions, ShiftResult } from './contract';
import { loadDrawer, loadOpenShift, loadShift, loadShifts } from './studio';

/**
 * QA's checks of shifts and the cash in the drawer (MT-118, slice 5), through the actions and what the pages load, on both
 * kinds of storage. The numbers are the PRD's; every sum is worked out by hand from what was tapped. A dosa is ₹120, a
 * biryani ₹250, a kebab ₹220, a lassi ₹70, an idli ₹60 and here a chai ₹50. The day starts at 1 pm on 29 December 2026.
 */

const { session } = vi.hoisted(() => ({ session: { token: null as string | null } }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: () => undefined }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '198.51.100.7', host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined, after: () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

const orders: OrderingActions & CounterActions & BillingActions = await import('@/app/studio/orders/actions');
const shifts: ShiftActions = await import('@/app/studio/bills/shifts/actions');
const { POST } = await import('@/app/api/studio/offline/route');

type Method = 'cash' | 'upi' | 'card';
type Ways = Partial<Record<Method, number>>;
const CLEAR: CountShift['onDevice'] = { waiting: 0, needsLook: { sales: 0, cashPaise: 0 } };
const HOUR = 60 * MINUTE;
const ASHA = '9811111111';
const RAVI = '9822222222';
/** Whose phone a name shows, since neither has a name yet. */
const whose = (by: unknown): string | null => {
  const text = JSON.stringify(by ?? null).replace(/\s/g, '');
  return text.includes(ASHA) ? 'Asha' : text.includes(RAVI) ? 'Ravi' : null;
};

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('a shift and the cash in the drawer, on %s', (store) => {
  let cafe: Cafe;
  let owner: string;
  let asha: string;
  let ravi: string;
  let said: string[];

  const signIn = async (value: string): Promise<string> => {
    const accounts = getAccountsRepository();
    const started = await accounts.startSignIn({ channel: 'phone', value }, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, new Date());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    return verified.token;
  };
  const join = async (value: string): Promise<string> => {
    await getAccountsRepository().addPerson(cafe.id, { channel: 'phone', value }, 'staff', new Date());
    return signIn(value);
  };
  const as = async <T>(token: string | null, run: () => Promise<T>): Promise<T> => {
    const before = session.token;
    session.token = token;
    try {
      return await run();
    } finally {
      session.token = before;
    }
  };
  const access = async () => {
    const found = await currentAccess();
    if (!hasRestaurant(found)) throw new Error('Nobody is signed in.');
    return found;
  };
  const drawer = async (): Promise<Drawer> => (await loadDrawer(await access(), new Date())).drawer;
  const shiftId = async (): Promise<string> => {
    const now = await drawer();
    if (now.status === 'none') throw new Error('No shift is open.');
    return now.shiftId;
  };
  const result = async (): Promise<ShiftResult> => {
    const now = await drawer();
    const found = now.status === 'counted' ? now.result : now.status === 'none' ? now.last : null;
    if (!found) throw new Error(`No result to see: ${now.status}`);
    return found;
  };

  const must = async (saving: Promise<{ status: string; message?: string }>): Promise<void> => {
    const reply = await saving;
    if (reply.status !== 'ok') throw new Error(`Refused: ${reply.message}`);
  };
  const start = (cashPaise: number) => shifts.startShiftAction({ key: generateToken(), cashPaise });
  const move = async (kind: MoveCash['kind'], paise: number, reason: string) => shifts.moveCashAction({ key: generateToken(), shiftId: await shiftId(), kind, paise, reason });
  const count = async (countedPaise: number, change: Partial<CountShift> = {}) => shifts.countShiftAction({ key: generateToken(), shiftId: await shiftId(), countedPaise, onDevice: CLEAR, ...change });
  const finish = async (staysPaise: number, change: Partial<EndShift> = {}) => shifts.endShiftAction({ key: generateToken(), shiftId: await shiftId(), count: 1, staysPaise, why: '', ...change });

  const take = async (...wanted: string[]) => {
    pass(1);
    const input = cart(dishes(...wanted), { service: 'takeaway' });
    // The harness's chai is ₹30.
    const more = wanted.filter((name) => name === 'chai').length * 2_000;
    const { sent, message } = await orders.placeCounterOrderAction({ ...input, seenTotalPaise: input.seenTotalPaise + more });
    if (!sent) throw new Error(`Not taken: ${message}`);
    return sent;
  };
  const pay = async ({ orderId }: { readonly orderId: string }, seenTotalPaise: number, ways: Ways, discount: object | null = null): Promise<void> => {
    pass(1);
    const payments = Object.entries(ways).map(([method, paise]) => ({ method: method as Method, paise }));
    await must(orders.takePaymentAction({ key: generateToken(), orderIds: [orderId], leftOutIds: [], seenTotalPaise, discount, payments } as never));
  };
  /** One order, taken and paid for. */
  const sell = async (wanted: readonly string[], ways: Ways) => {
    const order = await take(...wanted);
    await pay(order, Object.values(ways).reduce((sum, paise) => sum + paise, 0), ways);
    return order;
  };
  const giveBack = async (orderId: string, amountPaise: number, method: Method): Promise<void> => {
    pass(1);
    await must(orders.moveOrderAction({ type: 'refunded', orderId, amountPaise, method, key: generateToken() } as never));
  };
  const cancel = async (orderId: string): Promise<void> => {
    pass(1);
    await must(orders.moveOrderAction({ type: 'cancel', orderId, reason: 'Guest left' } as never));
  };
  /** A takeaway paid for on a device without internet at `at`, sent now. */
  const sendCut = async (ref: number, paise: number, at: number, method: Method = 'cash') => {
    const line = { itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', quantity: 1, note: '', paise };
    const secret = generateToken();
    const base = { at: new Date(at).toISOString(), told: true };
    for (const sale of [
      { ...base, kind: 'order', secret, ref: `KTP-${ref}1`, service: 'takeaway', table: null, pickupName: '', lines: [line], totalPaise: paise },
      { ...base, kind: 'payment', key: generateToken(), ref: `KTP-${ref}2`, orders: [{ secret }], seenTotalPaise: paise, discount: null, payments: [{ method, paise }] },
    ]) {
      const reply = await POST(new Request('http://localhost:3000/api/studio/offline', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ version: 1, restaurantId: cafe.id, sentAt: new Date().toISOString(), sale }) }));
      if (reply.status !== 200) throw new Error(`Not recorded: ${await reply.text()}`);
    }
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    said = [];
    for (const level of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...words: unknown[]) => void said.push(words.map((word) => (word instanceof Error ? word.stack : JSON.stringify(word))).join(' ')));
    await openStorage(store);
    cafe = await openCafe();
    await setPrice(cafe, 'chai', 5_000);
    owner = cafe.token;
    asha = await join(`+91${ASHA}`);
    ravi = await join(`+91${RAVI}`);
    session.token = owner;
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** The PRD's day: ₹500 to start, ₹300 cash, ₹200 UPI, ₹50 cash given back and ₹100 taken out leaves ₹650. */
  const theDay = async (): Promise<void> => {
    await must(start(50_000));
    const lunch = await sell(['biryani', 'chai'], { cash: 30_000 });
    await sell(['dosa', 'dosa', 'idli'], { upi: 30_000 });
    const chai = ticketOf((await boardOf(cafe.kitchen)).data, lunch.number).lines.find(({ name }) => name === 'Chai');
    await tap(cafe.kitchen, { type: 'unavailable', lineId: chai?.id ?? '' });
    await giveBack(lunch.orderId, 5_000, 'cash');
    pass(1);
    await must(move('out', 10_000, 'Paid for milk'));
    pass(1);
  };

  describe('the PRD’s day (11)', () => {
    it('comes to ₹650, and ₹640 counted is ₹10 short', async () => {
      await theDay();
      await must(count(64_000));
      expect(await result()).toMatchObject({ startPaise: 50_000, takenPaise: 30_000, givenBackPaise: 5_000, putIn: [], takenOut: [{ paise: 10_000, reason: 'Paid for milk' }], expectedPaise: 65_000, countedPaise: 64_000, latePaise: 0, needsLook: null, staysPaise: null });
      await must(finish(20_000, { why: 'Gave too much change' }));
      expect(await drawer()).toMatchObject({ status: 'none', leftPaise: 20_000, cashSince: false, last: { expectedPaise: 65_000, countedPaise: 64_000, staysPaise: 20_000 } });
    });

    it('says nothing before the count that tells the takings, to anyone, on any page or in any answer', async () => {
      await must(start(50_000));
      const look = () =>
        Promise.all(
          [owner, asha, ravi].map(async (token) => {
            const who = await getAccountsRepository().access(token, new Date());
            if (!hasRestaurant(who)) throw new Error('Nobody is signed in.');
            const { drawer: now } = await loadDrawer(who, new Date());
            return [now, await loadShifts(who, null), await loadShift(who, now.status === 'none' ? '' : now.shiftId), await loadOpenShift(who.restaurant, new Date())];
          }),
        );
      const quiet = JSON.stringify(await look());
      expect(quiet).toContain('"open"');
      // ₹837 in cash that nothing here may give away.
      const order = await take('biryani', 'biryani', 'biryani', 'dosa');
      await pay(order, 87_000, { cash: 83_700, upi: 3_300 });
      expect(JSON.stringify(await look())).toBe(quiet);
      await must(move('in', 2_500, 'Change from the bank'));
      const refused = [await start(100), await count(1, { onDevice: { ...CLEAR, waiting: 1 } }), await count(1, { again: { why: '' } }), await finish(100), await count(-5), await move('out', 0, 'x')];
      expect(refused.map(({ status }) => status)).toEqual(Array.from({ length: 6 }, () => 'error'));
      expect(JSON.stringify(refused)).not.toMatch(/837|1,?337|1,?362|expected|short/i);
      expect(JSON.stringify(await look())).not.toMatch(/"expected|"taken|cashBy/);
      expect((await drawer()).status).toBe('open');
    });

    it('cash put in counts, UPI and card don’t, and a refund by UPI doesn’t', async () => {
      await must(start(0));
      const order = await sell(['kebab'], { card: 10_000, upi: 12_000 });
      await must(move('in', 7_500, 'Change from the bank'));
      await cancel(order.orderId);
      await giveBack(order.orderId, 22_000, 'upi');
      pass(1);
      await must(count(7_500));
      expect(await result()).toMatchObject({ takenPaise: 0, givenBackPaise: 0, expectedPaise: 7_500, countedPaise: 7_500, putIn: [{ paise: 7_500, reason: 'Change from the bank' }] });
      expect((await loadShift(await access(), (await result()).shiftId))?.record).toMatchObject({ upiPaise: expect.any(Number), cardPaise: 10_000, refunds: [{ paise: 22_000, method: 'upi' }], cancellations: [{ orderNumber: order.number }], cashBy: [] });
    });

    it('money given back for a sale from before the shift comes out of this drawer', async () => {
      const order = await sell(['dosa'], { cash: 12_000 });
      pass(1);
      await must(start(50_000));
      await cancel(order.orderId);
      await giveBack(order.orderId, 12_000, 'cash');
      pass(1);
      await must(count(38_000));
      expect(await result()).toMatchObject({ takenPaise: 0, givenBackPaise: 12_000, expectedPaise: 38_000 });
    });

    it('can come to less than nothing, and says so', async () => {
      await must(start(1_000));
      await must(move('out', 6_000, 'Gas'));
      await must(count(0));
      expect(await result()).toMatchObject({ expectedPaise: -5_000, countedPaise: 0 });
    });
  });

  describe('“Count again”', () => {
    it('once, both counts and both notes are kept, and the last is the result', async () => {
      await must(start(50_000));
      await sell(['dosa'], { cash: 12_000 });
      pass(1);
      await must(count(26_000));
      expect(await drawer()).toMatchObject({ status: 'counted', count: 1, canCountAgain: true, countedPaise: 26_000 });
      pass(2);
      expect((await count(62_000)).status).toBe('error');
      await must(count(61_000, { again: { why: 'I read a 6 as a 2' } }));
      expect(await drawer()).toMatchObject({ status: 'counted', count: 2, canCountAgain: false });
      expect((await count(62_000, { again: { why: '' } })).status).toBe('error');
      const id = await shiftId();
      await must(finish(10_000, { count: 2, why: 'Change for a ₹500' }));
      const page = await loadShift(await access(), id);
      expect(page?.record?.counts).toMatchObject([{ expectedPaise: 62_000, countedPaise: 26_000, why: 'I read a 6 as a 2' }, { expectedPaise: 62_000, countedPaise: 61_000, why: 'Change for a ₹500' }]);
      expect(page?.result).toMatchObject({ expectedPaise: 62_000, countedPaise: 61_000, staysPaise: 10_000 });
    });

    it('cash taken between the two counts is in the second', async () => {
      await must(start(0));
      await must(count(100));
      await sell(['dosa'], { cash: 12_000 });
      pass(1);
      await must(count(12_000, { again: { why: '' } }));
      expect(await result()).toMatchObject({ expectedPaise: 12_000, countedPaise: 12_000, latePaise: 0 });
    });

    it('a note of 120 letters fits, 121 doesn’t, and none is kept when it matched', async () => {
      await must(start(50_000));
      await must(count(49_000));
      expect((await finish(0, { why: 'a'.repeat(121) })).status).toBe('error');
      expect((await drawer()).status).toBe('counted');
      const id = await shiftId();
      await must(finish(0, { why: 'क'.repeat(120) }));
      expect((await loadShift(await access(), id))?.record?.counts[0].why).toBe('क'.repeat(120));
      pass(1);
      await must(start(0));
      await must(count(0));
      const even = await shiftId();
      await must(finish(0, { why: 'nothing to say' }));
      expect((await loadShift(await access(), even))?.record?.counts[0].why).toBeNull();
    });
  });

  it('cash taken by others and by the kitchen’s display is in it, under each one’s name (12)', async () => {
    await must(start(10_000));
    await as(asha, () => sell(['biryani'], { cash: 25_000 }));
    await as(ravi, () => sell(['dosa'], { cash: 12_000 }));
    pass(1);
    await boardOf(cafe.kitchen);
    const guest = await orderAt(cafe.tables[0].link, cart(dishes('lassi')));
    expect(guest.status).toBe(201);
    const seen = ticketOf((await boardOf(cafe.kitchen)).data, guest.data.number);
    pass(1);
    expect((await tap(cafe.kitchen, { type: 'paid', orderId: seen.orderId, amountPaise: 7_000, method: 'cash' })).status).toBe(200);
    pass(1);
    await must(count(54_000));
    expect(await result()).toMatchObject({ takenPaise: 44_000, expectedPaise: 54_000 });
    const record = (await loadShift(await access(), (await result()).shiftId))?.record;
    const takings = record?.cashBy.map(({ by, takenPaise }) => [by?.kind === 'display' ? by.name : whose(by), takenPaise]).toSorted((a, b) => Number(b[1]) - Number(a[1]));
    expect(takings).toEqual([['Asha', 25_000], ['Ravi', 12_000], ['Pass', 7_000]]);
  });

  describe('without a shift (13)', () => {
    it('a payment works, and the next start says cash came in, not how much', async () => {
      expect(await drawer()).toEqual({ status: 'none', leftPaise: null, cashSince: false, last: null });
      await sell(['dosa'], { cash: 12_000 });
      expect(await drawer()).toEqual({ status: 'none', leftPaise: null, cashSince: true, last: null });
      pass(1);
      await must(start(12_000));
      pass(1);
      await must(count(12_000));
      expect(await result()).toMatchObject({ takenPaise: 0, expectedPaise: 12_000 });
    });

    it('UPI alone isn’t cash, and cash after a count is said at the next start', async () => {
      await sell(['dosa'], { upi: 12_000 });
      expect(await drawer()).toMatchObject({ cashSince: false });
      await must(start(0));
      await must(count(0));
      await sell(['dosa'], { cash: 12_000 });
      expect(await drawer()).toMatchObject({ status: 'counted', cashSince: true, result: { expectedPaise: 0, latePaise: 0 } });
      await must(finish(0));
      expect(await drawer()).toMatchObject({ status: 'none', cashSince: true });
    });

    it('a shift nobody finished doesn’t stop the next one', async () => {
      await must(start(0));
      await must(count(500));
      pass(1);
      await must(as(ravi, () => start(900)));
      expect(await drawer()).toMatchObject({ status: 'open', startPaise: 900 });
      expect((await loadShifts(await access(), null))?.shifts).toHaveLength(2);
    });

    it('two can’t be open at once', async () => {
      await must(start(100));
      expect(await as(ravi, () => start(200))).toMatchObject({ status: 'error', isStale: true });
      expect(await drawer()).toMatchObject({ status: 'open', startPaise: 100 });
    });

    it('selling, paying and giving back go on while shifts can’t be read or saved', async () => {
      await must(start(0));
      const file = process.env.SHIFTS_DATA_FILE;
      if (store === 'Postgres') for (const table of ['shifts', 'shift_entries']) await query(`ALTER TABLE ${table} RENAME TO ${table}_away`);
      else process.env.SHIFTS_DATA_FILE = '/dev/null/not-here.json';
      try {
        const order = await sell(['dosa'], { cash: 12_000 });
        await cancel(order.orderId);
        await giveBack(order.orderId, 12_000, 'cash');
        expect(await loadOpenShift(cafe.restaurant, new Date())).toBeNull();
        const refused = await start(4_242);
        expect(refused).toMatchObject({ status: 'error', message: expect.any(String) });
        expect(refused.message).not.toMatch(/relation|ENO|null/i);
      } finally {
        if (store === 'Postgres') for (const table of ['shifts', 'shift_entries']) await query(`ALTER TABLE ${table}_away RENAME TO ${table}`);
        else process.env.SHIFTS_DATA_FILE = file;
      }
      pass(1);
      await must(count(0));
      expect(await result()).toMatchObject({ takenPaise: 12_000, givenBackPaise: 12_000, expectedPaise: 0 });
    });
  });

  describe('a sale that isn’t here yet (17)', () => {
    it('one waiting on this device refuses the count, with the reason and no figure', async () => {
      await must(start(0));
      await sell(['dosa'], { cash: 12_000 });
      const refused = await count(12_000, { onDevice: { waiting: 2, needsLook: { sales: 1, cashPaise: 9_900 } } });
      expect(refused).toMatchObject({ status: 'error', message: expect.stringMatching(/device|waiting|sent/i) });
      expect(refused.message).not.toMatch(/120|99/);
      expect(await drawer()).toMatchObject({ status: 'open' });
    });

    it('cash from another device that comes after the count is told beside it, and changes nothing else', async () => {
      await must(start(50_000));
      const cut = Date.now() + 5 * MINUTE;
      await sell(['biryani'], { cash: 25_000 });
      pass(10);
      await must(count(74_000));
      const id = await shiftId();
      const before = await result();
      await must(finish(74_000, { why: 'No idea' }));
      pass(5);
      await must(start(74_000));
      pass(5);
      await sendCut(1, 12_000, cut);
      await sendCut(2, 7_000, cut + 1_000, 'upi');
      const page = await loadShift(await access(), id);
      expect(page?.result).toEqual({ ...before, staysPaise: 74_000, latePaise: 12_000 });
      expect(page?.record).toMatchObject({ upiPaise: 0, counts: [{ expectedPaise: 75_000, countedPaise: 74_000, why: 'No idea' }] });
      expect((await loadShifts(await access(), null))?.shifts[1].counted).toMatchObject({ expectedPaise: 75_000, countedPaise: 74_000, latePaise: 12_000 });
      // It isn't in the shift that is open when it arrives.
      pass(1);
      await must(count(74_000));
      expect(await result()).toMatchObject({ takenPaise: 0, expectedPaise: 74_000, latePaise: 0 });
    });

    it('one made and sent in the same shift is in the count', async () => {
      await must(start(0));
      const cut = Date.now() + MINUTE;
      pass(30);
      await sendCut(3, 12_000, cut);
      await must(count(12_000));
      expect(await result()).toMatchObject({ takenPaise: 12_000, expectedPaise: 12_000, latePaise: 0 });
    });

    it('one that needs a look doesn’t refuse it: the count keeps what the device said, as a note only', async () => {
      await must(start(50_000));
      const cut = Date.now() + MINUTE;
      pass(10);
      await must(count(50_000, { onDevice: { waiting: 0, needsLook: { sales: 2, cashPaise: 23_400 } } }));
      expect(await result()).toMatchObject({ takenPaise: 0, expectedPaise: 50_000, countedPaise: 50_000, latePaise: 0, needsLook: { sales: 2, cashPaise: 23_400 } });
      await must(finish(0));
      // An owner sorts it out later: both are told.
      await sendCut(4, 12_000, cut);
      expect(await result()).toMatchObject({ expectedPaise: 50_000, countedPaise: 50_000, latePaise: 12_000, needsLook: { sales: 2, cashPaise: 23_400 } });
    });

    it('the second count keeps its own, and the result shows the last', async () => {
      await must(start(0));
      await must(count(100, { onDevice: { waiting: 0, needsLook: { sales: 1, cashPaise: 5_000 } } }));
      expect((await result()).needsLook).toEqual({ sales: 1, cashPaise: 5_000 });
      await must(count(200, { again: { why: '' } }));
      expect(await result()).toMatchObject({ countedPaise: 200, expectedPaise: 0, needsLook: null });
    });
  });

  describe('at the same moment, and twice (18)', () => {
    it('two count at once: one is kept, and the other is told', async () => {
      await must(start(0));
      const id = await shiftId();
      const replies = await Promise.all([10_000, 20_000].map((countedPaise) => shifts.countShiftAction({ key: generateToken(), shiftId: id, countedPaise, onDevice: CLEAR })));
      expect(replies.map(({ status }) => status).toSorted()).toEqual(['error', 'ok']);
      expect(replies.find(({ status }) => status === 'error')).toMatchObject({ isStale: true, message: expect.any(String) });
      const counts = (await loadShift(await access(), id))?.record?.counts;
      expect(counts?.map(({ countedPaise }) => countedPaise)).toEqual([replies[0].status === 'ok' ? 10_000 : 20_000]);
    });

    it('two start at once, two count again at once and two end it at once: one each', async () => {
      const both = async (run: () => Promise<{ status: string }>): Promise<void> => expect((await Promise.all([run(), run()])).map(({ status }) => status).toSorted()).toEqual(['error', 'ok']);
      await both(() => start(100));
      await must(count(100));
      const id = await shiftId();
      await both(() => shifts.countShiftAction({ key: generateToken(), shiftId: id, countedPaise: 300, onDevice: CLEAR, again: { why: '' } }));
      await both(() => shifts.endShiftAction({ key: generateToken(), shiftId: id, count: 2, staysPaise: 50, why: '' }));
      expect((await loadShifts(await access(), null))?.shifts).toHaveLength(1);
      expect((await loadShift(await access(), id))?.record?.counts).toHaveLength(2);
    });

    it('the same tap sent again, also at once, is recorded once', async () => {
      const twice = async (run: () => Promise<{ status: string; message?: string }>): Promise<void> => {
        await Promise.all([must(run()), must(run())]);
        await must(run());
      };
      const began = { key: generateToken(), cashPaise: 50_000 };
      await twice(() => shifts.startShiftAction(began));
      const id = await shiftId();
      const milk: MoveCash = { key: generateToken(), shiftId: id, kind: 'out', paise: 10_000, reason: 'Milk' };
      await twice(() => shifts.moveCashAction(milk));
      const counted: CountShift = { key: generateToken(), shiftId: id, countedPaise: 40_000, onDevice: CLEAR };
      await twice(() => shifts.countShiftAction(counted));
      const ended: EndShift = { key: generateToken(), shiftId: id, count: 1, staysPaise: 0, why: '' };
      await twice(() => shifts.endShiftAction(ended));
      expect(await result()).toMatchObject({ takenOut: [{ paise: 10_000 }], expectedPaise: 40_000, countedPaise: 40_000 });
      expect((await loadShifts(await access(), null))?.shifts).toHaveLength(1);
      // A late copy of the first tap doesn't start another shift, and the same key with another amount isn't taken for it.
      await must(shifts.startShiftAction(began));
      expect((await drawer()).status).toBe('none');
      expect((await shifts.startShiftAction({ ...began, cashPaise: 1 })).status).toBe('error');
    });

    it('a payment and a count at once: the cash is in the count or after it, never lost', async () => {
      await must(start(0));
      const order = await take('dosa');
      const id = await shiftId();
      await Promise.all([pay(order, 12_000, { cash: 12_000 }), must(shifts.countShiftAction({ key: generateToken(), shiftId: id, countedPaise: 0, onDevice: CLEAR }))]);
      pass(1);
      const now = await drawer();
      if (now.status !== 'counted' || !now.result) throw new Error(now.status);
      expect(now.result.takenPaise + now.result.latePaise + (now.cashSince ? 12_000 : 0)).toBe(12_000);
    });
  });

  describe('who sees what', () => {
    it('staff run a shift and see what their own came to, without names; not anyone else’s, and no list', async () => {
      session.token = asha;
      await must(start(50_000));
      await as(ravi, () => sell(['dosa'], { cash: 12_000 }));
      await must(move('out', 1_000, 'Ice'));
      expect(JSON.stringify(await drawer())).not.toMatch(/"by"|startedBy/);
      pass(1);
      await must(count(61_000));
      const mine = await drawer();
      expect(mine).toMatchObject({ status: 'counted', result: { expectedPaise: 61_000 } });
      const id = await shiftId();
      const page = await loadShift(await access(), id);
      expect(page?.result.expectedPaise).toBe(61_000);
      expect(page?.record).toBeUndefined();
      expect(JSON.stringify([mine, page])).not.toMatch(/"by"|startedBy|cashBy|discounts/);
      expect(whose([mine, page])).toBeNull();
      expect(await loadShifts(await access(), null)).toBeNull();
      expect((await loadDrawer(await access(), new Date())).seesAll).toBe(false);

      session.token = ravi;
      const theirs = await drawer();
      expect(theirs).toMatchObject({ status: 'counted', countedPaise: 61_000, result: null });
      expect(JSON.stringify(theirs)).not.toMatch(/expected|taken/i);
      expect(await loadShift(await access(), id)).toBeNull();
      await must(finish(5_000));

      session.token = owner;
      expect(await drawer()).toMatchObject({ status: 'none', leftPaise: 5_000, last: { expectedPaise: 61_000 } });
      const record = (await loadShift(await access(), id))?.record;
      expect([whose(record?.startedBy), whose(record?.counts[0].by), whose(record?.endedBy)]).toEqual(['Asha', 'Asha', 'Ravi']);
    });

    it('the owner sees each discount, refund and cancellation, with its amount and name', async () => {
      await must(start(0));
      await pay(await take('biryani'), 25_000, { cash: 22_500 }, { kind: 'percent', value: 10, reason: 'Regular' });
      const gone = await as(asha, () => sell(['dosa'], { cash: 12_000 }));
      await as(asha, () => cancel(gone.orderId));
      await as(ravi, () => giveBack(gone.orderId, 12_000, 'cash'));
      const unpaid = await take('kebab');
      await as(ravi, () => cancel(unpaid.orderId));
      pass(1);
      await must(count(22_500));
      const record = (await loadShift(await access(), (await result()).shiftId))?.record;
      expect(record?.discounts).toMatchObject([{ paise: 2_500, reason: 'Regular', by: { kind: 'person' } }]);
      expect(record?.refunds.map(({ paise, method, by }) => [paise, method, whose(by)])).toEqual([[12_000, 'cash', 'Ravi']]);
      expect(record?.cancellations.map(({ orderNumber, paise, by }) => [orderNumber, paise, whose(by)]).toSorted()).toEqual([[gone.number, 12_000, 'Asha'], [unpaid.number, 22_000, 'Ravi']].toSorted());
      expect(await result()).toMatchObject({ takenPaise: 34_500, givenBackPaise: 12_000, expectedPaise: 22_500 });
    });

    it('nobody signed in and another restaurant get nothing, and change nothing', async () => {
      await must(start(50_000));
      const id = await shiftId();
      const on = [
        () => shifts.moveCashAction({ key: generateToken(), shiftId: id, kind: 'out', paise: 500, reason: 'x' }),
        () => shifts.countShiftAction({ key: generateToken(), shiftId: id, countedPaise: 1, onDevice: CLEAR }),
        () => shifts.endShiftAction({ key: generateToken(), shiftId: id, count: 1, staysPaise: 1, why: '' }),
      ];
      session.token = null;
      for (const run of [() => start(1), ...on]) expect((await run()).status).toBe('error');
      const other = await openCafe();
      session.token = other.token;
      for (const run of on) expect((await run()).status).toBe('error');
      await must(start(1));
      for (const run of on) expect((await run()).status).toBe('error');
      expect(await loadShift(await access(), id)).toBeNull();
      expect((await loadShifts(await access(), null))?.shifts.map(({ shiftId: one }) => one)).not.toContain(id);
      await sell(['dosa'], { cash: 12_000 });
      session.token = owner;
      expect(await drawer()).toMatchObject({ status: 'open', shiftId: id, moves: [] });
      await must(count(50_000));
      expect(await result()).toMatchObject({ takenPaise: 0, expectedPaise: 50_000 });
    });

    it('nothing about it is logged with a name, a number or an amount', async () => {
      await theDay();
      await must(count(64_000));
      await must(finish(12_345, { why: 'Paid Suresh' }));
      expect(whose(said)).toBeNull();
      expect(said.join('\n')).not.toMatch(/Suresh|milk|12345|64000|65000/i);
    });
  });

  it('runs past 4 am, keeps both days’ cash, and is long after 16 hours', async () => {
    const evening = START + 7 * HOUR;
    setClock(evening);
    await must(start(10_000));
    await sell(['dosa'], { cash: 12_000 });
    setClock(evening + 16 * HOUR);
    expect(await loadOpenShift(cafe.restaurant, new Date())).toMatchObject({ isLong: false });
    pass(1);
    expect(await loadOpenShift(cafe.restaurant, new Date())).toMatchObject({ isLong: true });
    expect(await drawer()).toMatchObject({ status: 'open', isLong: true });
    await boardOf(cafe.kitchen);
    await sell(['lassi'], { cash: 7_000 });
    pass(1);
    await must(count(29_000));
    expect(await result()).toMatchObject({ takenPaise: 19_000, expectedPaise: 29_000 });
    expect(await loadOpenShift(cafe.restaurant, new Date())).toBeNull();
    const days = await Promise.all(['2026-12-29', '2026-12-30'].map((day) => getOrdersRepository().billDay(cafe.id, day)));
    expect(days.map(({ bills }) => bills.length)).toEqual([1, 1]);
  });

  it('refuses amounts and reasons that aren’t, and cash moves on a shift that was counted', async () => {
    for (const cashPaise of [-1, 0.5, Number.NaN, 1e15, '500', null]) expect((await start(cashPaise as number)).status).toBe('error');
    expect((await drawer()).status).toBe('none');
    await must(start(0));
    for (const [paise, reason] of [[0, 'Milk'], [-100, 'Milk'], [100, '   '], [100, 'x'.repeat(61)]] as const) expect((await move('out', paise, reason)).status).toBe('error');
    expect(await drawer()).toMatchObject({ moves: [] });
    const id = await shiftId();
    await must(count(0));
    expect(await shifts.moveCashAction({ key: generateToken(), shiftId: id, kind: 'out', paise: 100, reason: 'Late' })).toMatchObject({ status: 'error', isStale: true });
    expect(await result()).toMatchObject({ takenOut: [], expectedPaise: 0 });
  });

  describe('starting over a shift from an earlier day that nobody counted', () => {
    /** 4 am on the 30th, when the ordering day turns over. The shifts here start at 8 pm on the 29th. */
    const FOUR = Date.parse('2026-12-29T22:30:00.000Z');
    const over = (id: string, cashPaise = 5_000, key = generateToken()) => shifts.startShiftAction({ key, cashPaise, over: id });
    const rows = async () => (await as(owner, async () => loadShifts(await access(), null)))?.shifts.map(({ shiftId: id, isOver, counted }) => [id, isOver, counted?.countedPaise ?? null]);
    const lastNight = async (): Promise<string> => {
      setClock(START + 7 * HOUR);
      await must(as(asha, () => start(10_000)));
      await sell(['dosa'], { cash: 12_000 });
      return shiftId();
    };

    it('works from 4 am and not a moment before, and only when it is named', async () => {
      const id = await lastNight();
      setClock(FOUR - 1);
      expect(await drawer()).toMatchObject({ status: 'open', isFromBefore: false });
      expect(await over(id)).toMatchObject({ status: 'error', isStale: true });
      setClock(FOUR);
      expect(await drawer()).toMatchObject({ status: 'open', isFromBefore: true });
      expect(await start(5_000)).toMatchObject({ status: 'error', isStale: true });
      for (const wrong of ['nobody', '', 'x'.repeat(65)]) expect((await over(wrong)).status).toBe('error');
      expect(await rows()).toEqual([[id, false, null]]);
      await must(over(id));
      expect(await drawer()).toMatchObject({ status: 'open', startPaise: 5_000, isFromBefore: false });
    });

    it('never passes over one from today, however long it has been open or who asks', async () => {
      setClock(FOUR);
      await must(start(100));
      const id = await shiftId();
      for (const hours of [0, 12, 17, 23.99]) {
        setClock(FOUR + hours * HOUR);
        for (const token of [owner, asha]) expect(await as(token, () => over(id))).toMatchObject({ status: 'error', isStale: true });
      }
      expect(await rows()).toEqual([[id, false, null]]);
    });

    it('stays in the owner’s list as never counted, for good, with no figure and nothing added to it', async () => {
      const id = await lastNight();
      setClock(FOUR + HOUR);
      await must(as(ravi, () => over(id)));
      const next = await shiftId();
      const refused = [
        await shifts.countShiftAction({ key: generateToken(), shiftId: id, countedPaise: 22_000, onDevice: CLEAR }),
        await shifts.moveCashAction({ key: generateToken(), shiftId: id, kind: 'out', paise: 100, reason: 'Milk' }),
        await shifts.endShiftAction({ key: generateToken(), shiftId: id, count: 1, staysPaise: 0, why: '' }),
        await over(id),
      ];
      expect(refused.map(({ status, isStale }) => [status, isStale])).toEqual(Array.from({ length: 4 }, () => ['error', true]));
      expect(await rows()).toEqual([[next, false, null], [id, true, null]]);
      expect(await loadShift(await access(), id)).toBeNull();
      // Its cash isn't in the new shift, and the list doesn't say what it was.
      pass(1);
      await must(count(5_000));
      expect(await result()).toMatchObject({ startPaise: 5_000, takenPaise: 0, expectedPaise: 5_000, latePaise: 0 });
      await must(finish(5_000));
      setClock(FOUR + 20 * 24 * HOUR);
      expect(await rows()).toEqual([[next, false, 5_000], [id, true, null]]);
      const list = await as(owner, async () => loadShifts(await access(), null));
      expect(whose(list?.shifts[1].startedBy)).toBe('Asha');
      expect(whose(list?.shifts[0].startedBy)).toBe('Ravi');
    });

    it('is refused for one that was counted, even once: a count is never passed over as if there were none', async () => {
      const id = await lastNight();
      setClock(FOUR + HOUR);
      await must(count(21_000));
      expect(await over(id)).toMatchObject({ status: 'error', isStale: true });
      expect(await drawer()).toMatchObject({ status: 'counted', result: { expectedPaise: 22_000, countedPaise: 21_000 } });
      await must(start(0));
      expect((await rows())?.[1]).toEqual([id, true, 21_000]);
    });

    it('at the same moment as its count: the count is kept and the start refused, or the other way round and the one counting is told', async () => {
      for (let day = 0; day < 6; day += 1) {
        setClock(START + 7 * HOUR + day * 24 * HOUR);
        await must(start(0));
        const id = await shiftId();
        setClock(FOUR + HOUR + day * 24 * HOUR);
        const counting = () => shifts.countShiftAction({ key: generateToken(), shiftId: id, countedPaise: 700, onDevice: CLEAR });
        const both = day % 2 ? await Promise.all([counting(), over(id)]) : (await Promise.all([over(id), counting()])).toReversed();
        const [counted, started] = both.map(({ status }) => status === 'ok');
        expect(counted).toBe(!started);
        expect(both.find(({ status }) => status === 'error')).toMatchObject({ isStale: true, message: expect.any(String) });
        expect((await rows())?.find(([one]) => one === id)).toEqual([id, started, counted ? 700 : null]);
        if (started) await must(count(5_000));
      }
    });

    it('sent twice or by two people at once starts one, and another restaurant’s can’t be named', async () => {
      const id = await lastNight();
      setClock(FOUR + HOUR);
      const other = await openCafe();
      await as(other.token, async () => {
        expect((await over(id)).status).toBe('error');
        expect((await drawer()).status).toBe('none');
      });
      const key = generateToken();
      const replies = await Promise.all([over(id, 5_000, key), over(id, 5_000, key), as(ravi, () => over(id, 7_000))]);
      expect(replies.filter(({ status }) => status === 'error').length).toBeGreaterThan(0);
      expect(await rows()).toHaveLength(2);
      expect((await rows())?.[1]).toEqual([id, true, null]);
    });
  });

  if (store === 'Postgres') {
    it('nothing recorded can be changed or taken away', async () => {
      await must(start(100));
      await must(count(100));
      for (const statement of ['UPDATE shifts SET start_paise = 1', 'DELETE FROM shift_entries', 'TRUNCATE shift_entries', 'DELETE FROM shifts']) await expect(query(statement)).rejects.toThrow();
      expect(await result()).toMatchObject({ startPaise: 100, countedPaise: 100 });
    });
  }
});
