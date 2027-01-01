import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { Role } from '@/features/accounts/roles';
import { enter, goOut, setOwnPin, stopCounter, type At } from '@/features/counter/run';
import { offlineSnapshotSchema, type OfflineSnapshot } from '@/features/orders/offline-contract';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { openCafe, setClock, START, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, storedBills, STORES } from '@/features/orders/verify-storage';
import { generateToken } from '@/features/screens/tokens';

/** What a shared counter takes along for a cut, and what we take from it afterwards (MT-118, check 14), also once it was stopped. */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined, after: () => undefined }));
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
}));
const { GET, POST } = await import('./route');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

const PINS = { owner: '4826', manager: '7305', cashier: '9164' } as const;
type Name = keyof typeof PINS;
interface Person {
  readonly id: string;
  readonly session: string;
}
let phones = 9_400_000_000;

describe.each(STORES)('a shared counter in a cut, on %s', (store) => {
  let cafe: Cafe;
  let at: At;
  let people: Readonly<Record<Name, Person>>;
  const now = (): Date => new Date();

  const join = async (role: Role): Promise<Person> => {
    const accounts = getAccountsRepository();
    const phone = { channel: 'phone', value: `+91${(phones += 1)}` } as const;
    await accounts.addPerson(cafe.id, phone, role, now(), `The ${role}`);
    const started = await accounts.startSignIn(phone, now());
    const verified = started.status === 'sent' && (await accounts.verifySignIn(started.challengeId, started.code, now()));
    if (!verified || verified.status !== 'signed-in') throw new Error('expected to sign in');
    return { id: verified.userId, session: verified.token };
  };
  const comeIn = async (who: Name): Promise<void> => expect(await enter(at, people[who].id, PINS[who], now())).toEqual({ status: 'in' });
  const ask = async (method: 'GET' | 'POST', body?: object) => {
    const request = new Request('http://localhost:3000/api/studio/offline', { method, headers: { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const response = await { GET, POST }[method](request);
    return { status: response.status, ...((await response.json()) as { readonly code?: string; readonly refusal?: { readonly kind: string }; readonly data: unknown }) };
  };
  const send = async (sale: object, beside: object = {}): Promise<readonly unknown[]> => {
    const { status, refusal } = await ask('POST', { version: 1, restaurantId: cafe.id, sentAt: now().toISOString(), counterId: at.counterId, sale, ...beside });
    return [status, refusal?.kind];
  };
  const dosa = { itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', quantity: 1, note: '', paise: 12_000 };
  const sold = () => ({ kind: 'order', secret: generateToken(), ref: 'KTP-1', at: now().toISOString(), service: 'takeaway', table: null, pickupName: '', lines: [dosa], totalPaise: 12_000, told: true });
  const paidFor = ({ secret }: { readonly secret: string }) => ({ kind: 'payment', key: generateToken(), ref: 'KTP-2', at: now().toISOString(), orders: [{ secret }], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }], told: true });
  const tenthOff = (order: { readonly secret: string }) => ({ ...paidFor(order), discount: { kind: 'percent', value: 10, reason: 'Friend' }, payments: [{ method: 'cash', paise: 10_800 }] });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    people = { owner: await join('owner'), manager: await join('manager'), cashier: await join('cashier') };
    for (const who of ['owner', 'manager', 'cashier'] as const) await setOwnPin(cafe.id, people[who].id, PINS[who]);
    // They sell, and have no PIN: nobody can pick them.
    await join('staff');
    const token = await getOrderingRepository().addCounter(cafe.id, now());
    at = (await getOrderingRepository().findCounter(token)) as At;
    jar.clear();
    jar.set('mt_counter', token);
  }, 120_000);

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await closeStorage();
  });

  it('takes along who can be picked and what each may do, and nothing made from a PIN', async () => {
    await comeIn('cashier');
    const { status, data } = await ask('GET');
    expect(status).toBe(200);
    const { counter, personId, isOwner } = offlineSnapshotSchema.parse(data);
    expect([personId, isOwner, counter?.id]).toEqual([people.cashier.id, false, at.counterId]);
    expect(counter?.people).toEqual([
      { id: people.owner.id, name: 'The owner', job: 'owner', canDiscount: false, canSortOut: true },
      { id: people.manager.id, name: 'The manager', job: 'manager', canDiscount: false, canSortOut: true },
      { id: people.cashier.id, name: 'The cashier', job: 'cashier', canDiscount: false, canSortOut: false },
    ]);
    const text = JSON.stringify(data);
    for (const secret of ['"salt"', '"hash"', '"pin', '+91']) expect(text).not.toContain(secret);
    // On their own phone there is nobody to pick.
    jar.clear();
    jar.set('mt_session', people.manager.session);
    expect((await ask('GET')).data as OfflineSnapshot).not.toHaveProperty('counter');
  });

  it('says that nobody is in, apart from being stopped', async () => {
    expect(await ask('GET')).toMatchObject({ status: 401, code: 'nobody-in' });
    expect((await ask('POST', {})).code).toBe('nobody-in');
    await stopCounter(cafe.id, at.counterId);
    const after = await ask('GET');
    expect([after.status, after.code]).toEqual([401, undefined]);
  });

  /** Who it is said to be from, who was there before them, who sends it, and whether the discount is taken. */
  const CASES: readonly (readonly [Name, readonly (Name | null)[] | undefined, Name, boolean])[] = [
    ['manager', undefined, 'manager', true],
    ['manager', ['owner'], 'manager', true],
    ['manager', ['cashier'], 'manager', false],
    ['manager', ['owner', 'cashier'], 'manager', false],
    ['manager', [null], 'manager', false],
    ['cashier', ['manager'], 'manager', false],
    ['manager', ['owner'], 'cashier', false],
  ];
  it.each(CASES)('a discount by %s, picked after %j and sent by %s: %s', async (maker, before, sender, isTaken) => {
    await comeIn(sender);
    const order = sold();
    expect(await send(order)).toEqual([200, undefined]);
    const beside = { madeById: people[maker].id, pickedAfter: before?.map((name) => name && people[name].id) };
    expect(await send(tenthOff(order), beside)).toEqual(isTaken ? [200, undefined] : [409, 'discount']);
    expect(await storedBills(cafe.id)).toHaveLength(isTaken ? 1 : 0);
  });

  it('records that someone was picked without a PIN, on the order and on the bill', async () => {
    await comeIn('manager');
    const order = sold();
    const beside = { madeById: people.cashier.id, pickedAfter: [null] };
    await send(order, beside);
    await send(paidFor(order), beside);
    const by = { kind: 'person', id: people.cashier.id, name: 'The cashier', isPicked: true };
    const [bill] = await storedBills(cafe.id);
    expect(JSON.stringify(bill)).toContain(JSON.stringify(by));
    await send({ ...sold(), cancelled: true }, { madeById: people.cashier.id, cancelledById: people.manager.id, isCancelPicked: true });
    const plain = sold();
    await send(plain, { madeById: people.cashier.id });
    await send(paidFor(plain), { madeById: people.cashier.id });
    expect(JSON.stringify((await storedBills(cafe.id)).at(-1))).not.toContain('isPicked');
  });

  it('takes nothing new from a counter that was stopped until an owner or a manager allows it, and loses nothing', async () => {
    await comeIn('cashier');
    const sentBefore = sold();
    const paidBefore = paidFor(sentBefore);
    await send(sentBefore);
    await send(paidBefore);
    await stopCounter(cafe.id, at.counterId);
    const order = sold();
    const payment = paidFor(order);
    expect(await send(order)).toEqual([401, undefined]);

    // Anyone of the restaurant who sells signs in there. What we had already is only said again.
    jar.set('mt_session', people.cashier.session);
    expect(await send(sentBefore)).toEqual([200, undefined]);
    expect(await send(paidBefore)).toEqual([200, undefined]);
    expect(await send(order)).toEqual([409, 'stopped-counter']);
    expect(await send(order, { allowedById: people.cashier.id })).toEqual([409, 'stopped-counter']);
    expect(await send(order, { allowedById: people.manager.id })).toEqual([409, 'stopped-counter']);

    jar.set('mt_session', people.manager.session);
    expect(await send(order)).toEqual([409, 'stopped-counter']);
    expect(await send(order, { allowedById: people.manager.id })).toEqual([200, undefined]);
    expect(await send(payment)).toEqual([409, 'stopped-counter']);
    expect(await storedBills(cafe.id)).toHaveLength(1);
    expect(await send(payment, { allowedById: people.manager.id })).toEqual([200, undefined]);
    expect(await storedBills(cafe.id)).toHaveLength(2);
  });

  it('also when the same tablet was set up again, or another café’s counter is named', async () => {
    await stopCounter(cafe.id, at.counterId);
    const token = await getOrderingRepository().addCounter(cafe.id, now());
    const stopped = at.counterId;
    at = (await getOrderingRepository().findCounter(token)) as At;
    jar.set('mt_counter', token);
    await comeIn('manager');
    expect(await send(sold(), { counterId: stopped })).toEqual([409, 'stopped-counter']);
    expect(await send(sold(), { counterId: 'elsewhere' })).toEqual([409, 'stopped-counter']);
    expect(await send(sold())).toEqual([200, undefined]);
    await goOut(at);
    expect(await send(sold())).toEqual([401, undefined]);
  });
});
