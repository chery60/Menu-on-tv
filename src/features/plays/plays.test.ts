import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as BEAT } from '@/app/api/s/[token]/beat/route';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { RestaurantAccess } from '@/features/accounts/session';
import { editMenu, openCafe, setClock, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import { getPromosRepository } from '@/features/promos/repository';
import type { PromoInput } from '@/features/promos/schema';
import type { HourCount, SlideCounts } from '@/features/screen/play-count';
import { getScreensRepository } from '@/features/screens/repository';
import { FilePlaysRepository } from './plays-file';
import { PostgresPlaysRepository } from './plays-postgres';
import { countPlays, loadPlays } from './plays-report';
import { getPlaysRepository } from './plays-store';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined, after: () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined) }),
}));
const { GET } = await import('@/app/studio/tvs/plays/file/route');

/** A time in Bengaluru. */
const ist = (at: string): number => Date.parse(`${at}:00+05:30`);
const run = (letter: string): string => letter.repeat(32);
const TV = { name: 'Counter TV', layout: 'split', theme: 'paper', language: 'en' } as const;
const COMBO: PromoInput = { template: 'combo', dishes: [{ itemId: 'dosa', size: '' }, { itemId: 'chai', size: '' }], dealPaise: 13_000, headline: 'Dosa and chai', line: '', festival: null, link: null, startsAt: null, endsAt: null, daypart: null, countdown: false };

let address = 0;

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('what TVs played, in %s', (store) => {
  let cafe: Cafe;
  let directory: string;
  let screenId: string;
  let linkId: string;
  let token: string;

  const access = (change: Partial<RestaurantAccess> = {}): RestaurantAccess => ({ restaurant: cafe.restaurant, role: 'owner', ...change }) as RestaurantAccess;
  const send = async (counts: unknown, link = token) => {
    const request = new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `203.0.113.${(address += 1) % 250}` }, body: JSON.stringify({ version: null, slide: null, sentAt: Date.now(), counts }) });
    const response = await BEAT(request, { params: Promise.resolve({ token: link }) });
    return { status: response.status, data: ((await response.json()) as { data?: { version: string; serverNow: number; hourStart: number; counts?: { saved: number; refused: number } } }).data };
  };
  const hour = (at: string, slides: SlideCounts, by = 'a'): HourCount => ({ run: run(by), hour: ist(at), slides });
  const report = async () => {
    const loaded = await loadPlays(access(), new Date());
    if (!loaded) throw new Error('expected a report');
    expect(await countPlays(access(), new Date())).toBe(loaded.plays);
    return loaded;
  };
  const rows = async (): Promise<readonly string[]> => (await (await GET()).text()).trim().split('\r\n');

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // A Friday.
    setClock(ist('2027-01-01T13:20'));
    await openStorage(store);
    directory = await mkdtemp(join(tmpdir(), 'menuontv-plays-'));
    process.env.PLAYS_DATA_FILE = join(directory, 'plays.json');
    cafe = await openCafe();
    session.token = cafe.token;
    const issued = await getScreensRepository().createScreen(cafe.id, TV, new Date());
    [screenId, linkId, token] = [issued.screen.id, issued.link.id, issued.token];
  });
  afterEach(async () => {
    session.token = null;
    vi.restoreAllMocks();
    vi.useRealTimers();
    delete process.env.PLAYS_DATA_FILE;
    await closeStorage();
    await rm(directory, { recursive: true, force: true });
  });

  it('are told to the owner by promo, day, TV and hour, and the answer says when the outlet’s hours start', async () => {
    const promo = await getPromosRepository().create(cafe.id, COMBO, new Date());
    const label = `promo:promo-${promo.id}`;
    const second = await getScreensRepository().createScreen(cafe.id, { ...TV, name: 'Window TV' }, new Date());
    expect((await send([hour('2027-01-01T12:00', { [label]: [30, 210], 'menu:0': [40, 720], 'menu:1': [40, 480] }), hour('2027-01-01T13:00', { [label]: [10, 70], 'promo:special-chai': [5, 35] })])).data).toMatchObject({ hourStart: 30, counts: { saved: 2, refused: 0 } });
    await send([hour('2026-12-31T20:00', { [label]: [50, 350], 'promo:item-idli': [3, 21], 'spotlight:idli': [4, 36] }, 'b')], second.token);
    expect(await report()).toEqual({
      days: ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'],
      plays: 182,
      rows: [
        {
          key: `promo:${promo.id}`,
          kind: 'promo',
          name: 'Dosa and chai',
          isRemoved: false,
          days: [0, 0, 0, 0, 0, 50, 40],
          plays: 90,
          tvs: [
            { key: expect.any(String), name: 'Window TV', plays: 50, hours: [{ hour: 20, plays: 50 }] },
            { key: expect.any(String), name: 'Counter TV', plays: 40, hours: [{ hour: 12, plays: 30 }, { hour: 13, plays: 10 }] },
          ],
        },
        expect.objectContaining({ kind: 'dish', name: 'Idli', plays: 7 }),
        expect.objectContaining({ kind: 'special', name: 'Today’s special', plays: 5 }),
        expect.objectContaining({ kind: 'menu', name: 'Menu', days: [0, 0, 0, 0, 0, 0, 80], plays: 80 }),
      ],
    });
  });

  it('list a TV’s hours in the order of its day, so a late night comes after the evening', async () => {
    await send([hour('2026-12-31T23:00', { 'menu:0': [9, 162] }), hour('2027-01-01T00:00', { 'menu:0': [2, 36] }), hour('2027-01-01T08:00', { 'menu:0': [1, 18] })]);
    const { rows: [menu] } = await report();
    expect(menu.tvs[0].hours.map((entry) => entry.hour)).toEqual([8, 23, 0]);
  });

  it('are counted once when the same beat comes twice, and an old beat changes nothing', async () => {
    const [early, late] = [hour('2027-01-01T13:00', { 'menu:0': [1, 18] }), hour('2027-01-01T13:00', { 'menu:0': [3, 54], 'promo:promo-x': [2, 14] })];
    for (const beat of [early, late, late, early]) expect((await send([beat])).data?.counts).toEqual({ saved: 1, refused: 0 });
    expect((await report()).plays).toBe(5);
    await Promise.all([send([late]), send([late]), send([early])]);
    expect((await report()).plays).toBe(5);
  });

  it('are added together for one link open in two places, and neither is refused', async () => {
    const whole: SlideCounts = { 'menu:0': [200, 3600], 'promo:promo-x': [514, 3598] };
    for (const by of ['a', 'b']) expect((await send([hour('2027-01-01T12:00', whole, by)])).data?.counts).toEqual({ saved: 1, refused: 0 });
    const { rows: [first] } = await report();
    expect(first.tvs).toHaveLength(1);
    expect(first.plays).toBe(1028);
  });

  it('are refused when they can’t be true, the report stays as it was, and the TV stays on', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await send([hour('2027-01-01T12:00', { 'menu:0': [1, 18] })]);
    const { status, data } = await send([hour('2027-01-01T12:00', { 'menu:0': [5000, 90_000] }), hour('2027-01-01T11:00', { 'menu:0': [2, 36] })]);
    expect(status).toBe(200);
    expect(data?.counts).toEqual({ saved: 1, refused: 1 });
    expect((await report()).plays).toBe(3);
    const [line] = log.mock.calls.flat().map(String);
    expect(JSON.parse(line)).toMatchObject({ event: 'plays.refused', screenId, reasons: 'too-many' });
    expect(line).not.toContain(token);
  });

  it('take 20 page loads of one link in an hour, and go on counting those', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const load = (index: number, plays: number) => ({ ...hour('2027-01-01T12:00', { 'menu:0': [plays, plays * 18] }), run: String(index).padStart(32, '0') });
    expect((await send(Array.from({ length: 20 }, (_, index) => load(index, 1)))).data?.counts).toEqual({ saved: 20, refused: 0 });
    expect((await send([load(20, 1), load(0, 2)])).data?.counts).toEqual({ saved: 1, refused: 1 });
    expect((await report()).plays).toBe(21);
    const inOneBeat = Array.from({ length: 24 }, (_, index) => ({ ...load(index, 1), hour: ist('2027-01-01T11:00') }));
    expect((await send(inOneBeat)).data?.counts).toEqual({ saved: 20, refused: 4 });
    expect((await report()).plays).toBe(41);
  });

  it('never cost a TV its heartbeat: not when they can’t be saved, nor when they make no sense', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const good = [hour('2027-01-01T13:00', { 'menu:0': [1, 18] })];
    for (const repository of [FilePlaysRepository, PostgresPlaysRepository]) vi.spyOn(repository.prototype, 'save').mockRejectedValue(new Error('connection refused'));
    const { status, data } = await send(good);
    expect(status).toBe(200);
    expect(data).toMatchObject({ version: expect.any(String), serverNow: Date.now(), hourStart: 30 });
    expect(data).not.toHaveProperty('counts');
    expect(log).toHaveBeenCalledOnce();
    const [screen] = await getScreensRepository().listScreens(cafe.id);
    expect(screen.links[0].lastSeenAt).toBe(new Date().toISOString());
    vi.restoreAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const odd of [undefined, null, 'x', {}, [], Array.from({ length: 25 }, () => good[0])]) expect(await send(odd)).toMatchObject({ status: 200, data: { hourStart: 30 } });
    expect((await send([null, { run: 1 }])).data?.counts).toEqual({ saved: 0, refused: 2 });
    expect((await report()).rows).toEqual([]);
    expect((await send('x'.repeat(600 * 1024))).status).toBe(422);
  });

  it('go by the day that ends at 4 am, in the report and the file', async () => {
    setClock(ist('2027-01-03T03:59'));
    await send([hour('2027-01-03T01:00', { 'menu:0': [7, 126] })]);
    expect(await report()).toMatchObject({ days: expect.arrayContaining(['2027-01-02']), rows: [{ days: [0, 0, 0, 0, 0, 0, 7] }] });
    setClock(ist('2027-01-03T04:01'));
    expect((await report()).rows[0].days).toEqual([0, 0, 0, 0, 0, 7, 0]);
    expect((await rows())[1]).toBe('2027-01-02,2027-01-03 01:00,"Counter TV",Menu,"Menu page 1",7,126');
  });

  it('keep the counts of what has been removed', async () => {
    const promo = await getPromosRepository().create(cafe.id, COMBO, new Date());
    await send([hour('2027-01-01T13:00', { [`promo:promo-${promo.id}`]: [9, 63], 'spotlight:idli': [2, 18] })]);
    await getPromosRepository().remove(cafe.id, promo.id);
    await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.filter((item) => item.id !== 'idli') })) }));
    await getScreensRepository().removeScreen(cafe.id, screenId);
    const { rows: found } = await report();
    expect(found.map(({ name, isRemoved, plays, tvs }) => [name, isRemoved, plays, tvs[0].name])).toEqual([['A removed promo', true, 9, 'A removed TV'], ['A removed dish', true, 2, 'A removed TV']]);
  });

  it('start again under the same name when a TV’s link is replaced', async () => {
    await send([hour('2027-01-01T12:00', { 'menu:0': [5, 90] })]);
    setClock(ist('2027-01-01T13:30'));
    const next = await getScreensRepository().rotateLink(cafe.id, screenId, linkId, new Date());
    if (!next) throw new Error('expected a new link');
    expect((await send([], token)).status).toBe(404);
    await send([hour('2027-01-01T13:00', { 'menu:0': [2, 36] }, 'b')], next.token);
    expect((await report()).rows[0].tvs.map(({ name, plays }) => [name, plays])).toEqual([['Counter TV', 5], ['Counter TV', 2]]);
  });

  it('come as a file for a spreadsheet: 30 days, a row for each TV, hour and slide, and no formula runs', async () => {
    const promo = await getPromosRepository().create(cafe.id, { ...COMBO, headline: '  =1+1' }, new Date());
    const label = `promo:promo-${promo.id}`;
    await send([hour('2027-01-01T12:00', { [label]: [3, 21] }), hour('2027-01-01T12:00', { [label]: [4, 28] }, 'b')]);
    const stored = { restaurantId: cafe.id, screenId, linkId, linkMadeAt: new Date().toISOString(), run: run('c'), slides: { 'menu:0': [1, 18] as [number, number] } };
    await getPlaysRepository().save([{ ...stored, hour: new Date(ist('2026-12-03T04:00')).toISOString() }, { ...stored, hour: new Date(ist('2026-12-03T03:00')).toISOString() }]);
    const response = await GET();
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="plays-2026-12-03-to-2027-01-01.csv"');
    expect(await rows()).toEqual([
      'Day,Hour,TV,Slide type,Slide,Plays,Seconds on screen',
      '2026-12-03,2026-12-03 04:00,"Counter TV",Menu,"Menu page 1",1,18',
      '2027-01-01,2027-01-01 12:00,"Counter TV",Promo,"\'  =1+1",7,49',
    ]);
  });

  it('are the owner’s own: not staff’s, not another restaurant’s and not a stranger’s', async () => {
    await send([hour('2027-01-01T13:00', { 'menu:0': [1, 18] })]);
    expect(await loadPlays(access({ role: 'staff' }), new Date())).toBeNull();
    expect(await countPlays(access({ role: 'staff' }), new Date())).toBeNull();
    const other = await openCafe();
    expect((await loadPlays(access({ restaurant: other.restaurant }), new Date()))?.rows).toEqual([]);
    session.token = other.token;
    expect(await rows()).toHaveLength(1);
    session.token = null;
    expect((await GET()).status).toBe(401);
    const accounts = getAccountsRepository();
    const phone = { channel: 'phone', value: `+9197${cafe.phone.slice(-8)}` } as const;
    await accounts.addPerson(cafe.id, phone, 'staff', new Date());
    const started = await accounts.startSignIn(phone, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, new Date());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
    expect((await GET()).status).toBe(403);
  });

  it('are deleted after 90 days, and with their restaurant', async () => {
    const other = await openCafe();
    const stored = { restaurantId: cafe.id, screenId, linkId, linkMadeAt: new Date().toISOString(), run: run('a'), slides: { 'menu:0': [1, 18] as [number, number] } };
    const daysAgo = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString();
    const plays = getPlaysRepository();
    await plays.save([{ ...stored, hour: daysAgo(89) }, { ...stored, hour: daysAgo(91) }, { ...stored, restaurantId: other.id, linkId: 'other', hour: daysAgo(1) }]);
    await plays.sweep(new Date());
    expect((await plays.read(cafe.id, new Date(0))).map((entry) => entry.hour)).toEqual([daysAgo(89)]);
    await plays.removeRestaurant(cafe.id);
    expect(await plays.total(cafe.id, new Date(0))).toBe(0);
    expect(await plays.total(other.id, new Date(0))).toBe(1);
  });
});
