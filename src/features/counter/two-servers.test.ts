import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as PinModule from './pin';
import { openRealDatabase, REAL_POSTGRES } from '@/features/orders/verify-two-servers';
import type { DocumentPool, DocumentStoreOptions } from '@/lib/document-store';
import type { PinAnswer } from './contract';

/** Two servers trying PINs at once get no more tries than one, on real Postgres (MT-118, check 8). */

vi.mock('server-only', () => ({}));
vi.mock('next/server', async (original) => ({ ...(await original<object>()), after: () => undefined }));

describe.skipIf(!REAL_POSTGRES)('two servers at one counter', { timeout: 120_000 }, () => {
  let database: Awaited<ReturnType<typeof openRealDatabase>>;
  let a: Awaited<ReturnType<typeof server>>;
  let b: typeof a;
  /** PINs that were really compared with someone's, by both. */
  let checked = 0;

  beforeAll(async () => {
    database = await openRealDatabase();
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    a = await server(database.pools[0]);
    b = await server(database.pools[1]);
  }, 60_000);
  afterAll(async () => {
    vi.restoreAllMocks();
    await database.drop();
  });

  /** Each has its own copy of the code and its own ten connections, so nothing but the database keeps them apart. */
  const server = async (pool: DocumentPool) => {
    vi.resetModules();
    vi.doMock('@/lib/document-store', async (original) => {
      const real = await original<typeof import('@/lib/document-store')>();
      return { ...real, databasePool: () => pool, openDocumentStore: <T>(options: DocumentStoreOptions<T>) => real.openDocumentStore(options, pool) };
    });
    vi.doMock('./pin', async (original) => {
      const real = await original<typeof PinModule>();
      return {
        ...real,
        isRight: (...args: Parameters<typeof real.isRight>) => {
          checked += 1;
          return real.isRight(...args);
        },
      };
    });
    const [run, { getCounterRepository }, { whoIsIn }, { getAccountsRepository }, { getOrderingRepository }, { openCafe }] = await Promise.all([
      import('./run'),
      import('./repository'),
      import('./who-is-in'),
      import('@/features/accounts/repository'),
      import('@/features/orders/ordering-repository'),
      import('@/features/orders/verify-harness'),
    ]);
    return { ...run, whoIsIn, books: getCounterRepository(), accounts: getAccountsRepository(), ordering: getOrderingRepository(), openCafe };
  };

  /** A counter, and so many people with the PIN 9072. */
  const open = async (people: number) => {
    const { id: restaurantId } = await a.openCafe();
    for (let index = 0; index < people; index += 1) {
      const phone = { channel: 'phone', value: `+9195${String(index).padStart(4, '0')}${restaurantId.replace(/\D/g, '').slice(0, 4).padEnd(4, '7')}` } as const;
      const started = await a.accounts.startSignIn(phone, new Date());
      if (started.status === 'sent') await a.accounts.verifySignIn(started.challengeId, started.code, new Date());
      await a.accounts.addPerson(restaurantId, phone, 'staff', new Date(), `Person ${index}`);
    }
    const ids = (await a.accounts.team(restaurantId)).members.filter(({ name }) => name).map(({ userId }) => userId);
    expect(ids).toHaveLength(people);
    for (const userId of ids) await a.setOwnPin(restaurantId, userId, '9072');
    const token = await a.ordering.addCounter(restaurantId, new Date());
    const counterId = (await a.ordering.findCounter(token))?.counterId ?? '';
    checked = 0;
    return { at: { restaurantId, counterId }, token, ids };
  };
  const atOnce = (times: number, one: (on: typeof a, index: number) => Promise<PinAnswer>): Promise<PinAnswer[]> => Promise.all(Array.from({ length: times }, (_, index) => one(index % 2 ? a : b, index)));

  it('check five for one person, however many come at once, and the right one is refused after that', async () => {
    const { at, token, ids: [ravi] } = await open(1);
    const answers = await atOnce(40, (on) => on.enter(at, ravi, '0000', new Date()));
    expect(checked).toBe(5);
    expect(answers.filter(({ status }) => status === 'wrong')).toHaveLength(4);
    expect(answers.filter(({ status }) => status === 'locked')).toHaveLength(36);
    for (const on of [a, b]) expect(await on.enter(at, ravi, '9072', new Date())).toMatchObject({ status: 'locked' });
    expect(checked).toBe(5);
    expect((await a.whoIsIn(token, new Date()))?.person).toBeNull();
    expect((await a.books.book(at.restaurantId)).pins[ravi].locks).toHaveLength(1);
  });

  it('check five for one person from two counters', async () => {
    const { at, ids: [ravi] } = await open(1);
    const second = { ...at, counterId: (await a.ordering.findCounter(await a.ordering.addCounter(at.restaurantId, new Date())))?.counterId ?? '' };
    await atOnce(30, (on, index) => on.enter(index % 3 ? at : second, ravi, '0000', new Date()));
    expect(checked).toBe(5);
  });

  it('check twenty at one counter, whoever they are for', async () => {
    const { at, ids } = await open(10);
    const answers = await atOnce(50, (on, index) => on.enter(at, index % 7 ? ids[index % 10] : 'nobody', '0000', new Date()));
    expect(checked).toBe(20);
    expect(answers.some(({ status }) => status === 'device-locked')).toBe(true);
    expect(await b.enter(at, ids[0], '9072', new Date())).toMatchObject({ status: 'device-locked' });
  });

  it('never lock a counter where everyone types the right one', async () => {
    const { at, ids } = await open(5);
    for (let index = 0; index < 25; index += 1) expect(await (index % 2 ? a : b).enter(at, ids[index % 5], '9072', new Date())).toEqual({ status: 'in' });
    expect((await a.books.book(at.restaurantId)).counters[at.counterId]).toMatchObject({ tries: [], lock: null });
  });

  it('let nobody in with a PIN an owner replaced meanwhile', async () => {
    const { at, token, ids: [ravi] } = await open(1);
    await Promise.all([a.enter(at, ravi, '9072', new Date()), b.makeFirstPin(at.restaurantId, ravi)]);
    expect((await a.whoIsIn(token, new Date()))?.person).toBeNull();
    expect((await a.books.book(at.restaurantId)).pins[ravi]).toMatchObject({ isFirst: true, wrong: 0, locks: [] });
  });
});
