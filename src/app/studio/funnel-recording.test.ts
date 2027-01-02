import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { getFunnelRepository } from '@/features/funnel/repository';
import { getMenusRepository } from '@/features/menu/repository';
import { getScreensRepository } from '@/features/screens/repository';

/**
 * MT-36 slice 1: each funnel step is recorded by the action that completes it, and owner activity by guard.ts,
 * called the way a browser or a TV would.
 */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
/** What runs once the reply has gone. */
const later = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[] }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined, after: (task: () => Promise<void>) => void later.tasks.push(task) }));

const jar = new Map<string, string>();
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '198.51.100.61', host: 'localhost:3000' }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

const { connectTvAction, createScreenAction, keepLookAction } = await import('./actions');
const { editMenuAction, setSoldOutAction } = await import('./menu/actions');
const { addPersonAction } = await import('./restaurant/actions');
const { createRestaurantAction } = await import('./setup/actions');
const { verifySignInAction } = await import('../sign-in/actions');
const { POST: BEAT } = await import('../api/s/[token]/beat/route');

let directory: string;
const IDLE = { status: 'idle' } as const;
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  Object.entries(fields).forEach(([key, value]) => data.set(key, value));
  return data;
};
/** In order, as they come from requests made one after the other. */
const runLater = async (): Promise<void> => {
  for (const task of later.tasks.splice(0)) await task();
};
const funnel = async () => {
  await runLater();
  return getFunnelRepository().read();
};
const funnelFile = () => join(directory, 'funnel.json');

/** Signs in through the sign-in action, as the browser does, and returns where it went. */
async function signIn(phone: string): Promise<string> {
  const started = await getAccountsRepository().startSignIn({ channel: 'phone', value: phone }, new Date());
  if (started.status !== 'sent') throw new Error('expected a code');
  return redirectOf(() => verifySignInAction({ status: 'idle' }, form({ challengeId: started.challengeId, code: started.code })));
}

async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? '';
    if (digest.startsWith('NEXT_REDIRECT')) return digest.split(';')[2];
    throw error;
  }
  throw new Error('expected a redirect');
}

const beat = (token: string) =>
  BEAT(new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.61' }, body: JSON.stringify({ version: null, slide: 'menu:0', sentAt: Date.now() }) }), {
    params: Promise.resolve({ token }),
  });

/** A new owner who signed up and set up Chai Point with the sample menu. */
async function owner(): Promise<string> {
  expect(await signIn('+919876500061')).toBe('/studio/setup');
  expect(await redirectOf(() => createRestaurantAction(IDLE, form({ name: 'Chai Point', city: 'Pune', start: 'sample' })))).toBe('/studio');
  return Object.keys((await funnel()).restaurants)[0];
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'menutelly-funnel-actions-'));
  vi.stubEnv('ACCOUNTS_DATA_FILE', join(directory, 'accounts.json'));
  vi.stubEnv('MENUS_DATA_FILE', join(directory, 'menus.json'));
  vi.stubEnv('SCREENS_DATA_FILE', join(directory, 'screens.json'));
  vi.stubEnv('PROMOS_DATA_FILE', join(directory, 'promos.json'));
  vi.stubEnv('PHOTOS_DIR', join(directory, 'photos'));
  vi.stubEnv('FUNNEL_DATA_FILE', funnelFile());
  later.tasks = [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  jar.clear();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

describe('MT-36 milestones', () => {
  it('counts a new person as signed up, then moves them onto their restaurant when they set it up', async () => {
    expect(await signIn('+919876500061')).toBe('/studio/setup');
    const [userId] = Object.keys((await funnel()).signups);
    expect(userId).toBeDefined();

    expect(await redirectOf(() => createRestaurantAction(IDLE, form({ name: 'Chai Point', city: 'Pune', start: 'sample' })))).toBe('/studio');
    const after = await funnel();
    expect(after.signups).toEqual({});
    const [entry] = Object.values(after.restaurants);
    expect(Object.keys(entry.steps).sort()).toEqual(['menu', 'set-up', 'signed-up']);
    expect(entry).toMatchObject({ channel: 'own', test: false });
  });

  it('never counts invited staff as a sign-up', async () => {
    await owner();
    expect(await addPersonAction(IDLE, form({ identifier: '9876500062', role: 'cashier' }))).toMatchObject({ status: 'ok' });
    jar.clear();
    expect(await signIn('+919876500062')).toBe('/studio');
    expect((await funnel()).signups).toEqual({});
  });

  it('records the menu once it has a dish, and the TV when its code is entered', async () => {
    await signIn('+919876500061');
    await redirectOf(() => createRestaurantAction(IDLE, form({ name: 'Chai Point', city: 'Pune' })));
    const [restaurantId] = Object.keys((await funnel()).restaurants);
    expect((await funnel()).restaurants[restaurantId].steps.menu).toBeUndefined();

    expect(await editMenuAction({ type: 'add-category', name: 'Chai', nameHi: '' })).toMatchObject({ ok: true });
    expect((await funnel()).restaurants[restaurantId].steps.menu).toBeUndefined();
    const added = await editMenuAction({ type: 'add-category', name: 'Snacks', nameHi: '' });
    const categoryId = added.menu!.categories[0].id;
    expect(await editMenuAction({ type: 'add-item', categoryId, item: { name: 'Masala chai', nameHi: '', description: '', prices: [{ label: '', paise: 2500 }], diet: 'veg', badges: [], kcal: null, serving: '', allergens: [] } })).toMatchObject({ ok: true });
    expect((await funnel()).restaurants[restaurantId].steps.menu).toBeDefined();

    expect(await connectTvAction(IDLE, form({ code: 'ZZZZZZ', screenId: 'new' }))).toMatchObject({ status: 'error' });
    expect((await funnel()).restaurants[restaurantId].steps.tv).toBeUndefined();
    const { code } = await getScreensRepository().startPairing(new Date());
    expect(await connectTvAction(IDLE, form({ code, screenId: 'new' }))).toMatchObject({ status: 'ok' });
    expect((await funnel()).restaurants[restaurantId].steps.tv).toBeDefined();
  });

  it('puts the screen on air at a TV’s first heartbeat, and later beats change nothing', async () => {
    const restaurantId = await owner();
    const { code, deviceSecret } = await getScreensRepository().startPairing(new Date());
    expect(await connectTvAction(IDLE, form({ code, screenId: 'new' }))).toMatchObject({ status: 'ok' });
    const collected = await getScreensRepository().collectPairing(code, deviceSecret, new Date());
    if (collected.status !== 'paired') throw new Error('expected the TV to pair');

    await runLater();
    expect((await beat(collected.token)).status).toBe(200);
    expect(later.tasks).toHaveLength(1);
    const onAir = (await funnel()).restaurants[restaurantId].steps['on-air'];
    expect(onAir).toBeDefined();
    const written = await readFile(funnelFile(), 'utf8');
    expect((await beat(collected.token)).status).toBe(200);
    await runLater();
    expect(await readFile(funnelFile(), 'utf8')).toBe(written);
  });

  it('says nothing of a second TV where one was on before the funnel began', async () => {
    const restaurantId = await owner();
    const screens = getScreensRepository();
    const looks = { layout: 'split', theme: 'paper', language: 'en' } as const;
    const first = await screens.createScreen(restaurantId, { name: 'Counter', ...looks }, new Date());
    await screens.recordBeat(first.token, { version: null, slide: null }, new Date());
    const second = await screens.createScreen(restaurantId, { name: 'Window', ...looks }, new Date());
    expect((await beat(second.token)).status).toBe(200);
    expect((await funnel()).restaurants[restaurantId].steps['on-air']).toBeUndefined();
  });

  it('records the look when the owner keeps one', async () => {
    const restaurantId = await owner();
    expect(await keepLookAction(IDLE, form({ layout: 'no-such', theme: 'paper' }))).toMatchObject({ status: 'error' });
    expect((await funnel()).restaurants[restaurantId].steps.look).toBeUndefined();
    expect(await keepLookAction(IDLE, form({ layout: 'split', theme: 'paper' }))).toMatchObject({ status: 'ok' });
    expect((await funnel()).restaurants[restaurantId].steps.look).toBeDefined();
  });
});

describe('MT-36 weekly activity', () => {
  const marks = async (restaurantId: string) => Object.values((await funnel()).restaurants[restaurantId].active);

  it('marks today once for any change, and once more when a quick action is used, however often', async () => {
    const restaurantId = await owner();
    expect(await marks(restaurantId)).toEqual([]);

    const menu = (await editMenuAction({ type: 'add-category', name: 'Specials', nameHi: '' })).menu!;
    expect(await marks(restaurantId)).toEqual([{ change: true }]);

    const itemId = menu.categories.flatMap((category) => category.items)[0].id;
    expect(await setSoldOutAction(IDLE, form({ itemId, soldOut: 'true' }))).toMatchObject({ status: 'ok' });
    expect(await marks(restaurantId)).toEqual([{ change: true, quick: true }]);

    for (let index = 0; index < 10; index += 1) {
      expect(await editMenuAction({ type: 'set-sold-out', itemId, soldOut: index % 2 === 0 })).toMatchObject({ ok: true });
    }
    expect(await editMenuAction({ type: 'add-category', name: 'Later', nameHi: '' })).toMatchObject({ ok: true });
    expect(later.tasks).toEqual([]);
  });

  it.each([['set-special'], ['set-prices'], ['set-sold-out']])('takes %s in the menu as a quick action', async (type) => {
    const restaurantId = await owner();
    const itemId = (await getMenusRepository().get(restaurantId, new Date())).categories.flatMap((category) => category.items)[0].id;
    expect(await editMenuAction({ type, itemId, soldOut: true, prices: [{ label: '', paise: 2500 }] })).toMatchObject({ ok: true });
    expect(await marks(restaurantId)).toEqual([{ change: true, quick: true }]);
  });

  it('counts a change to the TVs, and nothing that was refused', async () => {
    const restaurantId = await owner();
    const screen = { name: 'Window', layout: 'split', theme: 'paper' };
    expect(await createScreenAction(IDLE, form({ ...screen, name: '' }))).toMatchObject({ status: 'error' });
    expect(later.tasks.length).toBe(0);
    expect(await createScreenAction(IDLE, form(screen))).toMatchObject({ status: 'ok' });
    expect(await marks(restaurantId)).toEqual([{ change: true }]);
  });

  it('keeps no phone number, email or name of anyone or anything', async () => {
    await owner();
    expect(await addPersonAction(IDLE, form({ identifier: 'asha@example.com', role: 'cashier', name: 'Asha' }))).toMatchObject({ status: 'ok' });
    await funnel();
    expect(await readFile(funnelFile(), 'utf8')).not.toMatch(/98765|example|Asha|Chai|Pune|198\.51/);
  });
});

describe('MT-36 when the funnel can’t be written', () => {
  it('lets everyone sign in, set up, change their menu and put a TV on, says so in the log without ids, and tries again', async () => {
    await writeFile(funnelFile(), 'not json');
    expect(await signIn('+919876500061')).toBe('/studio/setup');
    expect(await redirectOf(() => createRestaurantAction(IDLE, form({ name: 'Chai Point', city: 'Pune', start: 'sample' })))).toBe('/studio');
    const { token } = await getScreensRepository().createScreen((await getAccountsRepository().read()).restaurants[0].id, { name: 'Counter', layout: 'split', theme: 'paper', language: 'en' }, new Date());
    expect((await beat(token)).status).toBe(200);
    expect(await editMenuAction({ type: 'add-category', name: 'More', nameHi: '' })).toMatchObject({ ok: true });
    await runLater();
    const said = vi.mocked(console.error).mock.calls.join('\n');
    for (const event of ['sign_up', 'set_up', 'menu', 'on-air', 'activity']) expect(said).toContain(`funnel.${event}_failed`);
    const [restaurant] = (await getAccountsRepository().read()).restaurants;
    expect(said).not.toContain(restaurant.id);

    await rm(funnelFile());
    expect(await editMenuAction({ type: 'add-category', name: 'Again', nameHi: '' })).toMatchObject({ ok: true });
    expect(Object.values((await funnel()).restaurants[restaurant.id].active)).toEqual([{ change: true }]);
  });
});
