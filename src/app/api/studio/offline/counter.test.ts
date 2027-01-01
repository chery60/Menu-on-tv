import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { Role } from '@/features/accounts/roles';
import { signInHere } from '@/features/accounts/session';
import { getCounterRepository } from '@/features/counter/repository';
import { enter, goOut, setOwnPin, stopCounter, type At } from '@/features/counter/run';
import { loadBill } from '@/features/orders/billing';
import { offlineSaleSchema, offlineSnapshotSchema, offPaise, type OfflineSnapshot } from '@/features/orders/offline-contract';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { getOrdersRepository } from '@/features/orders/orders-store';
import { loadOrdersToday } from '@/features/orders/studio';
import { changeOrdering, openCafe, pass, setClock, START, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, storedBills, STORES } from '@/features/orders/verify-storage';
import { generateToken, hashSecret } from '@/features/screens/tokens';

/** What a shared counter takes along for a cut, and what we take from it afterwards (MT-118, check 14), also once it was stopped. */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined, after: () => undefined }));
const jar = vi.hoisted(() => new Map<string, string>());
const keptFor = vi.hoisted(() => new Map<string, number | undefined>());
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string, { maxAge }: { readonly maxAge?: number }) => {
      jar.set(name, value);
      keptFor.set(name, maxAge);
    },
    delete: (name: string) => jar.delete(name),
  }),
}));
const { GET, HEAD, POST } = await import('./route');
const { POST: VISIT } = await import('../counter/visit/route');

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
    keptFor.clear();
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
      { id: people.owner.id, name: 'The owner', job: 'owner', canSortOut: true },
      { id: people.manager.id, name: 'The manager', job: 'manager', canSortOut: true },
      { id: people.cashier.id, name: 'The cashier', job: 'cashier', canSortOut: false },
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

  it('is asked whether our server works without a tap for whoever is in, and without putting anyone out', async () => {
    const book = () => getCounterRepository().book(cafe.id);
    await comeIn('cashier');
    const cameIn = await book();
    pass(10);
    expect((await HEAD()).status).toBe(200);
    expect(await book()).toEqual(cameIn);
    // 15 minutes after the last tap nobody is in any more: the 10 minutes above didn't count as one.
    pass(6);
    expect((await HEAD()).status).toBe(401);
    expect(await book()).toEqual(cameIn);
    // Asking for the menu does note it.
    await ask('GET');
    expect(await book()).not.toEqual(cameIn);
  });

  /** The first the tablet says after a cut: its payments, and the orders cancelled in it. */
  const back = async (...sales: readonly object[]): Promise<void> => {
    const discounts = sales.map((sent) => offlineSaleSchema.parse(sent)).map((sale) => (sale.kind === 'order' ? { key: hashSecret(sale.secret), offPaise: 0 } : { key: sale.key, offPaise: offPaise(sale) }));
    const request = new Request('http://localhost:3000/api/studio/counter/visit', { method: 'POST', headers: { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', cookie: `mt_counter=${jar.get('mt_counter')}` }, body: JSON.stringify({ what: 'back', discounts }) });
    expect((await VISIT(request)).status).toBe(200);
  };
  const LONG_CUT = 40;
  const REFUSED = [409, 'discount'];

  /** Who the sale names, who was in when the internet dropped, who is in when it is sent, who was there before if they were picked by name, and whether the discount is taken. */
  const CASES: readonly (readonly [Name, Name | null, Name, readonly (Name | null)[] | undefined, boolean])[] = [
    ['manager', 'manager', 'manager', undefined, true],
    ['manager', 'manager', 'cashier', undefined, true],
    ['owner', 'owner', 'cashier', undefined, true],
    // The name was changed on the tablet. Who comes in before it is sent doesn't make it true.
    ['manager', 'cashier', 'cashier', undefined, false],
    ['manager', 'cashier', 'manager', undefined, false],
    ['owner', 'manager', 'manager', undefined, false],
    ['manager', null, 'manager', undefined, false],
    ['cashier', 'cashier', 'manager', undefined, false],
    // Picked by name: nobody showed it was them.
    ['manager', 'cashier', 'manager', ['cashier'], false],
    ['manager', 'manager', 'manager', ['manager', 'cashier'], false],
    ['owner', 'manager', 'owner', ['manager'], false],
  ];
  it.each(CASES)('a discount by %s, with %s in at the drop, sent by %s and picked after %j: %s', async (maker, atDrop, sender, before, isTaken) => {
    if (atDrop) await comeIn(atDrop);
    const order = sold();
    const payment = tenthOff(order);
    pass(LONG_CUT);
    await back(payment);
    await comeIn(sender);
    expect(await send(order)).toEqual([200, undefined]);
    const beside = { madeById: people[maker].id, pickedAfter: before?.map((name) => name && people[name].id) };
    expect(await send(payment, beside)).toEqual(isTaken ? [200, undefined] : REFUSED);
    const bills = await storedBills(cafe.id);
    expect(bills).toHaveLength(isTaken ? 1 : 0);
    if (isTaken) return expect(bills[0]).toMatchObject({ discount: { by: { id: people[maker].id } } });
    // The money is never lost: someone who may can say yes, and the bill says who did.
    await comeIn('manager');
    expect(await send(payment, { ...beside, allowedById: people.manager.id })).toEqual([200, undefined]);
    const withYes = [{ allowedBy: { id: people.manager.id }, discount: { by: { id: people[maker].id } } }];
    expect(await storedBills(cafe.id)).toMatchObject(withYes);
    // The answer was lost, and the yes with it. It is in already.
    await comeIn('cashier');
    expect(await send(payment, beside)).toEqual([200, undefined]);
    expect(await storedBills(cafe.id)).toMatchObject(withYes);
  });

  it('needs a look at a discount we hear of only when it is sent, or only after the next one came in', async () => {
    await comeIn('manager');
    const [order, late] = [sold(), sold()];
    const [payment, latePayment] = [tenthOff(order), tenthOff(late)];
    pass(LONG_CUT);
    await comeIn('cashier');
    for (const one of [order, late]) await send(one);
    expect(await send(payment, { madeById: people.manager.id })).toEqual(REFUSED);
    await back(latePayment);
    expect(await send(latePayment, { madeById: people.manager.id })).toEqual(REFUSED);
    expect(await storedBills(cafe.id)).toEqual([]);
  });

  it('keeps the first word on a discount: telling us again changes neither who was in nor how much it was', async () => {
    await comeIn('cashier');
    const order = sold();
    const payment = tenthOff(order);
    const bigger = { ...payment, discount: { ...payment.discount, value: 50 }, payments: [{ method: 'cash', paise: 6_000 }] };
    pass(LONG_CUT);
    await back(payment);
    await comeIn('manager');
    await send(order);
    for (const again of [payment, bigger]) {
      await back(again);
      expect(await send(again, { madeById: people.manager.id })).toEqual(REFUSED);
    }
    // A manager's own, made bigger on the tablet after we heard of it.
    const theirs = sold();
    const small = tenthOff(theirs);
    await back(small);
    await send(theirs);
    expect(await send({ ...bigger, key: small.key, orders: small.orders }, { madeById: people.manager.id })).toEqual(REFUSED);
    expect(await send(small, { madeById: people.manager.id })).toEqual([200, undefined]);
  });

  it('puts nothing in the name of someone whose visit ended while the counter had internet', async () => {
    await comeIn('manager');
    pass(LONG_CUT);
    // It asks while it is locked, so this was no cut.
    expect((await ask('GET')).code).toBe('nobody-in');
    const order = sold();
    const payment = tenthOff(order);
    await back(payment);
    await comeIn('cashier');
    await send(order);
    expect(await send(payment, { madeById: people.manager.id })).toEqual(REFUSED);
  });

  it('gives no discount to a name without a PIN, also while cashiers may give them and the tablet leaves out that they were picked', async () => {
    await changeOrdering(cafe, { staffDiscounts: true });
    const [order, other] = [sold(), sold()];
    const [nobodys, cashiers] = [tenthOff(order), tenthOff(other)];
    pass(LONG_CUT);
    await back(nobodys);
    await comeIn('cashier');
    for (const one of [order, other]) await send(one);
    for (const beside of [{}, { madeById: people.cashier.id }, { madeById: people.cashier.id, pickedAfter: [null] }, { madeById: people.cashier.id, pickedAfter: [people.manager.id] }]) expect(await send(nobodys, beside)).toEqual(REFUSED);
    // A cashier who was in with a PIN may, unless they were picked again later.
    await back(cashiers);
    expect(await send(cashiers, { madeById: people.cashier.id, pickedAfter: [people.manager.id] })).toEqual(REFUSED);
    expect(await send(cashiers, { madeById: people.cashier.id })).toEqual([200, undefined]);
  });

  it('needs a look at a discount from a counter that someone sends from their own sign-in', async () => {
    await comeIn('manager');
    const order = sold();
    const payment = tenthOff(order);
    await back(payment);
    jar.clear();
    jar.set('mt_session', people.manager.session);
    await send(order);
    expect(await send(payment, { madeById: people.manager.id })).toEqual(REFUSED);
    expect(await send(payment, { madeById: people.manager.id, allowedById: people.manager.id })).toEqual([200, undefined]);
  });

  describe('the name on a payment', () => {
    const who = (name: Name) => ({ id: people[name].id, name: `The ${name}` });
    const named = (name: Name) => ({ kind: 'person', ...who(name) });
    const tookLast = async () => (await loadBill(cafe.restaurant, String((await storedBills(cafe.id)).at(-1)?.id), true))?.who?.payments;

    it('is confirmed for whoever was in when the internet dropped, whoever sends it', async () => {
      await comeIn('cashier');
      const order = sold();
      const payment = paidFor(order);
      pass(LONG_CUT);
      await back(payment);
      await comeIn('manager');
      await send(order);
      await send(payment, { madeById: people.cashier.id });
      expect(await tookLast()).toEqual([named('cashier')]);
    });

    it.each(['manager', 'cashier'] as const)('isn’t confirmed when our record names someone else, and keeps them, also when the %s sends it', async (sender) => {
      await comeIn('cashier');
      const [order, other] = [sold(), sold()];
      const [payment, otherPayment] = [paidFor(order), paidFor(other)];
      await back(payment, otherPayment);
      // Changed on the tablet after we heard of it, for the manager to send.
      await comeIn(sender);
      for (const one of [order, other]) await send(one);
      const unconfirmed = [{ ...named('manager'), sentBy: who(sender), noted: who('cashier') }];
      expect(await send(payment, { madeById: people.manager.id })).toEqual([200, undefined]);
      expect(await tookLast()).toEqual(unconfirmed);
      // Nor does leaving out the counter help.
      expect(await send(otherPayment, { madeById: people.manager.id, counterId: undefined })).toEqual([200, undefined]);
      expect(await tookLast()).toEqual(unconfirmed);
    });

    it('isn’t confirmed for whoever sends it either when we hear of it only then', async () => {
      await comeIn('manager');
      const order = sold();
      await send(order);
      expect(await send(paidFor(order), { madeById: people.manager.id })).toEqual([200, undefined]);
      expect(await tookLast()).toEqual([{ ...named('manager'), sentBy: who('manager') }]);
    });

    it('still keeps whoever we noted once they have left', async () => {
      await comeIn('cashier');
      const order = sold();
      const payment = paidFor(order);
      await back(payment);
      await getAccountsRepository().removePerson(cafe.id, people.cashier.id);
      await comeIn('manager');
      await send(order);
      await send(payment, { madeById: people.manager.id });
      expect(await tookLast()).toEqual([{ ...named('manager'), sentBy: who('manager'), noted: { id: people.cashier.id, name: null } }]);
    });

    it('is confirmed for whoever sends it from their own sign-in, and not when it was made at a counter', async () => {
      const [order, other] = [sold(), sold()];
      jar.clear();
      jar.set('mt_session', people.manager.session);
      for (const one of [order, other]) await send(one, { counterId: undefined });
      await send(paidFor(order), { madeById: people.manager.id, counterId: undefined });
      expect(await tookLast()).toEqual([named('manager')]);
      await send(paidFor(other), { madeById: people.manager.id });
      expect(await tookLast()).toEqual([{ ...named('manager'), sentBy: who('manager') }]);
    });

    it('goes by the same record on a cancellation', async () => {
      await comeIn('cashier');
      const [own, renamed, unheard] = [sold(), sold(), sold()].map((order) => ({ ...order, cancelled: true }));
      await back(own, renamed);
      await comeIn('manager');
      await send(own, { cancelledById: people.cashier.id });
      await send(renamed, { cancelledById: people.manager.id });
      await send(unheard, { cancelledById: people.manager.id });
      const { done } = await loadOrdersToday(cafe.restaurant, now(), true);
      const expected = [named('cashier'), { ...named('manager'), sentBy: who('manager'), noted: who('cashier') }, { ...named('manager'), sentBy: who('manager') }];
      expect(done).toHaveLength(expected.length);
      expect(done.map((row) => row.who?.cancelledBy)).toEqual(expect.arrayContaining(expected));
    });

    it('says that someone was picked without a PIN, on the order and on the bill, and who was in before', async () => {
      await comeIn('manager');
      const order = sold();
      const payment = paidFor(order);
      await back(payment);
      const beside = { madeById: people.cashier.id, pickedAfter: [people.manager.id] };
      await send(order, beside);
      await send(payment, beside);
      const picked = { ...named('cashier'), isPicked: true };
      expect(await tookLast()).toEqual([{ ...picked, sentBy: who('manager'), noted: who('manager') }]);
      expect((await getOrdersRepository().bySecret(hashSecret(order.secret), now()))?.placedBy).toEqual(picked);
    });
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
    // The order keeps who said yes as well: it can be paid anywhere.
    const saidYes = async () => (await loadOrdersToday(cafe.restaurant, now(), true)).done.map(({ who }) => (who?.allowed?.kind === 'person' ? who.allowed.id : null));
    expect((await saidYes()).sort()).toEqual([null, people.manager.id].sort());
    expect(await send(payment)).toEqual([409, 'stopped-counter']);
    expect(await storedBills(cafe.id)).toHaveLength(1);
    expect(await send(payment, { madeById: people.cashier.id, allowedById: people.manager.id })).toEqual([200, undefined]);
    // There was no discount on it, and the bill keeps who said yes all the same.
    const bills = await storedBills(cafe.id);
    expect(bills.map(({ allowedBy, discount }) => [(allowedBy as { id: string } | undefined)?.id, discount])).toEqual([[undefined, null], [people.manager.id, null]]);
  });

  describe('whatever a sale from a browser whose counter was stopped says of itself', () => {
    const STOPPED = [409, 'stopped-counter'];
    const signIn = async (who: Name): Promise<void> => {
      const { session } = people[who];
      const access = await getAccountsRepository().access(session, now());
      expect(await signInHere(access, session, '2027-01-31T00:00:00.000Z')).toBe(true);
    };
    const setUpAgain = async (): Promise<void> => {
      const token = await getOrderingRepository().addCounter(cafe.id, now());
      at = (await getOrderingRepository().findCounter(token)) as At;
      jar.set('mt_counter', token);
    };
    /** Without the counter it was made at, and without who made it or in the owner's name. */
    const tampered = (): readonly object[] => [{ counterId: undefined }, { counterId: undefined, madeById: people.owner.id }];

    it.each(['on itself', 'elsewhere'] as const)('needs a yes, when it was stopped %s', async (where) => {
      await comeIn('cashier');
      if (where === 'elsewhere') await stopCounter(cafe.id, at.counterId);
      await signIn('owner');
      const order = sold();
      const free = { ...paidFor(order), discount: { kind: 'percent', value: 100, reason: 'Friend' }, payments: [] };
      const yes = { ...tampered()[1], allowedById: people.owner.id };
      for (const beside of tampered()) expect(await send(order, beside)).toEqual(STOPPED);
      expect(await send(order, yes)).toEqual([200, undefined]);
      for (const beside of tampered()) for (const sale of [free, paidFor(order)]) expect(await send(sale, beside)).toEqual(STOPPED);
      expect(await storedBills(cafe.id)).toEqual([]);
      expect(await send(free, yes)).toEqual([200, undefined]);
      expect(await storedBills(cafe.id)).toMatchObject([{ allowedBy: { id: people.owner.id } }]);
      const cash = { ...sold(), cancelled: true };
      await send(cash, { ...yes, cancelledById: people.owner.id });
      expect((await getOrdersRepository().bySecret(hashSecret(cash.secret), now()))?.cancelledBy).toMatchObject({ id: people.owner.id, sentBy: { id: people.owner.id } });
      // After a lost reply it says the same again, without another yes.
      expect([await send(order, tampered()[0]), await send(free, tampered()[0])]).toEqual([[200, undefined], [200, undefined]]);
      expect(await storedBills(cafe.id)).toHaveLength(1);
    });

    it('needs one for the old sales also once the browser is a counter again, and not for its new ones', async () => {
      await comeIn('cashier');
      await signIn('owner');
      // No sale can be later than that.
      expect([...jar.keys()].map((name) => keptFor.get(name))).toContain(7 * 24 * 60 * 60);
      await setUpAgain();
      await comeIn('manager');
      for (const beside of tampered()) expect(await send(sold(), beside)).toEqual(STOPPED);
      expect(await send(sold())).toEqual([200, undefined]);
    });

    it('needs none where nothing was stopped: what waited from before it was a counter goes in', async () => {
      await comeIn('cashier');
      expect(await send(sold(), { counterId: undefined })).toEqual([200, undefined]);
    });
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
