import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateToken, hashSecret } from '@/features/screens/tokens';
import { openDocumentStore } from '@/lib/document-store';
import { getOrderingRepository, mint } from '@/features/orders/ordering-repository';
import { addTypedTables, newOrdering, pausePlace, removeDevice, removeTable, renameTable, saveStation, setMode, setPrepMinutes, updateDevice, type Ordering } from '@/features/orders/settings';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import { getAccountsRepository, MAX_CODE_ATTEMPTS } from './repository';

/**
 * QA's checks of ADR-017's rule: this version keeps every field it doesn't know, in the accounts file and in Orders setup, whatever
 * is saved, and gives none of them to the rest of the app. A mark no code knows is put on every object in the file, so a level
 * nobody thought of is checked too.
 */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

const NOW = new Date('2027-01-01T06:30:00.000Z');
const later = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);
const T = NOW.toISOString();
const SESSION = generateToken();
const OTHER = generateToken();
const KITCHEN = generateToken();
const LINK = generateToken();
const MARK = 'zzLater';
const LEAK = /zzLater|ZZ@/;

type Json = null | string | number | boolean | Json[] | { [key: string]: Json };
/** Every object gets a mark that says where it was, nested, so a shallow copy of it isn't enough. */
function marked(value: Json, path = 'file'): Json {
  if (Array.isArray(value)) return value.map((one, index) => marked(one, `${path}/${typeof one === 'object' && one && !Array.isArray(one) ? String(one.id ?? one.userId ?? one.destination ?? index) : index}`));
  if (value === null || typeof value !== 'object') return value;
  const isMap = /\/(restaurants|prepMinutes)$/.test(path) && !('id' in value);
  const inside = Object.fromEntries(Object.entries(value).map(([key, one]) => [key, marked(one, `${path}/${key}`)]));
  return isMap ? inside : { ...inside, [MARK]: { at: `ZZ@${path}`, list: [1, { deep: `ZZ@${path}` }] } };
}
/** Where the marks are now, and whether each is whole. */
function marks(value: Json): readonly string[] {
  if (Array.isArray(value)) return value.flatMap(marks);
  if (value === null || typeof value !== 'object') return [];
  const { [MARK]: own, ...rest } = value;
  const at = own && typeof own === 'object' && !Array.isArray(own) ? String(own.at) : null;
  if (at) expect(own).toEqual({ at, list: [1, { deep: at }] });
  return [...(at ? [at] : []), ...Object.values(rest).flatMap(marks)];
}

const person = (id: string, email: string) => ({ id, phone: null, email, createdAt: T });
const restaurant = (id: string, name: string) => ({ id, name, tagline: '', city: 'Bengaluru', outlets: [{ id: `${id}-o1`, name, city: 'Bengaluru', timeZone: 'Asia/Kolkata' }, { id: `${id}-o2`, name: 'Two', city: 'Pune', timeZone: 'Asia/Kolkata' }], fssai: false, look: { layout: 'split', theme: 'paper' }, specialNudgeAnswered: false, createdAt: T, updatedAt: T });
const accounts = {
  version: 1,
  users: [person('u1', 'owner@example.com'), person('u2', 'asha@example.com'), person('u3', 'ravi@example.com'), person('u4', 'far@example.com')],
  sessions: [{ tokenHash: hashSecret(SESSION), userId: 'u1', createdAt: T, expiresAt: later(9_000).toISOString() }, { tokenHash: hashSecret(OTHER), userId: 'u2', createdAt: T, expiresAt: later(9_000).toISOString() }],
  codes: [{ id: 'c1', channel: 'email', destination: 'ravi@example.com', codeHash: hashSecret('c1:123456'), attempts: 0, createdAt: T, expiresAt: later(10).toISOString() }],
  sends: [{ destination: 'ravi@example.com', at: T }],
  restaurants: [restaurant('r1', 'Chai Point'), restaurant('r2', 'Far Away')],
  members: [['r1', 'u1', 'owner'], ['r1', 'u2', 'staff'], ['r1', 'u3', 'staff'], ['r2', 'u4', 'owner']].map(([restaurantId, userId, role]) => ({ restaurantId, userId, role, addedAt: T })),
  invites: [['i1', 'new@example.com'], ['i2', 'other@example.com']].map(([id, destination]) => ({ id, restaurantId: 'r1', channel: 'email', destination, role: 'staff', createdAt: T })),
};
const fresh = newOrdering(mint);
const place = (id: string, link: string) => ({ id, name: `Table ${id}`, link, paused: false });
const device = (id: string, kind: string, token: string) => ({ id, kind, name: id, stationIds: null, tokenHash: hashSecret(token), createdAt: T });
const setup = {
  version: 1,
  restaurants: {
    r1: { ...fresh, mode: 'on', tables: [place('t1', LINK), place('t2', generateToken())], stations: [...fresh.stations, { id: 's2', name: 'Bar', categoryIds: ['drinks'] }], devices: [device('d1', 'kitchen', KITCHEN), device('d2', 'kiosk', generateToken())], prepMinutes: { drinks: 4 }, bill: { address: 'MG Road', phone: '', footer: '' }, upi: { id: 'chaipoint@okaxis', name: 'Chai Point' } },
    r2: { ...newOrdering(mint), mode: 'on' },
  },
};

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('fields a newer version saved, on %s', (store) => {
  let said: string[];
  const raw = (name: 'accounts' | 'ordering', first: unknown) => openDocumentStore<Json>({ name, filePath: process.env[`${name.toUpperCase()}_DATA_FILE`] ?? '', createInitial: () => structuredClone(first) as Json, parse: (body) => body as Json });
  const put = async (name: 'accounts' | 'ordering', body: unknown): Promise<void> => void (await raw(name, body).update(() => structuredClone(body) as Json));
  const get = async (name: 'accounts' | 'ordering') => (await raw(name, {}).read()) as unknown as typeof accounts & typeof setup;
  const people = () => getAccountsRepository();
  const orders = () => getOrderingRepository();
  const change = (to: (current: Ordering) => Ordering | null) => orders().update('r1', (current) => to(current) ?? current);

  beforeEach(async () => {
    said = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...words: unknown[]) => void said.push(words.map((word) => (word instanceof Error ? `${word.message} ${word.stack}` : JSON.stringify(word))).join(' ')));
    await openStorage(store);
    await put('accounts', marked(accounts as unknown as Json));
    await put('ordering', marked(setup as unknown as Json));
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await closeStorage();
  });

  it('the accounts file keeps every one of them through every ordinary change', async () => {
    const before = marks(marked(accounts as unknown as Json));
    const given: unknown[] = [];
    given.push(await people().updateRestaurant('r1', { name: 'Chai Point 2', city: 'Mysuru', tagline: 'Hot' }, later(1)));
    given.push(await people().setFssai('r1', true, later(1)));
    given.push(await people().answerSpecialNudge('r1', later(1)));
    given.push(await people().addPerson('r1', { channel: 'email', value: 'sam@example.com' }, 'staff', later(1)));
    given.push(await people().addPerson('r1', { channel: 'email', value: 'asha@example.com' }, 'staff', later(1)));
    given.push(await people().verifySignIn('c1', '000000', later(1)));
    given.push(await people().startSignIn({ channel: 'email', value: 'far@example.com' }, later(1)));
    given.push(await people().access(SESSION, later(1)), await people().access(OTHER, later(1)), await people().restaurant('r1'), await people().team('r1'));
    const file = await get('accounts');
    expect(marks(file as unknown as Json).toSorted()).toEqual(before.toSorted());
    // And what was asked for did happen.
    expect(file.restaurants[0]).toMatchObject({ name: 'Chai Point 2', fssai: true, specialNudgeAnswered: true, outlets: [{ city: 'Mysuru' }, { city: 'Pune' }] });
    expect(file.invites).toHaveLength(3);
    expect(file.codes).toMatchObject([{ attempts: 1 }, { destination: 'far@example.com' }]);
    expect(given[7]).toMatchObject({ user: { id: 'u1' }, role: 'owner', restaurant: { name: 'Chai Point 2' } });
    expect(JSON.stringify(given)).not.toMatch(LEAK);
    expect(said.join('\n')).not.toMatch(LEAK);
  });

  it('signing in, out, and picking a look lose only what they replace', async () => {
    const signedIn = await people().verifySignIn('c1', '123456', later(1));
    expect(signedIn).toMatchObject({ status: 'signed-in', userId: 'u3' });
    await people().endSession(OTHER);
    await people().setLook('r1', { layout: 'split', theme: 'night' }, later(1));
    const gone = ['ZZ@file/codes/c1', `ZZ@file/sessions/u2`, 'ZZ@file/restaurants/r1/look'];
    const now = marks((await get('accounts')) as unknown as Json);
    expect(marks(marked(accounts as unknown as Json)).filter((at) => !now.includes(at)).filter((at) => !gone.includes(at))).toEqual([]);
    expect(now).not.toContain('ZZ@file/codes/c1');
    expect(JSON.stringify(signedIn)).not.toMatch(LEAK);
  });

  it('accepting an invite gives the new member what was on it, and the other invite keeps its own', async () => {
    const started = await people().startSignIn({ channel: 'email', value: 'new@example.com' }, later(1));
    if (started.status !== 'sent') throw new Error('expected a code');
    const joined = await people().verifySignIn(started.challengeId, started.code, later(2));
    if (joined.status !== 'signed-in') throw new Error('expected to sign in');
    const file = await get('accounts');
    const member = file.members.find(({ userId }) => userId === joined.userId);
    expect(member).toEqual({ restaurantId: 'r1', userId: joined.userId, role: 'staff', addedAt: later(2).toISOString(), [MARK]: { at: 'ZZ@file/invites/i1', list: [1, { deep: 'ZZ@file/invites/i1' }] } });
    expect(file.invites.map(({ id }) => id)).toEqual(['i2']);
    expect(marks(file.invites as unknown as Json)).toEqual(['ZZ@file/invites/i2']);
    expect(await people().access(joined.token, later(3))).toMatchObject({ role: 'staff', restaurant: { id: 'r1' } });
    // What an invite knows about itself isn't a job: it doesn't become the member's.
    expect(member).not.toHaveProperty('destination');
    expect(member).not.toHaveProperty('id');
  });

  it('removing someone, or an invite, removes theirs and nobody else’s', async () => {
    expect(await people().removePerson('r1', 'u2')).toBe('removed');
    expect(await people().cancelInvite('r1', 'i1')).toBe(true);
    const now = marks((await get('accounts')) as unknown as Json);
    const lost = marks(marked(accounts as unknown as Json)).filter((at) => !now.includes(at));
    expect(lost.toSorted()).toEqual(['ZZ@file/invites/i1', 'ZZ@file/members/u2']);
    // The last owner stays, with theirs.
    expect(await people().removePerson('r1', 'u1')).toBe('last-owner');
    expect(marks((await get('accounts')) as unknown as Json)).toContain('ZZ@file/members/u1');
  });

  it('five wrong codes still end the code, and nothing else goes with it', async () => {
    for (let tries = 1; tries < MAX_CODE_ATTEMPTS; tries += 1) expect(await people().verifySignIn('c1', '000000', later(1))).toEqual({ status: 'wrong', attemptsLeft: MAX_CODE_ATTEMPTS - tries });
    expect(await people().verifySignIn('c1', '000000', later(1))).toEqual({ status: 'locked' });
    expect(await people().verifySignIn('c1', '123456', later(1))).toEqual({ status: 'expired' });
    const now = marks((await get('accounts')) as unknown as Json);
    expect(marks(marked(accounts as unknown as Json)).filter((at) => !now.includes(at))).toEqual(['ZZ@file/codes/c1']);
  });

  it('two people changing the file at once lose nothing', async () => {
    await Promise.all([people().setFssai('r1', true, later(1)), people().setFssai('r2', true, later(1)), people().addPerson('r1', { channel: 'email', value: 'a@example.com' }, 'staff', later(1)), people().endSession(OTHER)]);
    const file = await get('accounts');
    expect(file.restaurants.map(({ fssai }) => fssai)).toEqual([true, true]);
    const now = marks(file as unknown as Json);
    expect(marks(marked(accounts as unknown as Json)).filter((at) => !now.includes(at))).toEqual(['ZZ@file/sessions/u2']);
  });

  it('Orders setup keeps every one through every ordinary change, and gives none away', async () => {
    const before = marks(marked(setup as unknown as Json));
    const given: unknown[] = [await orders().get('r1'), await orders().findPlace(LINK), await orders().findDevice('kitchen', KITCHEN)];
    given.push(await change((current) => ({ ...current, payFirst: true, startNumber: 50, maxWaiting: 40, dineIn: true, takeaway: false })));
    given.push(await change((current) => setMode(current, 'paused', true)));
    given.push(await change((current) => addTypedTables(current, 'Terrace', mint)));
    given.push(await change((current) => renameTable(current, 't1', 'Window')));
    given.push(await change((current) => pausePlace(current, 't2', true)));
    given.push(await change((current) => saveStation(current, { id: 's2', name: 'Cold bar', categoryIds: ['drinks'] }, mint)));
    given.push(await change((current) => setPrepMinutes(current, 'drinks', 6)));
    given.push(await change((current) => updateDevice(current, 'd1', { name: 'Hot pass', stationIds: ['s2'] })));
    await orders().addDevice('r1', { kind: 'kitchen', name: 'Second', stationIds: null }, NOW);
    const file = await get('ordering');
    expect(marks(file as unknown as Json).toSorted()).toEqual(before.toSorted());
    expect(file.restaurants.r1).toMatchObject({ mode: 'paused', payFirst: true, startNumber: 50, tables: [{ name: 'Window' }, { paused: true }, { name: 'Terrace' }], devices: [{ name: 'Hot pass' }, {}, { name: 'Second' }] });
    expect(given[1]).toMatchObject({ restaurantId: 'r1', kind: 'table', place: { id: 't1' } });
    expect(given[2]).toMatchObject({ restaurantId: 'r1', device: { id: 'd1' } });
    expect(JSON.stringify(given)).not.toMatch(LEAK);
    expect(said.join('\n')).not.toMatch(LEAK);
  });

  it('removing a table or a display takes only its own', async () => {
    await change((current) => removeTable(current, 't1'));
    await change((current) => removeDevice(current, 'd2'));
    const now = marks((await get('ordering')) as unknown as Json);
    expect(marks(marked(setup as unknown as Json)).filter((at) => !now.includes(at)).toSorted()).toEqual(['ZZ@file/restaurants/r1/devices/d2', 'ZZ@file/restaurants/r1/tables/t1']);
  });

  /** A field we know with something wrong in it, beside fields we don't. */
  const WRONG: readonly (readonly [string, 'accounts' | 'ordering', (file: never) => void])[] = [
    ['a job that isn’t one, as the role', 'accounts', (file: typeof accounts) => void (file.members[1].role = 'cashier')],
    ['a member with no restaurant', 'accounts', (file: typeof accounts) => void Reflect.deleteProperty(file.members[1], 'restaurantId')],
    ['a session whose hash isn’t one', 'accounts', (file: typeof accounts) => void (file.sessions[0].tokenHash = 'abc')],
    ['a user with a number for an email', 'accounts', (file: typeof accounts) => void (file.users[0].email = 7 as unknown as string)],
    ['a restaurant with no outlets', 'accounts', (file: typeof accounts) => void (file.restaurants[0].outlets = [])],
    ['a look that isn’t one', 'accounts', (file: typeof accounts) => void (file.restaurants[0].look.theme = 'pink')],
    ['an invite by post', 'accounts', (file: typeof accounts) => void (file.invites[0].channel = 'post')],
    ['a code tried a negative number of times', 'accounts', (file: typeof accounts) => void (file.codes[0].attempts = -1)],
    ['another version', 'accounts', (file: typeof accounts) => void (file.version = 2)],
    ['ordering that is maybe on', 'ordering', (file: typeof setup) => void (file.restaurants.r1.mode = 'maybe')],
    ['a table with a short link', 'ordering', (file: typeof setup) => void (file.restaurants.r1.tables[0].link = 'x')],
    ['a display of an unknown kind', 'ordering', (file: typeof setup) => void (file.restaurants.r1.devices[0].kind = 'till')],
    ['no stations', 'ordering', (file: typeof setup) => void (file.restaurants.r1.stations = [])],
  ] as never;
  it.each(WRONG)('refuses %s, as before, says none of it, and leaves the file alone', async (_name, name, spoil) => {
    const file = marked((name === 'accounts' ? accounts : setup) as unknown as Json);
    spoil(file as never);
    await put(name, file);
    const ask = name === 'accounts' ? [() => people().access(SESSION, later(1)), () => people().setFssai('r1', true, later(1))] : [() => orders().get('r1'), () => change((current) => ({ ...current, payFirst: true }))];
    for (const one of ask) {
      const error = await one().then(() => null, (reason: Error) => reason);
      expect(error).toBeInstanceOf(Error);
      expect(`${error?.message}`).not.toMatch(LEAK);
    }
    expect(await get(name)).toEqual(file);
  });

  it('files with nothing unknown are written as they always were', async () => {
    await put('accounts', accounts);
    await put('ordering', setup);
    await people().setFssai('r1', true, later(1));
    await change((current) => ({ ...current, payFirst: true }));
    expect(await get('accounts')).toEqual({ ...accounts, restaurants: accounts.restaurants.map((one) => (one.id === 'r1' ? { ...one, fssai: true, updatedAt: later(1).toISOString() } : one)) });
    expect(await get('ordering')).toEqual({ ...setup, restaurants: { ...setup.restaurants, r1: { ...setup.restaurants.r1, payFirst: true } } });
  });

  it('files from before some fields existed still load, with what those fields start as', async () => {
    const old = structuredClone(accounts) as unknown as { restaurants: Record<string, unknown>[] };
    for (const one of old.restaurants) for (const field of ['fssai', 'look', 'specialNudgeAnswered']) delete one[field];
    const before = structuredClone(setup.restaurants.r1);
    for (const field of ['bill', 'maxWaiting']) Reflect.deleteProperty(before, field);
    await put('accounts', old);
    await put('ordering', { version: 1, restaurants: { r1: before } });
    expect((await people().access(SESSION, later(1)))?.restaurant).toMatchObject({ id: 'r1', fssai: false, look: null, specialNudgeAnswered: false });
    expect(await orders().get('r1')).toMatchObject({ mode: 'on', bill: { address: '', phone: '', footer: '' } });
    expect((await orders().get('r1')).maxWaiting).toBeGreaterThan(0);
  });

  it('a new restaurant starts, and its owner gets in, beside all that', async () => {
    const started = await people().startSignIn({ channel: 'phone', value: '+919812345678' }, later(1));
    if (started.status !== 'sent') throw new Error('expected a code');
    const joined = await people().verifySignIn(started.challengeId, started.code, later(1));
    if (joined.status !== 'signed-in') throw new Error('expected to sign in');
    const made = await people().createRestaurant(joined.userId, { name: 'Dosa Corner', city: 'Hubli', tagline: '' }, later(1));
    expect(await people().access(joined.token, later(2))).toMatchObject({ role: 'owner', restaurant: { id: made.id, name: 'Dosa Corner' } });
    expect((await orders().get(made.id)).mode).toBe('off');
    const now = marks((await get('accounts')) as unknown as Json);
    expect(marks(marked(accounts as unknown as Json)).filter((at) => !now.includes(at))).toEqual([]);
  });
});
