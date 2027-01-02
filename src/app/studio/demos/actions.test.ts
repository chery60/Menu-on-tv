import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifySignInAction } from '@/app/sign-in/actions';
import { addRepAction, removeRepAction } from '@/app/tracker/reps/actions';
import { POST as beatRoute } from '@/app/api/s/[token]/beat/route';
import { recordStep } from '@/features/funnel/record';
import { getAccountsRepository } from '@/features/accounts/repository';
import { getRepsRepository } from '@/features/accounts/reps';
import { connectedTvs } from '@/features/demos/connected-tvs';
import { getMenusRepository } from '@/features/menu/repository';
import { closeStorage, openStorage } from '@/features/orders/verify-storage';
import { keepCounts } from '@/features/plays/keep-counts';
import { getPlaysRepository } from '@/features/plays/plays-store';
import { loadLiveScreen } from '@/features/screens/live';
import { getScreensRepository } from '@/features/screens/repository';
import { connectTvAction, disconnectTvAction } from '../actions';
import { editMenuAction } from '../menu/actions';
import { setReadyNumbersAction } from '../pickup/actions';
import { deleteDemoAction, handOverAction, openDemoAction, pairDemoTvAction, renameDemoAction, startDemoAction } from './actions';

/** A rep's demos and the team's list of reps (MT-35), as a browser would call them. */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
vi.mock('@/features/funnel/record', () => ({ recordStep: vi.fn(), recordSetUp: vi.fn(), recordActivity: vi.fn(), recordSignUp: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`Sent to ${to}`);
  },
}));
const browser = vi.hoisted(() => ({ token: undefined as string | undefined, authorization: undefined as string | undefined, page: '' }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ referer: browser.page, ...(browser.authorization ? { authorization: browser.authorization } : {}) }),
  cookies: async () => ({ get: (name: string) => (name === 'mt_session' && browser.token ? { name, value: browser.token } : undefined), set: () => undefined, delete: () => undefined }),
}));

const IDLE = { status: 'idle' } as const;
const formOf = (fields: Readonly<Record<string, string>>): FormData => {
  const form = new FormData();
  Object.entries(fields).forEach(([name, value]) => form.set(name, value));
  return form;
};
const pageOf = (demoId: string): string => `http://localhost:3000/studio/tvs?demo=${demoId}`;
const dish = { name: 'Jalebi', nameHi: '', description: '', prices: [{ label: '', paise: 6000 }], diet: 'veg', badges: [], kcal: null, serving: '', allergens: [] };
const PASTE = [{ category: 'Sweets', items: [dish, { ...dish, name: 'Rabri' }] }];

async function signIn(value: string): Promise<string> {
  const accounts = getAccountsRepository();
  const started = await accounts.startSignIn({ channel: 'email', value }, new Date());
  const verified = started.status === 'sent' && (await accounts.verifySignIn(started.challengeId, started.code, new Date()));
  if (!verified || verified.status !== 'signed-in') throw new Error('expected to sign in');
  browser.token = verified.token;
  return verified.userId;
}
async function beRep(email: string): Promise<string> {
  await getRepsRepository().add({ channel: 'email', value: email }, 'Ravi', new Date());
  return signIn(email);
}

beforeEach(async () => {
  await openStorage('the JSON file');
  for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(async () => {
  browser.token = undefined;
  browser.authorization = undefined;
  browser.page = '';
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeStorage();
});

describe('a rep who signs in', () => {
  async function signInFor(next: string): Promise<string> {
    await getRepsRepository().add({ channel: 'email', value: 'ravi@team.in' }, 'Ravi', new Date());
    const started = await getAccountsRepository().startSignIn({ channel: 'email', value: 'ravi@team.in' }, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    return verifySignInAction({ status: 'idle' }, formOf({ challengeId: started.challengeId, code: started.code, next })).then(
      () => 'nowhere',
      (error: Error) => error.message,
    );
  }

  it.each([
    ['/studio/tvs?code=ABC234', '/pair/connect?code=ABC234'],
    ['/studio/demos?code=abc%20234', '/pair/connect?code=abc234'],
    ['/studio', '/studio/demos'],
    ['/studio/tvs?code=', '/studio/demos'],
    ['https://evil.example/?code=ABC234', '/studio/demos'],
    ['/studio/tvs?code=//evil.example', '/studio/demos'],
    ['/studio/tvs?code=%2F%2Fevil.example%26next%3Dx', '/pair/connect?code=evilexam'],
  ])('from %s goes to %s', async (next, to) => {
    expect(await signInFor(next)).toBe(`Sent to ${to}`);
  });
});

describe('a rep’s demos', () => {
  it('start with the sample café, a paste or no menu, and open on it', async () => {
    const rep = await beRep('ravi@team.in');
    await expect(startDemoAction({ name: ' Sharma Sweets ', menu: 'sample' })).rejects.toThrow('Sent to /studio/menu');
    await expect(startDemoAction({ name: 'Anna Tiffin', menu: PASTE })).rejects.toThrow('Sent to /studio/menu');
    await expect(startDemoAction({ name: 'Photo Shop', menu: null })).rejects.toThrow('Sent to /studio/menu');
    const drafts = await getRepsRepository().drafts(rep);
    const dishesOf = async (name: string) => (await getMenusRepository().get(drafts.find((draft) => draft.name === name)?.id ?? '', new Date())).categories.flatMap(({ items }) => items.map((item) => item.name));
    expect((await dishesOf('Sharma Sweets')).length).toBeGreaterThan(5);
    expect(await dishesOf('Anna Tiffin')).toEqual(['Jalebi', 'Rabri']);
    expect(await dishesOf('Photo Shop')).toEqual([]);
  });

  it('leave nothing behind when the name or the dishes can’t be saved', async () => {
    const rep = await beRep('ravi@team.in');
    for (const input of [null, { name: '', menu: 'sample' }, { name: 'x'.repeat(61), menu: null }, { name: 'Sharma', menu: 'other' }, { name: 'Sharma', menu: [{ category: '', items: [] }] }]) {
      expect(await startDemoAction(input)).toMatchObject({ status: 'error', message: expect.any(String) });
    }
    expect(await getRepsRepository().drafts(rep)).toEqual([]);
  });

  it('are refused to someone signed out, an owner, and another rep', async () => {
    const ravi = await beRep('ravi@team.in');
    const { id: draftId } = await getRepsRepository().start(ravi, 'Sharma Sweets', new Date());
    const all = async () => [await startDemoAction({ name: 'X', menu: null }), await openDemoAction(IDLE, formOf({ draftId })), await renameDemoAction(IDLE, formOf({ draftId, name: 'Taken' })), await handOverAction(IDLE, formOf({ draftId, identifier: 'new@cafe.in' })), await deleteDemoAction(IDLE, formOf({ draftId }))].map(({ message }) => message);

    browser.token = undefined;
    expect(new Set(await all())).toEqual(new Set(['You’ve been signed out. Sign in again, then try again.']));
    await getAccountsRepository().createRestaurant(await signIn('owner@cafe.in'), { name: 'Chai Point', city: 'x', tagline: '' }, new Date());
    expect(new Set(await all())).toEqual(new Set(['Only MenuOnTV’s own team can do that.']));
    await beRep('tara@team.in');
    for (const action of [openDemoAction, renameDemoAction, handOverAction, deleteDemoAction]) expect(await action(IDLE, formOf({ draftId, name: 'Taken', identifier: 'new@cafe.in' }))).toMatchObject({ message: 'That demo isn’t yours to open any more.' });
    expect(await getAccountsRepository().restaurant(draftId)).toMatchObject({ name: 'Sharma Sweets' });
  });

  it('are handed over once, to a number nobody uses yet', async () => {
    const rep = await beRep('ravi@team.in');
    const repToken = browser.token;
    await getAccountsRepository().createRestaurant(await signIn('owner@cafe.in'), { name: 'Chai Point', city: 'x', tagline: '' }, new Date());
    browser.token = repToken;
    const started = await getRepsRepository().start(rep, 'Sharma Sweets', new Date());
    const give = (identifier: string) => handOverAction(IDLE, formOf({ draftId: started.id, identifier }));
    expect(await give('12')).toMatchObject({ status: 'error', message: 'Enter their 10-digit mobile number or email address.' });
    expect(await give('owner@cafe.in')).toMatchObject({ status: 'error', message: expect.stringContaining('already used') });
    expect(await give('98765 43210')).toEqual({ status: 'ok', message: 'Handed over. Ask them to sign in with that number.' });
    expect(await give('98765 43211')).toMatchObject({ message: 'That demo isn’t yours to open any more.' });
  });

  it('count as a menu added from the handover on, and never without a dish', async () => {
    const rep = await beRep('ravi@team.in');
    vi.mocked(recordStep).mockClear();
    for (const [name, menu] of [['Sharma Sweets', 'sample'], ['Anna Tiffin', PASTE], ['Photo Shop', null]]) await expect(startDemoAction({ name, menu })).rejects.toThrow('Sent to /studio/menu');
    const drafts = await getRepsRepository().drafts(rep);
    const give = (name: string, identifier: string) => handOverAction(IDLE, formOf({ draftId: drafts.find((draft) => draft.name === name)?.id ?? '', identifier }));
    expect(await give('Sharma Sweets', 'ravi@team.in')).toMatchObject({ status: 'error' });
    expect(recordStep).not.toHaveBeenCalled();

    for (const [name, identifier] of [['Sharma Sweets', 'one@cafe.in'], ['Anna Tiffin', 'two@cafe.in'], ['Photo Shop', 'three@cafe.in']]) expect(await give(name, identifier)).toMatchObject({ status: 'ok' });
    const idOf = (name: string) => drafts.find((draft) => draft.name === name)?.id;
    expect(vi.mocked(recordStep).mock.calls.map(([id, step]) => [id, step])).toEqual([[idOf('Sharma Sweets'), 'menu'], [idOf('Anna Tiffin'), 'menu']]);
  });

  it('show ready numbers on their TVs while the demo is the rep’s, and never once it is handed over', async () => {
    const rep = await beRep('ravi@team.in');
    const { id } = await getRepsRepository().start(rep, 'Sharma Sweets', new Date());
    const { screen } = await getScreensRepository().createScreen(id, { name: 'Counter TV', layout: 'split', theme: 'paper', language: 'en' }, new Date());
    browser.page = pageOf(id);
    const areOn = async () => (await getScreensRepository().listScreens(id))[0].readyNumbers === true;
    expect(await setReadyNumbersAction(screen.id, true)).toMatchObject({ status: 'ok' });
    expect(await areOn()).toBe(true);

    await handOverAction(IDLE, formOf({ draftId: id, identifier: 'owner@cafe.in' }));
    for (const [demo, message] of [['none', 'That demo isn’t open any more. Open it again from Demos.'], ['another', 'This screen was removed.']]) {
      if (demo === 'another') browser.page = pageOf((await getRepsRepository().start(rep, 'Anna Tiffin', new Date())).id);
      expect(await setReadyNumbersAction(screen.id, false)).toEqual({ status: 'error', message });
    }
    expect(await areOn()).toBe(true);
  });

  it('change nothing in a demo from a tab opened for another one', async () => {
    const rep = await beRep('ravi@team.in');
    browser.page = pageOf((await getRepsRepository().start(rep, 'Sharma Sweets', new Date())).id);
    const other = await getRepsRepository().start(rep, 'Anna Tiffin', new Date());
    const screens = getScreensRepository();
    const { code, deviceSecret } = await screens.startPairing(new Date());
    const late = { message: 'You’ve opened another demo since. Open this one again from Demos.' };
    expect(await connectTvAction(IDLE, formOf({ code, screenId: 'new' }))).toMatchObject(late);
    expect(await editMenuAction({ type: 'add-category', name: 'Sweets' })).toMatchObject({ ok: false, ...late });
    expect(await screens.collectPairing(code, deviceSecret, new Date())).toEqual({ status: 'waiting' });
    expect(await screens.listScreens(other.id)).toEqual([]);

    browser.page = pageOf(other.id);
    expect(await connectTvAction(IDLE, formOf({ code, screenId: 'new' }))).toMatchObject({ status: 'ok' });
  });

  it('keep the TVs that weren’t disconnected before the handover', async () => {
    const rep = await beRep('ravi@team.in');
    const { id } = await getRepsRepository().start(rep, 'Sharma Sweets', new Date());
    browser.page = pageOf(id);
    const screens = getScreensRepository();
    const tvs: string[] = [];
    for (let count = 0; count < 2; count += 1) {
      const { code, deviceSecret } = await screens.startPairing(new Date());
      await connectTvAction(IDLE, formOf({ code, screenId: 'new' }));
      const collected = await screens.collectPairing(code, deviceSecret, new Date());
      if (collected.status === 'paired') tvs.push(collected.token);
    }
    const [stick, shop] = await connectedTvs(id);
    expect([stick, shop]).toMatchObject([{ screen: 'Counter TV', tv: 'TV 1', lastSeenAt: null }, { screen: 'Screen 2', tv: 'TV 2', lastSeenAt: null }]);
    expect(await disconnectTvAction(IDLE, formOf({ screenId: stick.screenId, linkId: stick.linkId }))).toMatchObject({ status: 'ok' });
    expect(await connectedTvs(id)).toEqual([shop]);
    await handOverAction(IDLE, formOf({ draftId: id, identifier: 'owner@cafe.in' }));
    expect(await loadLiveScreen(tvs[0], new Date())).toBeNull();
    expect((await loadLiveScreen(tvs[1], new Date()))?.bundle.restaurant.name).toBe('Sharma Sweets');
  });

  it('are deleted with their menu', async () => {
    const rep = await beRep('ravi@team.in');
    await expect(startDemoAction({ name: 'Sharma Sweets', menu: 'sample' })).rejects.toThrow('Sent to');
    const [{ id }] = await getRepsRepository().drafts(rep);
    expect((await deleteDemoAction(IDLE, formOf({ draftId: id }))).status).toBe('ok');
    expect(await getRepsRepository().drafts(rep)).toEqual([]);
    expect((await getMenusRepository().get(id, new Date())).categories).toEqual([]);
  });

  it('open, and take a new name', async () => {
    const rep = await beRep('ravi@team.in');
    const { id: draftId } = await getRepsRepository().start(rep, 'Sharma', new Date());
    await getRepsRepository().start(rep, 'Later', new Date());
    await expect(openDemoAction(IDLE, formOf({ draftId }))).rejects.toThrow('Sent to /studio/menu');
    expect((await getAccountsRepository().access(browser.token ?? '', new Date()))?.restaurant?.id).toBe(draftId);
    expect(await renameDemoAction(IDLE, formOf({ draftId, name: 'Sharma Sweets' }))).toMatchObject({ status: 'ok' });
    expect(await getAccountsRepository().restaurant(draftId)).toMatchObject({ name: 'Sharma Sweets' });
  });
});

describe('the team’s list of reps', () => {
  const ravi = formOf({ name: 'Ravi', identifier: '98765 00007' });
  const withPassword = (password: string): void => void (browser.authorization = `Basic ${btoa(`team:${password}`)}`);

  it('changes only with the team’s password, whichever page the action is called from', async () => {
    vi.stubEnv('TRACKER_PASSWORD', 'open-sesame');
    for (const password of [null, 'wrong']) {
      if (password) withPassword(password);
      expect(await addRepAction(IDLE, ravi)).toEqual({ status: 'error', message: 'Sign in with the team password first.' });
    }
    expect(await getRepsRepository().list()).toEqual([]);
    withPassword('open-sesame');
    expect(await addRepAction(IDLE, ravi)).toMatchObject({ status: 'ok' });
    const [{ userId }] = await getRepsRepository().list();
    browser.authorization = undefined;
    expect((await removeRepAction(IDLE, formOf({ userId }))).status).toBe('error');
    withPassword('open-sesame');
    expect((await removeRepAction(IDLE, formOf({ userId }))).status).toBe('ok');
    expect(await getRepsRepository().list()).toEqual([]);
  });

  it('is shut in production while no password is set', async () => {
    vi.stubEnv('TRACKER_PASSWORD', '');
    vi.stubEnv('NODE_ENV', 'production');
    withPassword('');
    expect((await addRepAction(IDLE, ravi)).status).toBe('error');
    expect(await getRepsRepository().list()).toEqual([]);
  });

  it('says what is wrong with a name or a number', async () => {
    expect(await addRepAction(IDLE, formOf({ name: '', identifier: '9876500007' }))).toMatchObject({ message: 'Type their name.' });
    expect(await addRepAction(IDLE, formOf({ name: 'Ravi', identifier: '12' }))).toMatchObject({ status: 'error' });
  });
});

describe('a rep’s demo TV', () => {
  /** What the TV shows: a shop's name, "standby", or "gone" when its link is. */
  const shows = async (tv: string): Promise<string> => {
    const live = await loadLiveScreen(tv, new Date());
    if (!live) return 'gone';
    return live.bundle.standby ? 'standby' : live.bundle.restaurant.name;
  };
  async function pair(): Promise<string> {
    const screens = getScreensRepository();
    const { code, deviceSecret } = await screens.startPairing(new Date());
    expect(await pairDemoTvAction(IDLE, formOf({ code: `${code.slice(0, 3)} ${code.slice(3).toLowerCase()}` }))).toMatchObject({ status: 'ok' });
    const collected = await screens.collectPairing(code, deviceSecret, new Date());
    return collected.status === 'paired' ? collected.token : '';
  }

  it('is paired once, and follows the demo the rep is in, or stands by', async () => {
    const rep = await beRep('ravi@team.in');
    const tv = await pair();
    expect(await shows(tv)).toBe('standby');
    await expect(startDemoAction({ name: 'Sharma Sweets', menu: PASTE })).rejects.toThrow('Sent to');
    expect(await shows(tv)).toBe('Sharma Sweets');
    expect((await loadLiveScreen(tv, new Date()))?.bundle.restaurant.categories[0].items[0].name).toBe('Jalebi');
    await expect(startDemoAction({ name: 'Anna Tiffin', menu: 'sample' })).rejects.toThrow('Sent to');
    expect(await shows(tv)).toBe('Anna Tiffin');

    // Its first time on air is no restaurant's (MT-36).
    const beat = await beatRoute(new Request('http://localhost/beat', { method: 'POST', body: JSON.stringify({ version: 'v', slide: null, sentAt: 1 }) }), { params: Promise.resolve({ token: tv }) });
    expect(beat.status).toBe(200);
    expect(recordStep).not.toHaveBeenCalledWith(rep, 'on-air', expect.anything());

    // What a demo stick plays is counted for nobody, and the TV needn't keep it.
    const live = await loadLiveScreen(tv, new Date());
    const save = vi.spyOn(getPlaysRepository().constructor.prototype, 'save');
    expect(live && (await keepCounts(live, [{ run: 'a'.repeat(32), hour: Date.now(), slides: { 'promo:x': [1, 7] } }], new Date()))).toEqual({ saved: 0, refused: 0 });
    expect(save).not.toHaveBeenCalled();

    const drafts = await getRepsRepository().drafts(rep);
    const idOf = (name: string) => drafts.find((draft) => draft.name === name)?.id ?? '';
    // Handed over: the next shop's menu doesn't come up in front of this one's owner.
    await handOverAction(IDLE, formOf({ draftId: idOf('Anna Tiffin'), identifier: 'owner@cafe.in' }));
    expect(await shows(tv)).toBe('standby');
    await expect(openDemoAction(IDLE, formOf({ draftId: idOf('Sharma Sweets') }))).rejects.toThrow('Sent to');
    expect(await shows(tv)).toBe('Sharma Sweets');
    await deleteDemoAction(IDLE, formOf({ draftId: idOf('Sharma Sweets') }));
    expect(await shows(tv)).toBe('standby');
  });

  it('shows only its own rep’s demos, and stops when another stick takes its place or the rep is removed', async () => {
    const ravi = await beRep('ravi@team.in');
    const first = await pair();
    const second = await pair();
    expect(await shows(first)).toBe('gone');
    await beRep('tara@team.in');
    await expect(startDemoAction({ name: 'Tara’s shop', menu: 'sample' })).rejects.toThrow('Sent to');
    expect(await shows(second)).toBe('standby');
    vi.stubEnv('TRACKER_PASSWORD', 'for the test');
    browser.authorization = `Basic ${Buffer.from('team:for the test').toString('base64')}`;
    expect(await removeRepAction(IDLE, formOf({ userId: ravi }))).toMatchObject({ status: 'ok' });
    expect(await shows(second)).toBe('gone');
    expect((await getScreensRepository().read()).screens).toEqual([]);
  });

  it('keeps the stick it has when the code is wrong, and is refused to anyone who isn’t a rep', async () => {
    await beRep('ravi@team.in');
    const tv = await pair();
    for (const code of ['', 'ABC', 'ZZZZZZ']) expect(await pairDemoTvAction(IDLE, formOf({ code }))).toMatchObject({ status: 'error' });
    expect(await shows(tv)).toBe('standby');
    await getAccountsRepository().createRestaurant(await signIn('owner@cafe.in'), { name: 'Chai Point', city: 'x', tagline: '' }, new Date());
    expect(await pairDemoTvAction(IDLE, formOf({ code: 'ABC234' }))).toMatchObject({ message: 'Only MenuOnTV’s own team can do that.' });
  });
});
