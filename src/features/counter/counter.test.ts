import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { getAccountsRepository } from '@/features/accounts/repository';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { MINUTE, openCafe, pass, setClock, START, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import { getScreensRepository } from '@/features/screens/repository';
import { generateToken } from '@/features/screens/tokens';
import { MOST_CUT_DISCOUNTS, type PinAnswer, type VisitRequest } from './contract';
import { getCounterRepository } from './repository';
import { lastInWhenCut, lockedHere, tapped, whoIsIn } from './who-is-in';

/** The shared counter through its real routes and actions, on both kinds of storage (MT-118, checks 6, 8 and 20). */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<{ NextRequest: typeof NextRequest }>()), connection: async () => undefined, after: () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
/** This browser's cookies, with how each was set. */
const jar = vi.hoisted(() => new Map<string, { readonly value: string; readonly options?: object }>());
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({
    get: (name: string) => jar.get(name) && { name, value: jar.get(name)?.value },
    set: (name: string, value: string, options: object) => void jar.set(name, { value, options }),
    delete: (name: string) => void jar.delete(name),
  }),
}));
const { POST: setUp } = await import('@/app/api/studio/counter/route');
const { POST: pair } = await import('@/app/api/pairing/[code]/route');
const { POST: visit } = await import('@/app/api/studio/counter/visit/route');
const { newPinAction, pickMyPinAction, stopCounterAction } = await import('@/app/studio/counter/actions');
const { loadCounter, loadCounters, loadPins } = await import('./studio');
const { currentAccess, hasRestaurant } = await import('@/features/accounts/session');

const PAGE = { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' };
let phones = 9_600_000_000;

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('the shared counter, on %s', (store) => {
  let cafe: Cafe;
  let you: string;
  let ravi: string;
  let asha: string;
  const said: string[] = [];
  const now = (): Date => new Date();

  const add = async (name: string | undefined, restaurantId = cafe.id): Promise<string> => {
    const accounts = getAccountsRepository();
    const phone = { channel: 'phone', value: `+91${(phones += 1)}` } as const;
    await accounts.addPerson(restaurantId, phone, 'staff', now(), name);
    const started = await accounts.startSignIn(phone, now());
    if (started.status === 'sent') await accounts.verifySignIn(started.challengeId, started.code, now());
    return (await accounts.team(restaurantId)).members.find((member) => member.phone === phone.value)?.userId ?? '';
  };
  const send = async (body: unknown, headers: Record<string, string> = PAGE): Promise<{ readonly status: number; readonly data: unknown; readonly text: string }> => {
    const cookie = [...jar].map(([name, { value }]) => `${name}=${value}`).join('; ');
    const response = await visit(new Request('http://localhost:3000/api/studio/counter/visit', { method: 'POST', headers: { ...headers, cookie }, body: JSON.stringify(body) }));
    const text = await response.text();
    said.push(text);
    return { status: response.status, data: (JSON.parse(text) as { data?: unknown }).data, text };
  };
  const ask = async (asked: VisitRequest): Promise<unknown> => (await send(asked)).data;
  const enter = (userId: string, pin: string): Promise<PinAnswer> => ask({ what: 'enter', userId, pin }) as Promise<PinAnswer>;
  const makeThis = async (headers: Record<string, string> = PAGE): Promise<number> => (await setUp(new Request('http://localhost:3000/api/studio/counter', { method: 'POST', headers }))).status;
  const key = (): string => jar.get('mt_counter')?.value ?? '';
  const here = async (): Promise<string | null> => (await whoIsIn(key(), now()))?.person?.userId ?? null;
  /** As the owner on their own phone, for one thing. */
  const asOwner = async <T,>(run: () => Promise<T>): Promise<T> => {
    const before = [...jar];
    jar.clear();
    jar.set('mt_session', { value: ownerSession });
    const result = await run();
    jar.clear();
    for (const [name, cookie] of before) jar.set(name, cookie);
    return result;
  };
  let ownerSession = '';
  const firstPin = async (userId: string): Promise<string> => {
    const state = await asOwner(() => newPinAction(userId));
    if (!state.pin) throw new Error(state.message);
    return state.pin;
  };
  const ownPin = async (userId: string, pin: string): Promise<void> => {
    expect(await enter(userId, await firstPin(userId))).toEqual({ status: 'pick-own' });
    expect(await ask({ what: 'pick-own', userId, pin })).toEqual({ why: null });
  };
  const other = (pin: string): string => String((Number(pin) + 1) % 10_000).padStart(4, '0');

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    await openStorage(store);
    said.length = 0;
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((line: string) => void said.push(line));
    cafe = await openCafe();
    jar.clear();
    jar.set('mt_session', { value: cafe.token });
    you = (await getAccountsRepository().team(cafe.id)).members[0].userId;
    await getAccountsRepository().changePerson(cafe.id, you, { name: 'Meera' });
    // The owner's phone is another browser with a session of its own.
    const owner = (await getAccountsRepository().team(cafe.id)).members[0];
    const started = await getAccountsRepository().startSignIn(owner.phone ? { channel: 'phone', value: owner.phone } : { channel: 'email', value: owner.email ?? '' }, new Date(START + 2 * MINUTE));
    const verified = started.status === 'sent' && (await getAccountsRepository().verifySignIn(started.challengeId, started.code, new Date(START + 2 * MINUTE)));
    if (!verified || verified.status !== 'signed-in') throw new Error('expected to sign in');
    ownerSession = verified.token;
    ravi = await add('Ravi');
    asha = await add('Asha');
  }, 60_000);

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await closeStorage();
  });

  it('is made by an owner with a PIN of their own, who is signed out there', async () => {
    expect(await makeThis()).toBe(409);
    expect((await pickMyPinAction('1234')).status).toBe('error');
    expect((await pickMyPinAction('12a4')).status).toBe('error');
    expect(await pickMyPinAction('4826')).toMatchObject({ status: 'ok' });
    expect(await makeThis({})).toBe(403);
    expect(await makeThis({ ...PAGE, 'sec-fetch-site': 'cross-site' })).toBe(403);
    const session = jar.get('mt_session')?.value ?? '';
    expect(await makeThis()).toBe(200);
    expect(jar.has('mt_session')).toBe(false);
    expect(await getAccountsRepository().access(session, now())).toBeNull();
    expect(jar.get('mt_counter')?.options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
    // Nobody is in, and the owner's PIN lets them.
    expect(await loadCounter()).toEqual({
      restaurant: cafe.restaurant.name,
      people: [{ userId: you, name: 'Meera', job: 'owner', hasPin: true }, { userId: ravi, name: 'Ravi', job: 'staff', hasPin: false }, { userId: asha, name: 'Asha', job: 'staff', hasPin: false }],
      here: null,
    });
    expect(await makeThis()).toBe(401);
    expect(await enter(you, '4826')).toEqual({ status: 'in' });
    expect(await loadCounter()).toMatchObject({ here: { userId: you, name: 'Meera' } });
  });

  describe('once it is made', () => {
    beforeEach(async () => {
      await pickMyPinAction('4826');
      expect(await makeThis()).toBe(200);
    });

    it('lets someone in with their own PIN, which they pick after the first one', async () => {
      const first = await firstPin(ravi);
      expect(first).toMatch(/^\d{4}$/);
      expect(await enter(ravi, first)).toEqual({ status: 'pick-own' });
      expect(await here()).toBeNull();
      for (const [pin, why] of [['1234', /easy/], ['7777', /easy/], [first, /given/]] as const) expect(await ask({ what: 'pick-own', userId: ravi, pin })).toEqual({ why: expect.stringMatching(why) });
      expect(await ask({ what: 'pick-own', userId: asha, pin: '9072' })).toEqual({ why: expect.stringContaining('start again') });
      expect(await ask({ what: 'pick-own', userId: ravi, pin: '9072' })).toEqual({ why: null });
      expect(await here()).toBe(ravi);
      expect(await enter(ravi, first)).toEqual({ status: 'wrong', oneLeft: false });
      // A wrong try doesn't put out whoever is in, and a second pick isn't a way to change a PIN.
      expect(await here()).toBe(ravi);
      expect(await ask({ what: 'pick-own', userId: ravi, pin: '5555' })).toEqual({ why: expect.stringContaining('start again') });
      expect(await enter(you, '4826')).toEqual({ status: 'in' });
      expect(await here()).toBe(you);
      await ask({ what: 'leave' });
      expect(await here()).toBeNull();
    });

    it('locks one person after five wrong ones, also on another counter, and tells the owner', async () => {
      await ownPin(ravi, '9072');
      await ask({ what: 'leave' });
      for (const oneLeft of [false, false, false, true]) expect(await enter(ravi, '0000')).toEqual({ status: 'wrong', oneLeft });
      expect(await enter(ravi, '0000')).toEqual({ status: 'locked', until: '1:05 pm' });
      expect(await enter(ravi, '9072')).toEqual({ status: 'locked', until: '1:05 pm' });
      expect(await enter(you, '4826')).toEqual({ status: 'in' });
      const token = await getOrderingRepository().addCounter(cafe.id, now());
      jar.set('mt_counter', { value: token });
      expect(await enter(ravi, '9072')).toEqual({ status: 'locked', until: '1:05 pm' });
      const pins = () => asOwner(async () => {
        const access = await currentAccess();
        return hasRestaurant(access) ? loadPins(access, now()) : null;
      });
      expect(await pins()).toEqual({ [you]: { pin: 'own' }, [ravi]: { pin: 'own', trouble: '5 wrong PINs at 1:00 pm. Locked until 1:05 pm.' } });
      pass(5);
      expect(await enter(ravi, '9072')).toEqual({ status: 'in' });
      expect(await pins()).toMatchObject({ [ravi]: { trouble: '5 wrong PINs at 1:00 pm.' } });
      expect(said.filter((line) => line.includes('counter.locked'))).toHaveLength(1);
    });

    it('puts out whoever was in when an owner makes them a new PIN, and opens a lock', async () => {
      await ownPin(ravi, '9072');
      const fresh = await firstPin(ravi);
      expect(await here()).toBeNull();
      expect(await enter(ravi, '9072')).toEqual({ status: 'wrong', oneLeft: false });
      for (let index = 0; index < 4; index += 1) await enter(ravi, other(fresh));
      expect(await enter(ravi, fresh)).toMatchObject({ status: 'locked' });
      expect(await enter(ravi, await firstPin(ravi))).toEqual({ status: 'pick-own' });
    });

    it('doesn’t know someone who was removed, also when they come back', async () => {
      await ownPin(ravi, '9072');
      const joined = (await getAccountsRepository().team(cafe.id)).members.find(({ userId }) => userId === ravi)?.addedAt;
      expect((await whoIsIn(key(), now()))?.person).toEqual({ userId: ravi, since: joined });
      const phone = (await getAccountsRepository().team(cafe.id)).members.find(({ userId }) => userId === ravi)?.phone ?? '';
      await getAccountsRepository().removePerson(cafe.id, ravi);
      expect(await loadCounter()).toMatchObject({ here: null });
      expect(await enter(ravi, '9072')).toEqual({ status: 'wrong', oneLeft: false });
      pass(1);
      await getAccountsRepository().addPerson(cafe.id, { channel: 'phone', value: phone }, 'staff', now(), 'Ravi');
      expect(await enter(ravi, '9072')).toEqual({ status: 'wrong', oneLeft: false });
      expect((await loadCounter())?.people.find(({ userId }) => userId === ravi)).toMatchObject({ hasPin: false });
      expect((await loadCounter())?.here).toBeNull();
    });

    it('answers the same for someone of another restaurant, someone unknown and someone without a PIN, and locks at twenty', async () => {
      const elsewhere = await openCafe();
      const theirs = (await getAccountsRepository().team(elsewhere.id)).members[0].userId;
      for (let index = 0; index < 19; index += 1) expect(await enter([theirs, 'nobody', asha, '__proto__'][index % 4], '4826')).toEqual({ status: 'wrong', oneLeft: false });
      expect(await enter(theirs, '4826')).toEqual({ status: 'device-locked', until: '1:15 pm' });
      expect(await enter(you, '4826')).toEqual({ status: 'device-locked', until: '1:15 pm' });
      expect(Object.keys((await getCounterRepository().book(cafe.id)).pins)).toEqual([you]);
      expect((await asOwner(() => newPinAction(theirs))).message).toBe('That person isn’t here any more.');
      const trouble = () => asOwner(async () => {
        const access = await currentAccess();
        return hasRestaurant(access) ? (await loadCounters(access, now()))?.map((row) => row.trouble) : null;
      });
      expect(await trouble()).toEqual(['20 wrong PINs at 1:00 pm. Locked until 1:15 pm.']);
      pass(15);
      expect(await trouble()).toEqual(['20 wrong PINs at 1:00 pm.']);
      expect(await enter(you, '4826')).toEqual({ status: 'in' });
      // Twenty PINs in a row, each slow to check on purpose.
    }, 20_000);

    it('lets go of whoever is in after 15 minutes without a tap', async () => {
      await enter(you, '4826');
      pass(14);
      await ask({ what: 'tapped' });
      pass(14);
      expect(await here()).toBe(you);
      const at = await whoIsIn(key(), now());
      if (at) await tapped(at, now());
      pass(15);
      expect(await here()).toBeNull();
      await ask({ what: 'tapped' });
      if (at) await tapped(at, now());
      expect(await here()).toBeNull();
    });

    it('remembers who was in when the internet dropped, also after the next one came in', async () => {
      await ownPin(ravi, '9072');
      await enter(you, '4826');
      const at = await whoIsIn(key(), now());
      if (!at) throw new Error('expected a counter');
      const giver = (discount: string, offPaise = 1_200): Promise<string | null> => lastInWhenCut(at, discount, offPaise, now());
      const back = (...keys: readonly string[]) => send({ what: 'back', discounts: keys.map((one) => ({ key: one, offPaise: 1_200 })) });
      pass(3 * 60);
      expect((await back('cut')).status).toBe(200);
      await enter(ravi, '9072');
      await back('cut', 'later');
      expect([await giver('cut'), await giver('later'), await giver('cut', 9_900), await giver('unheard')]).toEqual([you, ravi, null, null]);
      // The counter stays online and locks: nobody is the last one in for what comes after.
      await lockedHere(at, now());
      expect(await here()).toBe(ravi);
      pass(15);
      await lockedHere(at, now());
      await back('made up');
      expect(await giver('made up')).toBeNull();
      expect((await back(...Array.from({ length: MOST_CUT_DISCOUNTS + 1 }, (_, index) => `k${index}`))).status).toBe(422);
      expect((await back(...Array.from({ length: MOST_CUT_DISCOUNTS }, (_, index) => `${index}`.padStart(64, 'k')))).status).toBe(200);
    });

    it('is nothing to a browser without its key, and stops when an owner stops it', async () => {
      await enter(you, '4826');
      const [counter] = (await asOwner(async () => {
        const access = await currentAccess();
        return hasRestaurant(access) ? loadCounters(access, now()) : null;
      })) ?? [];
      expect(counter).toEqual({ counterId: expect.any(String), createdAt: now().toISOString(), usedAt: now().toISOString() });
      const token = key();
      for (const wrong of ['', 'x', generateToken()]) {
        jar.set('mt_counter', { value: wrong });
        expect((await send({ what: 'enter', userId: you, pin: '4826' })).status).toBe(401);
        expect(await loadCounter()).toBeNull();
      }
      jar.set('mt_counter', { value: token });
      expect((await send({ what: 'leave' }, {})).status).toBe(403);
      expect((await send({ what: 'enter', userId: you, pin: '48261' })).status).toBe(422);
      expect(await here()).toBe(you);
      expect(await asOwner(() => stopCounterAction(counter.counterId))).toMatchObject({ status: 'ok' });
      expect(await whoIsIn(token, now())).toBeNull();
      expect((await send({ what: 'enter', userId: you, pin: '4826' })).status).toBe(401);
      expect((await getCounterRepository().book(cafe.id)).counters).toEqual({});
    });

    it.each(['kiosk', 'tv'] as const)('stays the counter when another restaurant enters the code of a %s that it shows', async (kind) => {
      const stranger = await openCafe();
      const screens = getScreensRepository();
      const collect = async (restaurantId: string): Promise<unknown> => {
        const { code, deviceSecret } = await screens.startPairing(now());
        if (kind === 'kiosk') expect(await screens.claimPairingForDevice(code, { restaurantId, kind, name: 'Door', stationIds: null }, now())).toBe('claimed');
        else expect(await screens.claimPairing(code, restaurantId, (await screens.listScreens(restaurantId))[0].id, now())).toBe('claimed');
        const cookie = [...jar].map(([name, { value }]) => `${name}=${value}`).join('; ');
        const request = new Request(`http://localhost:3000/api/pairing/${code}`, { method: 'POST', headers: { ...PAGE, cookie }, body: JSON.stringify({ deviceSecret }) });
        return ((await (await pair(request, { params: Promise.resolve({ code }) })).json()) as { data: unknown }).data;
      };
      await enter(you, '4826');
      for (const { id } of [stranger, cafe]) await screens.createScreen(id, { name: 'Wall', layout: 'split', theme: 'paper', language: 'en' }, now());
      const has = async (): Promise<unknown> => [await getOrderingRepository().get(stranger.id), await screens.listScreens(stranger.id)];
      const before = await has();
      expect(await collect(stranger.id)).toEqual({ status: 'expired' });
      expect(await here()).toBe(you);
      expect(await has()).toEqual(before);
      // Its own restaurant may make it something else.
      expect(await collect(cafe.id)).toMatchObject({ status: 'paired' });
    });

    it('needs a name for a PIN, and never shows a number in its place', async () => {
      const nameless = await add(undefined);
      expect(await asOwner(() => newPinAction(nameless))).toEqual({ status: 'error', message: 'Give them a name first. The counter shows it.' });
      expect((await loadCounter())?.people.map(({ name }) => name)).toEqual(['Meera', 'Ravi', 'Asha']);
      expect(JSON.stringify(await loadCounter())).not.toMatch(/\+91|@/);
    });

    it('never says or logs a PIN or its hash', async () => {
      await ownPin(ravi, '9072');
      for (let index = 0; index < 5; index += 1) await enter(ravi, '3917');
      await send({ what: 'enter', userId: ravi, pin: 'x9072' });
      vi.spyOn(getCounterRepository().constructor.prototype as { update: () => Promise<never> }, 'update').mockRejectedValueOnce(new Error('No answer.'));
      expect((await send({ what: 'enter', userId: ravi, pin: '3917' })).status).toBe(500);
      const { salt, hash } = (await getCounterRepository().book(cafe.id)).pins[ravi];
      const all = [...said, JSON.stringify(await loadCounter()), JSON.stringify([...jar])].join('\n');
      for (const secret of ['9072', '3917', salt, hash]) expect(all.includes(secret)).toBe(false);
      expect(JSON.stringify(await getCounterRepository().book(cafe.id))).not.toMatch(/"(9072|3917)"/);
    });
  });
});
