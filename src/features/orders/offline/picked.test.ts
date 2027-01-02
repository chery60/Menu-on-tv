// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOST_CUT_DISCOUNTS } from '@/features/counter/contract';
import type { OfflineSend, OfflineSnapshot } from '../offline-contract';
import { fakeLocks, keepSnapshot, newTab, order, OUR_NOON, payment, secret, snapshot } from './fixtures';

/** A shared counter in a cut, on the device (MT-118, check 14): who is at it, what they may do, and what becomes of it once there is internet. */

type Tab = Awaited<ReturnType<typeof newTab>>;
interface Reply {
  readonly status: number;
  readonly body?: object;
  readonly headers?: Record<string, string>;
}

const person = (id: string, mayAll: boolean) => ({ id, name: id, job: mayAll ? ('manager' as const) : ('cashier' as const), canSortOut: mayAll });
const counter: OfflineSnapshot['counter'] = { id: 'c1', people: [person('asha', true), person('meera', true), person('ravi', false)] };
const MANAGER_IN: Partial<OfflineSnapshot> = { isOwner: false, canDiscount: true, canSortOut: true, personId: 'asha', counter };
const CASHIER_IN: Partial<OfflineSnapshot> = { ...MANAGER_IN, canDiscount: false, canSortOut: false, personId: 'ravi' };
const NOBODY_IN: Partial<OfflineSnapshot> = { ...CASHIER_IN, personId: undefined };
const unpaid = [{ orderId: 'o47', secretHash: 'a'.repeat(64), number: 47, service: 'takeaway' as const, table: null, placedAt: OUR_NOON, totalPaise: 12_000, awaitingPayment: false, lines: [] }];

let tab: Tab;
let asked: string[];
let posts: OfflineSend[];
let visits: unknown[];
let menu: () => Reply | Promise<Reply>;
let visit: () => Reply | Promise<Reply>;
let sale: () => Reply | Promise<Reply>;

const fresh = (changes: Partial<OfflineSnapshot>): Reply => ({ status: 200, body: { success: true, data: snapshot({ version: 'v2', ...changes }) }, headers: { 'x-server-time': new Date().toISOString(), etag: '"v2"' } });
const nobodyIn: Reply = { status: 401, body: { success: false, error: 'Nobody is in here.', code: 'nobody-in' } };
const stopped: Reply = { status: 401, body: { success: false, error: 'You’ve been signed out.' } };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'], now: new Date(OUR_NOON) });
  localStorage.clear();
  sessionStorage.clear();
  fakeLocks();
  asked = [];
  posts = [];
  visits = [];
  menu = () => nobodyIn;
  visit = () => ({ status: 200, body: { success: true, data: null } });
  sale = () => ({ status: 200, body: { success: true, data: { orderId: 'o1', number: 1, servedUntold: false } } });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (url === '/order-sw.js') return new Response('');
    asked.push(`${init.method ?? 'GET'} ${url}`);
    const isSale = init.method === 'POST' && url.endsWith('/offline');
    if (isSale) posts.push(JSON.parse(String(init.body)) as OfflineSend);
    if (url.endsWith('/visit')) visits.push(JSON.parse(String(init.body)));
    const { status, body, headers } = await (url.endsWith('/visit') ? visit() : isSale ? sale() : menu());
    return new Response(JSON.stringify(body ?? null), { status, headers });
  });
  tab = await newTab();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const rights = (): readonly unknown[] => {
  const here = tab.readSnapshot();
  return [here?.personId, here?.canDiscount, here?.canSortOut, here?.isOwner, here?.pickedAfter];
};

describe('picking a name in a cut', () => {
  it('gives no discount, and no more than everyone since the last PIN may do', () => {
    keepSnapshot(MANAGER_IN);
    expect(rights()).toEqual(['asha', true, true, false, undefined]);
    tab.pickByName('meera');
    expect(rights()).toEqual(['meera', false, true, false, ['asha']]);
    tab.pickByName('ravi');
    expect(rights()).toEqual(['ravi', false, false, false, ['asha', 'meera']]);
    // A cashier is at it now: a manager's name opens nothing.
    tab.pickByName('meera');
    expect(rights()).toEqual(['meera', false, false, false, ['asha', 'ravi']]);
  });

  it.each([['a cashier was', CASHIER_IN, 'ravi'], ['nobody was', NOBODY_IN, null]] as const)('gives no discount to someone who picks a manager while %s in', async (_who, here, before) => {
    keepSnapshot(here);
    tab.pickByName('asha');
    expect(rights()).toEqual(['asha', false, false, false, [before]]);
    await tab.saveSale(order('a'));
    await tab.cancelSale(secret('a'));
    await tab.saveSale(payment('k', [{ orderId: 'o47' }]));
    expect(tab.readSales().all).toMatchObject([{ madeById: 'asha', pickedAfter: [before], cancelledById: 'asha', isCancelPicked: true, counterId: 'c1' }, { madeById: 'asha', pickedAfter: [before], counterId: 'c1' }]);
  });

  it('opens nothing for a name the counter doesn’t have, and does nothing on any other device', () => {
    keepSnapshot(MANAGER_IN);
    tab.pickByName('a stranger');
    expect(rights().slice(1, 3)).toEqual([false, false]);
    keepSnapshot({ canSortOut: true, personId: 'owner' });
    expect(rights()).toEqual(['owner', true, true, true, undefined]);
  });
});

describe('once there is internet', () => {
  it('puts out whoever was picked, and the one before them, before anything is asked or sent', async () => {
    keepSnapshot(MANAGER_IN);
    tab.pickByName('ravi');
    await tab.saveSale(order('a'));
    await tab.catchUp();
    expect(asked.slice(0, 2)).toEqual(['POST /api/studio/counter/visit', 'GET /api/studio/offline']);
    expect(posts).toEqual([]);
    expect(rights()).toEqual([undefined, false, false, false, undefined]);
    expect(tab.readSending().isSignedOut).toBe(true);
    // Whoever comes in sends it, and it stays Ravi's.
    menu = () => fresh(MANAGER_IN);
    await tab.catchUp();
    expect(posts).toMatchObject([{ madeById: 'ravi', pickedAfter: ['asha'], counterId: 'c1' }]);
  });

  it('first says which payments were taken in the cut, those with a discount first, once, and never by whom or when', async () => {
    keepSnapshot(MANAGER_IN);
    const tenth = { discount: { kind: 'percent' as const, value: 10, reason: 'Friend' }, payments: [{ method: 'cash' as const, paise: 10_800 }] };
    await tab.saveSale(payment('k', [{ orderId: 'o47' }], tenth));
    await tab.saveSale(payment('plain', [{ orderId: 'o48' }]));
    // A live page's payment whose answer was lost.
    localStorage.setItem('menuontv.paying.noted', JSON.stringify({ restaurantId: 'r1', takenBy: 'staff', madeById: 'asha', counterId: 'c1', sale: payment('noted', [{ orderId: 'o49' }], tenth) }));
    tab.pickByName('ravi');
    await tab.catchUp();
    await tab.catchUp();
    expect(visits).toEqual([{ what: 'back', discounts: [expect.objectContaining({ offPaise: 1_200 }), expect.objectContaining({ offPaise: 1_200 }), { key: 'plain', offPaise: 0 }] }, { what: 'leave' }]);
    expect(asked.slice(0, 3)).toEqual(['POST /api/studio/counter/visit', 'POST /api/studio/counter/visit', 'GET /api/studio/offline']);
  });

  it('says which orders were cancelled in the cut as well, by a hash of their secret', async () => {
    keepSnapshot(MANAGER_IN);
    await tab.saveSale(order('a'));
    await tab.saveSale(order('b'));
    await tab.cancelSale(secret('a'));
    await tab.catchUp();
    expect(visits).toEqual([{ what: 'back', discounts: [{ key: createHash('sha256').update(secret('a')).digest('hex'), offPaise: 0 }] }]);
  });

  it('also when the page was closed before it could, and the next one opens it: before they come in', async () => {
    keepSnapshot(MANAGER_IN);
    await tab.saveSale(payment('k', [{ orderId: 'o47' }]));
    tab = await newTab();
    const { enter } = await import('@/features/counter/client');
    visit = () => ({ status: 200, body: { success: true, data: { status: 'in' } } });
    await enter('ravi', '9072');
    expect(visits).toEqual([{ what: 'back', discounts: [{ key: 'k', offPaise: 0 }] }, { what: 'enter', userId: 'ravi', pin: '9072' }]);
    menu = () => fresh(CASHIER_IN);
    sale = () => ({ status: 200, body: { success: true, data: { billId: 'b1', number: 1, servedUntold: [] } } });
    await tab.catchUp();
    expect(posts).toMatchObject([{ madeById: 'asha' }]);
  });

  it.each([
    ['there is no answer', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['we fail to note it', () => ({ status: 500, body: { success: false, error: 'Something went wrong. Try again.' } })],
  ])('lets nobody in and asks for nothing when %s, or what it has would be put to the wrong person', async (_what, answer) => {
    keepSnapshot(MANAGER_IN);
    await tab.saveSale(payment('k', [{ orderId: 'o47' }]));
    visit = answer;
    await tab.catchUp();
    expect(asked.filter((one) => one.startsWith('GET /api/studio/offline'))).toEqual([]);
    const { enter, pickOwn } = await import('@/features/counter/client');
    await expect(enter('ravi', '9072')).rejects.toThrow();
    await expect(pickOwn('ravi', '9072')).rejects.toThrow();
    expect(visits.every((one) => (one as { what: string }).what === 'back')).toBe(true);
  });

  it('says all of it before the next one comes in, also when it is more than goes in one report and the second one fails', async () => {
    keepSnapshot(MANAGER_IN);
    await tab.saveSale(payment('off0', [{ orderId: 'o47' }], { discount: { kind: 'percent', value: 10, reason: 'Friend' }, payments: [{ method: 'cash', paise: 10_800 }] }));
    const where = Object.keys(localStorage).find((key) => key.endsWith('off0')) ?? '';
    for (let index = 1; index < MOST_CUT_DISCOUNTS; index += 1) localStorage.setItem(where.replace('off0', `off${index}`), (localStorage.getItem(where) ?? '').replace('"off0"', `"off${index}"`));
    await tab.saveSale(payment('cash', [{ orderId: 'o48' }]));
    const { enter } = await import('@/features/counter/client');
    let isDown = true;
    visit = () => (visits.length === 2 && isDown ? Promise.reject(new TypeError('Failed to fetch')) : { status: 200, body: { success: true, data: { status: 'in' } } });
    await expect(enter('ravi', '9072')).rejects.toThrow();
    isDown = false;
    await enter('ravi', '9072');
    const cash = { what: 'back', discounts: [{ key: 'cash', offPaise: 0 }] };
    // Without the look whether our server works at all, which has nothing to say.
    const said = visits.filter((one) => (one as { discounts?: object[] }).discounts?.length !== 0);
    expect(said.slice(1)).toEqual([cash, cash, { what: 'enter', userId: 'ravi', pin: '9072' }]);
    expect((visits[0] as { discounts: object[] }).discounts).toHaveLength(MOST_CUT_DISCOUNTS);
  });

  it('tells us of what was taken while it was sending, before it sends that too', async () => {
    keepSnapshot(MANAGER_IN);
    menu = () => fresh(MANAGER_IN);
    await tab.saveSale(payment('k', [{ orderId: 'o47' }]));
    const taken = [payment('late', [{ orderId: 'o48' }])];
    sale = async () => {
      for (const one of taken.splice(0)) await tab.saveSale(one);
      return { status: 200, body: { success: true, data: { billId: `b${posts.length}`, number: posts.length, servedUntold: [] } } };
    };
    await tab.catchUp();
    expect(posts.map(({ sale: sent }) => sent.kind === 'payment' && sent.key)).toEqual(['k', 'late']);
    expect(asked.filter((one) => one.startsWith('POST'))).toEqual(['POST /api/studio/counter/visit', 'POST /api/studio/offline', 'POST /api/studio/counter/visit', 'POST /api/studio/offline']);
  });

  it.each([
    ['no answer', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a café’s Wi-Fi page', () => ({ status: 200, body: {} })],
  ])('keeps whoever was picked after %s', async (_what, answer) => {
    keepSnapshot(MANAGER_IN);
    tab.pickByName('ravi');
    visit = answer;
    menu = () => fresh(MANAGER_IN);
    await tab.catchUp();
    expect(rights()).toEqual(['ravi', false, false, false, ['asha']]);
  });

  it('keeps the unpaid orders and the names while nobody is in, but nobody’s rights', async () => {
    keepSnapshot({ ...MANAGER_IN, unpaid });
    await tab.catchUp();
    expect(tab.readSnapshot()).toMatchObject({ unpaid: [{ orderId: 'o47' }], counter: { id: 'c1', people: [{ id: 'asha' }, { id: 'meera' }, { id: 'ravi' }] } });
    expect(rights()).toEqual([undefined, false, false, false, undefined]);
  });

  it('drops the names and the unpaid orders of a counter that was stopped, keeps its sales, and marks what is still made there', async () => {
    keepSnapshot({ ...MANAGER_IN, unpaid });
    await tab.saveSale(order('a'));
    menu = () => stopped;
    await tab.catchUp();
    expect(tab.readSnapshot()).toMatchObject({ unpaid: [], counter: { id: 'c1', people: [] } });
    await tab.saveSale(order('b'));
    expect(tab.readSales().waiting).toMatchObject([{ counterId: 'c1' }, { counterId: 'c1' }]);
    // Someone signs in on it as on any other device.
    menu = () => fresh({ personId: 'asha', isOwner: false, canSortOut: true });
    sale = () => ({ status: 409, body: { success: false, error: 'Stopped.', refusal: { kind: 'stopped-counter' } } });
    await tab.catchUp();
    // As an older version can read it.
    expect(tab.readSales().needsLook.map(({ state }) => state)).toEqual(Array(2).fill({ kind: 'look', message: 'Stopped.', refusal: null, isStopped: true }));
    sale = () => ({ status: 200, body: { success: true, data: { orderId: 'o1', number: 1, servedUntold: false } } });
    await tab.trySaleAgain(secret('a'));
    await tab.catchUp();
    expect(posts.at(-1)).toMatchObject({ counterId: 'c1', allowedById: 'asha' });
    expect(tab.readSales().needsLook).toHaveLength(1);
  });

  it('marks the counter’s requests as nobody’s the moment a name is picked, before it is noted', () => {
    keepSnapshot(MANAGER_IN);
    document.cookie = 'mt_counter_locked=; path=/; max-age=0';
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => tab.pickByName('ravi')).toThrow();
    full.mockRestore();
    expect(document.cookie).toBe('mt_counter_locked=1');
  });

  it('doesn’t lock on someone who came in while an answer for nobody was on its way', async () => {
    keepSnapshot(NOBODY_IN);
    document.cookie = 'mt_counter_locked=1; path=/';
    await tab.catchUp();
    expect(tab.readSending().isSignedOut).toBe(true);
    let answer = (): void => undefined;
    menu = () => new Promise((resolve) => (answer = () => resolve(nobodyIn)));
    const before = asked.length;
    const asking = tab.catchUp();
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(before));
    visit = () => ({ status: 200, body: { success: true, data: { status: 'in' } } });
    const { enter } = await import('@/features/counter/client');
    expect(await enter('ravi', '4072')).toEqual({ status: 'in' });
    expect(tab.readSending().isSignedOut).toBe(false);
    // Only our server takes the mark away, in the answer that lets somebody in.
    expect(document.cookie).toBe('mt_counter_locked=1');
    answer();
    await asking;
    expect(tab.readSending().isSignedOut).toBe(false);
  });

  it('never gives back the rights of someone who went out while their copy was on its way', async () => {
    keepSnapshot(MANAGER_IN);
    menu = () => {
      tab.forgetPerson();
      return fresh(MANAGER_IN);
    };
    await tab.catchUp();
    expect(rights()).toEqual([undefined, false, false, false, undefined]);
  });
});

describe('while there is internet, but our server answers everything with a fault', () => {
  const fault = (): Reply => ({ status: 500, body: { success: false, error: 'Something went wrong. Try again.' } });
  const works = (): Reply => ({ status: 200, body: { success: true, data: null } });
  const breakDown = (): void => void ([menu, visit, sale] = [fault, fault, fault]);
  const line = () => [tab.hasInternet(), tab.isOurFault()];
  /** It works from now on, for as long as we ask for. */
  const mend = async (): Promise<void> => {
    visit = works;
    await tab.catchUp();
    vi.advanceTimersByTime(60_000);
  };

  it('is a cut: they go on by name, and once it works each sale goes once, told of first', async () => {
    keepSnapshot(MANAGER_IN);
    breakDown();
    await tab.catchUp();
    expect(line()).toEqual([false, true]);
    tab.pickByName('ravi');
    await tab.saveSale(order('a'));
    await tab.saveSale(payment('k', [{ secret: secret('a') }]));
    await tab.catchUp();
    expect([...line(), rights()[0], posts]).toEqual([false, true, 'ravi', []]);

    menu = () => nobodyIn;
    await mend();
    await tab.catchUp();
    expect(line()).toEqual([true, false]);
    expect(visits.slice(-2)).toEqual([{ what: 'back', discounts: [{ key: 'k', offPaise: 0 }] }, { what: 'leave' }]);
    expect(rights()[0]).toBeUndefined();
    menu = () => fresh(CASHIER_IN);
    sale = () => ({ status: 200, body: { success: true, data: posts.at(-1)?.sale.kind === 'order' ? { orderId: 'o1', number: 1, servedUntold: false } : { billId: 'b1', number: 1, servedUntold: [] } } });
    vi.advanceTimersByTime(60_000);
    await tab.catchUp();
    expect(posts.map(({ sale: sent, madeById }) => [sent.kind, madeById])).toEqual([['order', 'ravi'], ['payment', 'ravi']]);
  }, 20_000);

  it.each(['enter', 'pickOwn'] as const)('is noticed at once when a PIN can’t be checked (%s)', async (call) => {
    keepSnapshot(NOBODY_IN);
    tab.setInternet(true);
    breakDown();
    const client = await import('@/features/counter/client');
    await expect(client[call]('ravi', '9072')).rejects.toThrow();
    await vi.waitFor(() => expect(line()).toEqual([false, true]), { timeout: 8_000 });
  }, 20_000);

  it('isn’t our fault in a real cut, nor on a café’s Wi-Fi page', async () => {
    keepSnapshot(MANAGER_IN);
    menu = () => Promise.reject(new TypeError('Failed to fetch'));
    visit = () => ({ status: 200, body: {} });
    await tab.catchUp();
    expect(line()).toEqual([false, false]);
  }, 20_000);

  it('takes more than one short fault', async () => {
    keepSnapshot(MANAGER_IN);
    menu = fault;
    visit = () => (visits.length === 1 ? fault() : works());
    await tab.catchUp();
    expect(line()).toEqual([true, false]);
  }, 20_000);

  it('stays one while it comes and goes, and is over once it worked for a whole minute', async () => {
    keepSnapshot(MANAGER_IN);
    breakDown();
    await tab.catchUp();
    menu = () => fresh(MANAGER_IN);
    const seen: unknown[] = [];
    window.addEventListener('menuontv-internet', () => seen.push(line()));
    for (const answer of [works, works, works, fault, works, works, works, works]) {
      visit = answer;
      vi.advanceTimersByTime(15_000);
      await tab.catchUp();
    }
    expect([line(), seen]).toEqual([[false, true], []]);
    vi.advanceTimersByTime(15_000);
    await tab.catchUp();
    expect([line(), seen]).toEqual([[true, false], [[true, false]]]);
  }, 20_000);

  it('is a cut on a device that isn’t a shared counter too, which asks for its menu and for nothing else', async () => {
    keepSnapshot({ personId: 'owner' });
    breakDown();
    await tab.catchUp();
    expect([...line(), visits]).toEqual([false, true, []]);
    expect(new Set(asked)).toEqual(new Set(['GET /api/studio/offline', 'HEAD /api/studio/offline']));
  }, 20_000);

  it('keeps a live payment it answered with an error, with the same key: we may have saved it all the same', async () => {
    keepSnapshot({ personId: 'owner' });
    vi.stubGlobal('caches', { match: async () => new Response('the page for a cut'), open: async () => ({}), has: async () => true });
    breakDown();
    const broke = Object.assign(new Error('Broke'), { digest: '1' });
    const done = await tab.orKeep(() => Promise.reject(broke), payment('k', [{ orderId: 'o47' }]));
    expect(done).toMatchObject({ kept: true, sale: { tried: true, sale: { key: 'k' } } });
    expect(tab.readSales().waiting).toHaveLength(1);
  }, 20_000);
});
