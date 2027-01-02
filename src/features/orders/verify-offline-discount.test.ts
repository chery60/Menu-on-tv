import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { Role } from '@/features/accounts/roles';
import { generateToken } from '@/features/screens/tokens';
import { loadBills } from './billing';
import type { BillingActions } from './billing-contract';
import type { CounterActions } from './counter-contract';
import { fakeLocks, newTab } from './offline/fixtures';
import type { OrderingActions } from './setup-contract';
import { cart, dishes, openCafe, pass, START, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

/**
 * QA's checks of a discount given in a cut (MT-115; PRD check 12 and "Needs a look"), with the device's own code against the
 * real route: who took it, who is signed in when the internet is back, and who taps "Try again".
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
const { DELETE, GET, POST } = await import('@/app/api/studio/offline/route');
const actions: OrderingActions & CounterActions & BillingActions = await import('@/app/studio/orders/actions');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

/** As a browser keeps it: every key its own property. The server's code can't be loaded in jsdom, so the device gets just what it asks a browser for. */
class Kept {
  [key: string]: unknown;
  getItem(key: string): string | null {
    return Object.hasOwn(this, key) ? String(this[key]) : null;
  }
  setItem(key: string, text: string): void {
    this[key] = text;
  }
  removeItem(key: string): void {
    delete this[key];
  }
}

describe.each(STORES)('a discount given in a cut, on %s', (store) => {
  let cafe: Cafe;
  let tab: Awaited<ReturnType<typeof newTab>>;
  let staff: string;
  let hasInternet: boolean;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage: new Kept(), sessionStorage: new Kept(), location: { origin: 'http://localhost:3000' } }));
    fakeLocks();
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    staff = await joins('+919811111111', 'staff');
    hasInternet = true;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (!hasInternet) throw new TypeError('Failed to fetch');
      if (url === '/order-sw.js') return new Response('');
      const request = new Request(`http://localhost:3000${url}`, { method: init.method, headers: { ...(init.headers as Record<string, string>), origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' }, body: init.body });
      return init.method === 'POST' ? POST(request) : init.method === 'DELETE' ? DELETE(request) : GET(request);
    });
    tab = await newTab();
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const joins = async (value: string, role: Role): Promise<string> => {
    const accounts = getAccountsRepository();
    await accounts.addPerson(cafe.id, { channel: 'phone', value }, role, new Date());
    const started = await accounts.startSignIn({ channel: 'phone', value }, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, new Date());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    return verified.token;
  };
  /** Opens an owner page as this person, with internet: the menu is fetched and what waits is sent. */
  const opensAPage = async (token: string): Promise<void> => {
    session.token = token;
    await tab.catchUp();
  };
  /** In a cut, whoever was last signed in here gives 10% off a live order of ₹120. */
  const givesTenth = async (by: string): Promise<string> => {
    session.token = by;
    const { sent } = await actions.placeCounterOrderAction(cart(dishes('dosa'), { service: 'takeaway' }));
    if (!sent) throw new Error('The live page could not take the order.');
    await opensAPage(by);
    hasInternet = false;
    const key = generateToken();
    expect(await tab.saveSale({ kind: 'payment', key, at: tab.counterNow().toISOString(), orders: [{ orderId: sent.orderId }], seenTotalPaise: 12_000, discount: { kind: 'percent', value: 10, reason: 'Friend' }, payments: [{ method: 'cash', paise: 10_800 }], told: true })).toMatchObject({ ok: true });
    hasInternet = true;
    pass(1);
    return key;
  };
  const taken = async (): Promise<number> => (await loadBills(cafe.restaurant, null, new Date())).takings.byMethod.cash;
  const waits = (): readonly string[] => tab.readSales().needsLook.map(({ id }) => id);

  it('by staff without permission waits though an owner is signed in, whoever of the staff taps Try again, until the owner does', async () => {
    const key = await givesTenth(staff);
    await opensAPage(cafe.token);
    expect([waits(), await taken()]).toEqual([[key], 0]);
    await opensAPage(cafe.token);
    expect([waits(), await taken()]).toEqual([[key], 0]);

    // Staff tap it, then the owner signs in before it goes.
    await opensAPage(staff);
    await tab.trySaleAgain(key);
    await opensAPage(cafe.token);
    expect([waits(), await taken()]).toEqual([[key], 0]);

    await tab.trySaleAgain(key);
    await tab.catchUp();
    expect([waits(), await taken()]).toEqual([[], 10_800]);
  });

  it('by staff who may goes by itself; taken away during the cut, it waits for the owner', async () => {
    session.token = cafe.token;
    await actions.setStaffDiscountsAction(true);
    await givesTenth(staff);
    await opensAPage(staff);
    expect([waits(), await taken()]).toEqual([[], 10_800]);

    const key = await givesTenth(staff);
    session.token = cafe.token;
    await actions.setStaffDiscountsAction(false);
    await opensAPage(staff);
    await opensAPage(cafe.token);
    expect([waits(), await taken()]).toEqual([[key], 10_800]);
    await tab.trySaleAgain(key);
    await tab.catchUp();
    expect([waits(), await taken()]).toEqual([[], 21_600]);
  });

  it('by staff goes on Try again from anyone once the owner allows staff discounts', async () => {
    const key = await givesTenth(staff);
    await opensAPage(staff);
    expect(waits()).toEqual([key]);
    session.token = cafe.token;
    await actions.setStaffDiscountsAction(true);
    session.token = staff;
    await tab.trySaleAgain(key);
    await tab.catchUp();
    expect([waits(), await taken()]).toEqual([[], 10_800]);
  });

  it('by an owner goes by itself when an owner is signed in', async () => {
    await givesTenth(cafe.token);
    await opensAPage(cafe.token);
    expect([waits(), await taken()]).toEqual([[], 10_800]);
  });

  it('by an owner, sent from a page where staff are signed in, isn’t taken on the device’s word: it waits for an owner', async () => {
    const key = await givesTenth(cafe.token);
    await opensAPage(staff);
    expect([waits(), await taken()]).toEqual([[key], 0]);
    await opensAPage(cafe.token);
    await tab.trySaleAgain(key);
    await tab.catchUp();
    expect([waits(), await taken()]).toEqual([[], 10_800]);
  });

  it('by a cashier is allowed, or sorted out, by a manager; by the manager it goes by itself (MT-118)', async () => {
    const [cashier, manager] = [await joins('+919811111112', 'cashier'), await joins('+919811111113', 'manager')];
    const [first, second] = [await givesTenth(cashier), await givesTenth(cashier)];
    await opensAPage(cashier);
    expect(waits().toSorted()).toEqual([first, second].toSorted());
    // A cashier can do neither, whatever the page shows.
    await tab.trySaleAgain(first);
    expect(await tab.sortOutSale(second)).toBe(false);
    await tab.catchUp();
    expect([waits().toSorted(), await taken()]).toEqual([[first, second].toSorted(), 0]);

    await opensAPage(manager);
    expect(tab.readSnapshot()).toMatchObject({ isOwner: false, canSortOut: true, canDiscount: true });
    await tab.trySaleAgain(first);
    expect(await tab.sortOutSale(second)).toBe(true);
    await tab.catchUp();
    expect([waits(), await taken()]).toEqual([[], 10_800]);

    await givesTenth(manager);
    await opensAPage(manager);
    expect([waits(), await taken()]).toEqual([[], 21_600]);
  });
});
