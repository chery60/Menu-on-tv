import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { Role } from '@/features/accounts/roles';
import { STOP_HERE_PATH } from '@/features/counter/contract';
import { enter, goOut, makeFirstPin, setOwnPin, type At } from '@/features/counter/run';
import { getCounterRepository } from '@/features/counter/repository';
import { getMenusRepository } from '@/features/menu/repository';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { openCafe, pass, setClock, START, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';

/** Who a request from a shared counter is, and what that lets them do (MT-118, checks 6, 7 and 20), on both kinds of storage. */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<{ NextRequest: typeof NextRequest }>()), connection: async () => undefined, after: () => undefined }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  redirect: (to: string) => {
    throw new Error(`Sent to ${to}`);
  },
}));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));
const { currentAccess, requirePermission } = await import('@/features/accounts/session');
const { signOutAction, verifySignInAction } = await import('@/app/sign-in/actions');
const { default: SignInPage } = await import('@/app/sign-in/page');
const { editMenuAction, setSoldOutAction } = await import('@/app/studio/menu/actions');
const { setOrderingModeAction, saveBillDetailsAction } = await import('@/app/studio/orders/actions');
const { pickMyPinAction } = await import('@/app/studio/counter/actions');
const { addAtCounterAction, changePersonAction } = await import('@/app/studio/restaurant/actions');
const { GET: OFFLINE } = await import('@/app/api/studio/offline/route');
const { POST: VISIT } = await import('@/app/api/studio/counter/visit/route');
const { loadCounter } = await import('@/features/counter/studio');
const { lastInWhenCut } = await import('@/features/counter/who-is-in');
const { proxy } = await import('@/proxy');

const IDLE = { status: 'idle' } as const;
const NOBODY = 'Nobody is in here. Tap your name first, then try again.';
const form = (fields: Record<string, string>): FormData => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};
let phones = 9_500_000_000;

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('someone at the shared counter, on %s', (store) => {
  let cafe: Cafe;
  let at: At;
  let owner: string;
  const now = (): Date => new Date();
  const accounts = () => getAccountsRepository();

  const add = async (name: string, role: Role, restaurantId = cafe.id): Promise<{ readonly userId: string; readonly session: string }> => {
    const phone = { channel: 'phone', value: `+91${(phones += 1)}` } as const;
    await accounts().addPerson(restaurantId, phone, role, now(), name);
    const started = await accounts().startSignIn(phone, now());
    const verified = started.status === 'sent' && (await accounts().verifySignIn(started.challengeId, started.code, now()));
    if (!verified || verified.status !== 'signed-in') throw new Error('expected to sign in');
    return { userId: verified.userId, session: verified.token };
  };
  const comeIn = async (userId: string, pin = '4826'): Promise<void> => {
    await setOwnPin(cafe.id, userId, pin);
    expect(await enter(at, userId, pin, now())).toEqual({ status: 'in' });
  };
  const addCategory = (name: string) => editMenuAction({ type: 'add-category', name, nameHi: '' });
  const pause = () => setOrderingModeAction('paused');

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    owner = (await accounts().team(cafe.id)).members[0].userId;
    await accounts().changePerson(cafe.id, owner, { name: 'Meera' });
    const token = await getOrderingRepository().addCounter(cafe.id, now());
    at = (await getOrderingRepository().findCounter(token)) as At;
    jar.clear();
    jar.set('mt_counter', token);
  }, 60_000);

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await closeStorage();
  });

  it.each(['owner', 'manager', 'cashier', 'kitchen', 'staff'] as const)('lets a %s change their own PIN from their own sign-in and nobody else’s, and not at the counter', async (role) => {
    const [ravi, asha] = [await add('Ravi', role), await add('Asha', role)];
    for (const { userId } of [ravi, asha]) await setOwnPin(cafe.id, userId, '4826');
    const counter = jar.get('mt_counter') ?? '';
    jar.clear();
    jar.set('mt_session', ravi.session);
    expect(await pickMyPinAction('7391')).toEqual({ status: 'ok' });
    expect((await pickMyPinAction('1234')).status).toBe('error');
    // Anything more that is sent says nothing about whose it is.
    expect(await (pickMyPinAction as (...args: readonly unknown[]) => Promise<unknown>)('7391', asha.userId)).toEqual({ status: 'ok' });
    jar.set('mt_counter', counter);
    expect(await enter(at, asha.userId, '7391', now())).toMatchObject({ status: 'wrong' });
    expect(await enter(at, ravi.userId, '7391', now())).toEqual({ status: 'in' });
    // Whoever walks up while Ravi is still in can't make his PIN theirs.
    expect(await pickMyPinAction('6150')).toEqual({ status: 'error', message: 'You can’t change your PIN here. Sign in on your own phone to change it.' });
    await goOut(at);
    expect(await enter(at, ravi.userId, '7391', now())).toEqual({ status: 'in' });
  });

  it('asks someone without a name to get one before they pick a PIN', async () => {
    const { userId, session } = await add('Ravi', 'cashier');
    await accounts().changePerson(cafe.id, userId, { name: '' });
    jar.clear();
    jar.set('mt_session', session);
    expect(await pickMyPinAction('7391')).toEqual({ status: 'error', message: 'The counter shows your name, so you need one first. An owner adds it under Restaurant.' });
  });

  it('can do nothing until someone is in, and is sent to the names', async () => {
    expect(await currentAccess()).toBeNull();
    expect(await pause()).toEqual({ status: 'error', message: NOBODY });
    expect(await addCategory('Snacks')).toMatchObject({ ok: false, message: NOBODY });
    const offline = await OFFLINE(new Request('http://localhost:3000/api/studio/offline'));
    expect(offline.status).toBe(401);
    expect(await offline.json()).toEqual({ success: false, error: NOBODY, code: 'nobody-in' });
    await expect(requirePermission('/studio/orders?pay=1', 'orders.see')).rejects.toThrow('Sent to /studio/counter?next=%2Fstudio%2Forders%3Fpay%3D1');
  });

  it('is whoever is in, by their job from their next tap, whoever else signed in here', async () => {
    const ravi = await add('Ravi', 'cashier');
    const asha = await add('Asha', 'manager');
    jar.set('mt_session', cafe.token);
    await comeIn(ravi.userId);
    expect(await currentAccess()).toMatchObject({ user: { id: ravi.userId }, role: 'cashier', name: 'Ravi', restaurant: { id: cafe.id }, counterId: at.counterId });
    expect(await addCategory('Snacks')).toMatchObject({ ok: false, message: 'You can’t do that with your job. Ask an owner or a manager.' });
    await accounts().changePerson(cafe.id, ravi.userId, { role: 'manager' });
    expect(await addCategory('Snacks')).toMatchObject({ ok: true });
    await comeIn(asha.userId, '7305');
    expect(await currentAccess()).toMatchObject({ user: { id: asha.userId } });
    await goOut(at);
    expect(await pause()).toEqual({ status: 'error', message: NOBODY });
  });

  it('gives an owner a manager’s rights, and their own again on their own phone', async () => {
    await comeIn(owner);
    expect(await currentAccess()).toMatchObject({ user: { id: owner }, role: 'manager' });
    expect(await addCategory('Snacks')).toMatchObject({ ok: true });
    expect(await saveBillDetailsAction({} as never)).toMatchObject({ status: 'error', message: expect.stringMatching(/Only an owner/) });
    expect(await changePersonAction(IDLE, form({ id: owner, name: 'Mine' }))).toMatchObject({ status: 'error', message: expect.stringMatching(/Only an owner/) });
    expect(((await (await OFFLINE(new Request('http://localhost:3000/api/studio/offline'))).json()) as { data: object }).data).toMatchObject({ isOwner: false, canDiscount: true, canSortOut: true });
    jar.clear();
    jar.set('mt_session', cafe.token);
    const access = await currentAccess();
    expect(access).toMatchObject({ user: { id: owner }, role: 'owner' });
    expect(access).not.toHaveProperty('counterId');
  });

  it('is nobody once they left the restaurant, also when they are at another one or come back', async () => {
    const ravi = await add('Ravi', 'staff');
    await comeIn(ravi.userId);
    const elsewhere = await openCafe();
    await accounts().removePerson(cafe.id, ravi.userId);
    pass(1);
    const phone = (await accounts().read()).users.find(({ id }) => id === ravi.userId)?.phone ?? '';
    await accounts().addPerson(elsewhere.id, { channel: 'phone', value: phone }, 'owner', now(), 'Ravi');
    expect(await currentAccess()).toBeNull();
    await accounts().addPerson(cafe.id, { channel: 'phone', value: phone }, 'staff', now(), 'Ravi');
    expect(await currentAccess()).toBeNull();
    expect(await pause()).toEqual({ status: 'error', message: NOBODY });
  });

  it('stays in with each action, and not because a page or the offline copy was read', async () => {
    await comeIn(owner);
    pass(14);
    expect(await pause()).toMatchObject({ status: 'ok' });
    pass(14);
    expect(await addCategory('Snacks')).toMatchObject({ ok: true });
    pass(14);
    await requirePermission('/studio/orders', 'orders.see');
    expect((await OFFLINE(new Request('http://localhost:3000/api/studio/offline'))).status).toBe(200);
    pass(1);
    expect(await currentAccess()).toBeNull();
    expect(await pause()).toEqual({ status: 'error', message: NOBODY });
  });

  describe('while its screen is locked in the browser', () => {
    const visit = async (what: object): Promise<number> => {
      const headers = { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', cookie: `mt_counter=${jar.get('mt_counter')}; mt_counter_locked=1` };
      return (await VISIT(new Request('http://localhost:3000/api/studio/counter/visit', { method: 'POST', headers, body: JSON.stringify(what) }))).status;
    };
    const offline = async (): Promise<number> => (await OFFLINE(new Request('http://localhost:3000/api/studio/offline'))).status;

    it('is nobody to every page, action, plain form and the offline copy, and the same person again once it isn’t', async () => {
      await comeIn(owner);
      jar.set('mt_counter_locked', '1');
      expect(await currentAccess()).toBeNull();
      expect(await loadCounter()).toMatchObject({ here: null, people: [{ name: 'Meera' }] });
      await expect(requirePermission('/studio/orders', 'orders.see')).rejects.toThrow('Sent to /studio/counter?next=%2Fstudio%2Forders');
      expect(await pause()).toEqual({ status: 'error', message: NOBODY });
      // "Sold out" under Today is a plain form, so it works before any script has run.
      const menuNow = async () => (await getMenusRepository().get(cafe.id, now())).categories;
      const before = await menuNow();
      expect(await setSoldOutAction(IDLE, form({ itemId: 'dosa', soldOut: 'true' }))).toEqual({ status: 'error', message: NOBODY });
      expect(await menuNow()).toEqual(before);
      expect(await offline()).toBe(401);
      jar.delete('mt_counter_locked');
      expect(await currentAccess()).toMatchObject({ user: { id: owner }, role: 'manager' });
      expect(await loadCounter()).toMatchObject({ here: { userId: owner } });
      expect([await offline(), (await pause()).status]).toEqual([200, 'ok']);
      expect(await setSoldOutAction(IDLE, form({ itemId: 'dosa', soldOut: 'true' }))).toMatchObject({ status: 'ok' });
      expect(await menuNow()).not.toEqual(before);
    });

    it('still notes who was in when the internet dropped, and puts them out', async () => {
      await comeIn(owner);
      pass(40);
      jar.set('mt_counter_locked', '1');
      expect(await visit({ what: 'back', discounts: [{ key: 'k', offPaise: 500 }] })).toBe(200);
      expect(await lastInWhenCut(at, 'k', 500, now())).toBe(owner);
      expect(await visit({ what: 'leave' })).toBe(200);
      // A browser that lost the mark doesn't open as whoever was in before either.
      jar.delete('mt_counter_locked');
      expect(await currentAccess()).toBeNull();
      await expect(requirePermission('/studio/orders', 'orders.see')).rejects.toThrow('Sent to /studio/counter');
    });

    it('opens with a right PIN and with nothing else', async () => {
      await comeIn(owner);
      const ravi = await add('Ravi', 'cashier');
      const first = await makeFirstPin(cafe.id, ravi.userId);
      jar.set('mt_counter_locked', '1');
      for (const what of [{ what: 'enter', userId: owner, pin: '4827' }, { what: 'enter', userId: ravi.userId, pin: first }, { what: 'pick-own', userId: ravi.userId, pin: first }, { what: 'tapped' }, { what: 'back', discounts: [] }]) {
        expect(await visit(what)).toBe(200);
        expect([what.what, await currentAccess()]).toEqual([what.what, null]);
      }
      expect(await visit({ what: 'pick-own', userId: ravi.userId, pin: '7391' })).toBe(200);
      expect(await currentAccess()).toMatchObject({ user: { id: ravi.userId } });
      jar.set('mt_counter_locked', '1');
      expect(await visit({ what: 'enter', userId: owner, pin: '4826' })).toBe(200);
      expect(await currentAccess()).toMatchObject({ user: { id: owner } });
    });

    it('puts nobody out in the book, and means nothing to a browser that isn’t a counter', async () => {
      const ravi = await add('Ravi', 'cashier');
      await comeIn(ravi.userId);
      pass(10);
      jar.set('mt_counter_locked', '1');
      expect(await offline()).toBe(401);
      expect(await visit({ what: 'back', discounts: [{ key: 'k', offPaise: 0 }] })).toBe(200);
      expect(await lastInWhenCut(at, 'k', 0, now())).toBe(ravi.userId);
      jar.delete('mt_counter');
      jar.set('mt_session', ravi.session);
      expect(await currentAccess()).toMatchObject({ user: { id: ravi.userId } });
    });
  });

  it('saves what they did when noting the tap fails', async () => {
    await comeIn(owner);
    vi.spyOn(getCounterRepository().constructor.prototype as { update: () => Promise<never> }, 'update').mockRejectedValue(new Error('No answer.'));
    expect(await pause()).toMatchObject({ status: 'ok' });
  });

  it('goes out with "Sign out", and the counter stays a counter', async () => {
    await comeIn(owner);
    await expect(signOutAction()).rejects.toThrow('Sent to /sign-in');
    expect(await currentAccess()).toBeNull();
    expect(await getOrderingRepository().findCounter(jar.get('mt_counter') ?? '')).toEqual(at);
  });

  it('is only whoever is signed in once the owner stopped the counter, or with a key that isn’t one', async () => {
    await comeIn(owner);
    jar.set('mt_session', cafe.token);
    for (const key of ['x', 'a'.repeat(43)]) {
      jar.set('mt_counter', key);
      expect(await currentAccess()).toMatchObject({ role: 'owner' });
      jar.delete('mt_session');
      expect(await pause()).toMatchObject({ message: 'You’ve been signed out. Sign in again, then try again.' });
      await expect(requirePermission('/studio', 'orders.see')).rejects.toThrow('Sent to /sign-in?next=%2Fstudio');
      jar.set('mt_session', cafe.token);
    }
  });

  describe('with "Stop using this as the counter"', () => {
    /** A code to the phone of someone who works there, typed on the counter itself. */
    const signInHere = async (userId: string) => {
      pass(1);
      const phone = (await accounts().read()).users.find(({ id }) => id === userId)?.phone ?? '';
      const started = await accounts().startSignIn({ channel: 'phone', value: phone }, now());
      if (started.status !== 'sent') throw new Error('expected a code');
      return verifySignInAction({ status: 'idle' }, form({ challengeId: started.challengeId, code: started.code }));
    };
    const key = () => jar.get('mt_counter') ?? '';

    it('is an ordinary browser with that owner signed in, whoever was in, and the key opens nothing', async () => {
      const ravi = await add('Ravi', 'cashier');
      await comeIn(ravi.userId);
      const before = key();
      await expect(signInHere(owner)).rejects.toThrow('Sent to /studio');
      expect([jar.has('mt_counter'), jar.has('mt_counter_stopped')]).toEqual([false, true]);
      expect(await getOrderingRepository().findCounter(before)).toBeNull();
      const access = await currentAccess();
      expect(access).toMatchObject({ user: { id: owner }, role: 'owner' });
      expect(access).not.toHaveProperty('counterId');
      jar.set('mt_counter', before);
      jar.delete('mt_session');
      expect(await currentAccess()).toBeNull();
    });

    it('stays the counter for anyone else, who isn’t signed in by it, and whoever is in stays in', async () => {
      const ravi = await add('Ravi', 'cashier');
      const others = [await add('Asha', 'manager'), await add('Old', 'staff'), await add('Elsewhere', 'owner', (await openCafe()).id)];
      await comeIn(ravi.userId);
      const sessions = (await accounts().read()).sessions.length;
      for (const { userId } of others) {
        expect(await signInHere(userId)).toEqual({ status: 'error', message: 'Only an owner of this restaurant can stop this counter. Ask one to sign in here.', needsNewCode: true });
        expect(jar.has('mt_session')).toBe(false);
        expect(await getOrderingRepository().findCounter(key())).toEqual(at);
      }
      expect((await accounts().read()).sessions).toHaveLength(sessions);
      expect(await currentAccess()).toMatchObject({ user: { id: ravi.userId } });
    });

    it('asks for a sign-in only when it was tapped', async () => {
      const open = async (query: Record<string, string>) => {
        const page = SignInPage({ searchParams: Promise.resolve(query) }) as { props: { children: { props: { children: { props: { children: { type: (props: object) => Promise<unknown>; props: object } } } } } } };
        const content = page.props.children.props.children.props.children;
        return content.type(content.props);
      };
      await expect(open({})).rejects.toThrow('Sent to /studio/counter?next=%2Fstudio');
      const way = Object.fromEntries(new URL(STOP_HERE_PATH, 'http://localhost').searchParams);
      expect(await open(way)).toMatchObject({ props: { next: '/studio' } });
      await comeIn(owner);
      expect(await open(way)).toMatchObject({ props: { next: '/studio' } });
      // No way around the PIN for a browser that is no counter, and nothing new for one that is signed in.
      jar.clear();
      jar.set('mt_session', cafe.token);
      await expect(open(way)).rejects.toThrow('Sent to /studio');
    });
  });

  it('opens the owner app’s address with the counter’s cookie alone', () => {
    const open = (cookie: string) => proxy(new NextRequest('http://localhost:3000/studio/orders', { headers: { cookie } })).headers.get('location');
    expect(open('')).toContain('/sign-in');
    expect(open('mt_counter=x')).toBeNull();
    expect(open('mt_session=x')).toBeNull();
  });

  describe('added only for the counter', () => {
    const asOwner = async <T,>(run: () => Promise<T>): Promise<T> => {
      const before = [...jar];
      jar.clear();
      jar.set('mt_session', cafe.token);
      const result = await run();
      jar.clear();
      for (const [name, value] of before) jar.set(name, value);
      return result;
    };
    const addAt = (name: string, role: string) => asOwner(() => addAtCounterAction(IDLE, form({ name, role })));
    const idOf = async (name: string): Promise<string> => (await accounts().team(cafe.id)).members.find((member) => member.name === name)?.userId ?? '';

    it('gets a first PIN, comes in with it, and never becomes an owner', async () => {
      const added = await addAt('Kiran', 'cashier');
      expect(added).toMatchObject({ status: 'ok', pin: expect.stringMatching(/^\d{4}$/) });
      expect(added.message).not.toContain(added.pin);
      const kiran = await idOf('Kiran');
      expect((await accounts().team(cafe.id)).members.find(({ userId }) => userId === kiran)).toMatchObject({ role: 'cashier', phone: null, email: null });
      expect(await enter(at, kiran, added.pin ?? '', now())).toEqual({ status: 'pick-own' });
      expect(await currentAccess()).toBeNull();
      await comeIn(kiran);
      expect(await currentAccess()).toMatchObject({ role: 'cashier', name: 'Kiran' });
      expect(await asOwner(() => changePersonAction(IDLE, form({ id: kiran, role: 'owner' })))).toMatchObject({ status: 'error', message: expect.stringMatching(/only use the counter/) });
      expect(await asOwner(() => changePersonAction(IDLE, form({ id: kiran, role: 'manager' })))).toMatchObject({ status: 'ok' });
      expect(await currentAccess()).toMatchObject({ role: 'manager' });
    });

    it('needs a name nobody here has yet and one of the three jobs, and is an owner’s to add', async () => {
      expect(await addAt('Kiran', 'kitchen')).toMatchObject({ status: 'ok' });
      for (const [name, role] of [['kiran', 'kitchen'], ['MEERA', 'cashier'], ['', 'cashier'], ['Z'.repeat(31), 'cashier'], ['Tara', 'owner'], ['Tara', 'staff'], ['Tara', '']]) expect(await addAt(name, role)).toMatchObject({ status: 'error' });
      expect((await accounts().team(cafe.id)).members).toHaveLength(2);
      await comeIn(owner);
      expect(await addAtCounterAction(IDLE, form({ name: 'Tara', role: 'cashier' }))).toMatchObject({ status: 'error', message: expect.stringMatching(/Only an owner/) });
    });

    it('is there, and says so, when the PIN couldn’t be made', async () => {
      vi.spyOn(getCounterRepository().constructor.prototype as { update: () => Promise<never> }, 'update').mockRejectedValueOnce(new Error('No answer.'));
      const added = await addAt('Kiran', 'cashier');
      expect(added).toEqual({ status: 'ok', message: 'Kiran is added, but has no PIN yet. Make one below.' });
      expect(await makeFirstPin(cafe.id, await idOf('Kiran'))).toMatch(/^\d{4}$/);
    });
  });

  it('reads no other restaurant’s menu or people', async () => {
    const elsewhere = await openCafe();
    await comeIn(owner);
    const before = JSON.stringify(await getMenusRepository().get(elsewhere.id, now()));
    await addCategory('Snacks');
    expect(JSON.stringify(await getMenusRepository().get(elsewhere.id, now()))).toBe(before);
  });
});
