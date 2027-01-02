import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { Role } from '@/features/accounts/roles';
import { generateToken } from '@/features/screens/tokens';
import { loadBill } from './billing';
import type { OfflineSnapshot } from './offline-contract';
import { changeOrdering, openCafe, setClock, START, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, storedBills, STORES } from './verify-storage';

/** A device in a cut is only believed about what was sold. Who may send it, give a discount on it or allow one is for our own records to say (MT-118, slice 3). */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined, after: () => undefined }));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined) }),
}));
const { DELETE, GET, POST } = await import('@/app/api/studio/offline/route');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

const ROLES = ['owner', 'manager', 'cashier', 'kitchen', 'staff'] as const satisfies readonly Role[];
interface Person {
  readonly id: string;
  readonly token: string;
}

describe.each(STORES)('what a device may send and ask, on %s', (store) => {
  let cafe: Cafe;
  let people: Readonly<Record<Role, Person>>;
  let phones = 9_811_111_110;
  const now = (): Date => new Date();

  const join = async (role: Role): Promise<Person> => {
    const accounts = getAccountsRepository();
    const phone = { channel: 'phone', value: `+91${(phones += 1)}` } as const;
    await accounts.addPerson(cafe.id, phone, role, now(), `The ${role}`);
    const started = await accounts.startSignIn(phone, now());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, now());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    return { id: verified.userId, token: verified.token };
  };
  const ask = async (method: 'GET' | 'POST' | 'DELETE', body?: object) => {
    const request = new Request('http://localhost:3000/api/studio/offline', { method, headers: { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const response = await { GET, POST, DELETE }[method](request);
    return { status: response.status, ...((await response.json()) as { readonly error?: string; readonly code?: string; readonly refusal?: { readonly kind: string }; readonly data: { readonly billId: string } }) };
  };
  const send = (sale: object, beside: object = {}) => ask('POST', { version: 1, restaurantId: cafe.id, sentAt: now().toISOString(), sale, ...beside });

  const dosa = { itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', quantity: 1, note: '', paise: 12_000 };
  const sold = () => ({ kind: 'order', secret: generateToken(), ref: 'KTP-1', at: now().toISOString(), service: 'takeaway', table: null, pickupName: '', lines: [dosa], totalPaise: 12_000, told: true });
  const paidFor = ({ secret }: { readonly secret: string }) => ({ kind: 'payment', key: generateToken(), ref: 'KTP-2', at: now().toISOString(), orders: [{ secret }], seenTotalPaise: 12_000, discount: null as object | null, payments: [{ method: 'cash', paise: 12_000 }], told: true });
  /** An order that is in, and 10% off the payment for it. */
  const tenthOff = async () => {
    const order = sold();
    expect((await send(order)).status).toBe(200);
    return { ...paidFor(order), discount: { kind: 'percent', value: 10, reason: 'Friend' }, payments: [{ method: 'cash', paise: 10_800 }] };
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    people = Object.fromEntries(await ROLES.reduce(async (made, role) => [...(await made), [role, await join(role)]], Promise.resolve<(readonly [Role, Person])[]>([]))) as Record<Role, Person>;
    session.token = people.owner.token;
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('tells the device who is a real owner, and apart from that who may discount and sort a sale out', async () => {
    const rights = async (role: Role): Promise<readonly unknown[]> => {
      session.token = people[role].token;
      const { status, data } = await ask('GET');
      const { isOwner, canDiscount, canSortOut } = (data ?? {}) as unknown as OfflineSnapshot;
      return [status, isOwner, canDiscount, canSortOut];
    };
    expect(await rights('owner')).toEqual([200, true, true, true]);
    expect(await rights('manager')).toEqual([200, false, true, true]);
    expect(await rights('cashier')).toEqual([200, false, false, false]);
    expect(await rights('staff')).toEqual([200, false, false, false]);
    expect(await rights('kitchen')).toEqual([403, undefined, undefined, undefined]);
    await changeOrdering(cafe, { staffDiscounts: true });
    expect(await rights('cashier')).toEqual([200, false, true, false]);
  });

  it('answers whether someone may put a sale away, by who is signed in', async () => {
    const answers = [];
    for (const role of ROLES) {
      session.token = people[role].token;
      const { status, code } = await ask('DELETE');
      answers.push([role, status, code]);
    }
    expect(answers).toEqual([['owner', 200, undefined], ['manager', 200, undefined], ['cashier', 403, 'not-allowed'], ['kitchen', 403, 'not-allowed'], ['staff', 403, 'not-allowed']]);
    session.token = null;
    expect((await ask('DELETE')).status).toBe(401);
    session.token = people.owner.token;
    const elsewhere = await DELETE(new Request('http://localhost:3000/api/studio/offline', { method: 'DELETE', headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } }));
    expect(elsewhere.status).toBe(403);
  });

  /** Who gave it, who sends it, who the device says allowed it, and whether it is taken. */
  const CASES: readonly (readonly [Role | null, Role, Role | null, boolean])[] = [
    ['owner', 'owner', null, true],
    ['manager', 'manager', null, true],
    ['manager', 'owner', null, true],
    ['owner', 'manager', null, true],
    ['cashier', 'cashier', null, false],
    ['cashier', 'owner', null, false],
    ['staff', 'manager', null, false],
    ['kitchen', 'owner', null, false],
    ['cashier', 'owner', 'owner', true],
    ['cashier', 'manager', 'manager', true],
    // The device's word for who allowed it: only the one signed in can.
    ['cashier', 'manager', 'owner', false],
    ['cashier', 'cashier', 'owner', false],
    ['cashier', 'cashier', 'cashier', false],
    // Theirs to give, but sent by someone who may not: anyone could name an owner.
    ['owner', 'cashier', null, false],
    ['owner', 'cashier', 'owner', false],
    // Nobody's: one from before we kept names, or a name that was left out.
    [null, 'owner', null, false],
    [null, 'owner', 'owner', true],
    [null, 'cashier', null, false],
  ];
  it.each(CASES)('a discount %s gave, sent by %s and allowed by %s: %s', async (maker, sender, allower, isTaken) => {
    const payment = await tenthOff();
    session.token = people[sender].token;
    const beside = { ...(maker ? { madeById: people[maker].id } : {}), ...(allower ? { allowedById: people[allower].id } : {}), discountByStaff: false };
    const { status, refusal, data } = await send(payment, beside);
    expect([status, refusal?.kind]).toEqual(isTaken ? [200, undefined] : [409, 'discount']);
    if (!isTaken) return expect(await storedBills(cafe.id)).toEqual([]);
    const named = (role: Role) => ({ kind: 'person', id: people[role].id, name: `The ${role}` });
    const page = await loadBill(cafe.restaurant, data.billId, true);
    // Sent from someone else's sign-in, our record doesn't show that it was them.
    const { id, name } = named(sender);
    expect(page?.who?.discount).toEqual(maker ? { ...named(maker), ...(maker === sender ? {} : { sentBy: { id, name } }) } : null);
    expect(page?.who?.allowed).toEqual(allower ? named(allower) : undefined);
    // Paper and whoever may not see names get none.
    expect(JSON.stringify([page?.bill, await loadBill(cafe.restaurant, data.billId)])).not.toMatch(/The (owner|manager|cashier)/);
  });

  it('keeps who allowed it only when it had to be allowed, and when it is sent again after a lost reply', async () => {
    const payment = await tenthOff();
    const first = await send(payment, { madeById: people.manager.id, allowedById: people.owner.id });
    expect((await loadBill(cafe.restaurant, first.data.billId, true))?.who).not.toHaveProperty('allowed');
    const other = await tenthOff();
    const allowed = await send(other, { madeById: people.cashier.id, allowedById: people.owner.id });
    // By then someone else is in, who couldn't have allowed it. It is in already.
    session.token = people.cashier.token;
    expect(await send(other, { madeById: people.cashier.id })).toMatchObject({ status: 200, data: { billId: allowed.data.billId } });
    expect((await loadBill(cafe.restaurant, allowed.data.billId, true))?.who).toMatchObject({ discount: { name: 'The cashier' }, allowed: { name: 'The owner' } });
  });

  it('takes everything but a discount whatever became of who made it, and a discount only once someone allows it', async () => {
    const [order, later] = [sold(), sold()];
    const [cash, discount] = [paidFor(order), await tenthOff()];
    await getAccountsRepository().changePerson(cafe.id, people.cashier.id, { role: 'kitchen' });
    expect((await send(order, { madeById: people.cashier.id })).status).toBe(200);
    expect((await send(cash, { madeById: people.cashier.id })).status).toBe(200);
    await getAccountsRepository().removePerson(cafe.id, people.manager.id);
    expect((await send(later, { madeById: people.manager.id })).status).toBe(200);
    expect(await send(discount, { madeById: people.manager.id })).toMatchObject({ status: 409, refusal: { kind: 'discount' } });
    const { data } = await send(discount, { madeById: people.manager.id, allowedById: people.owner.id });
    expect((await loadBill(cafe.restaurant, data.billId, true))?.who).toEqual({ payments: [null], discount: null, allowed: { kind: 'person', id: people.owner.id, name: 'The owner' } });
  });

  it('lets a job send no more than it may do with internet, and says that apart from being signed out', async () => {
    const order = sold();
    session.token = people.kitchen.token;
    expect(await send(order, { madeById: people.owner.id })).toMatchObject({ status: 403, code: 'not-allowed' });
    // The next tap after a change is what counts.
    await getAccountsRepository().changePerson(cafe.id, people.kitchen.id, { role: 'cashier' });
    expect((await send(order, { madeById: people.owner.id })).status).toBe(200);
  });

  it('counts staff in when the owner lets cashiers and staff give discounts', async () => {
    await changeOrdering(cafe, { staffDiscounts: true });
    const payment = await tenthOff();
    session.token = people.cashier.token;
    const { status, data } = await send(payment, { madeById: people.cashier.id });
    expect(status).toBe(200);
    expect((await loadBill(cafe.restaurant, data.billId, true))?.who).toMatchObject({ discount: { name: 'The cashier' } });
    // Someone without the right of their own allowed nothing, whatever the device says: the owner's switch did.
    const other = await send(await tenthOff(), { madeById: people.cashier.id, allowedById: people.cashier.id });
    expect(other.status).toBe(200);
    expect((await loadBill(cafe.restaurant, other.data.billId, true))?.who).not.toHaveProperty('allowed');
    // Nobody's stays nobody's, someone we don't know is nobody, and the kitchen never gives one.
    session.token = people.owner.token;
    for (const beside of [{}, { madeById: 'made-up' }, { madeById: people.kitchen.id }]) expect(await send(await tenthOff(), beside)).toMatchObject({ status: 409, refusal: { kind: 'discount' } });
  });

  it('knows nobody of another restaurant', async () => {
    const theirs = await openCafe();
    const other = (await getAccountsRepository().access(theirs.token, now()))?.user.id;
    const payment = await tenthOff();
    expect(await send(payment, { madeById: other, allowedById: other })).toMatchObject({ status: 409, refusal: { kind: 'discount' } });
  });
});
