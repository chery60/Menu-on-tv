import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Restaurant } from '@/features/accounts/schema';
import { openRealDatabase, REAL_POSTGRES } from '@/features/orders/verify-two-servers';
import type { DocumentPool, DocumentStoreOptions } from '@/lib/document-store';
import { countsOf } from './shift';

/** Two servers and one drawer, on real Postgres; and selling while a shift is stuck (MT-118, checks 13 and 18). */

vi.mock('server-only', () => ({}));
vi.mock('next/server', async (original) => ({ ...(await original<object>()), after: () => undefined }));

const BY = { kind: 'person', id: 'u1', name: 'Asha' } as const;
const NONE_WAITING = { waiting: 0, needsLook: { sales: 0, cashPaise: 0 } };
const EVER = { after: '2000-01-01T00:00:00.000Z', until: '2100-01-01T00:00:00.000Z' };

describe.skipIf(!REAL_POSTGRES)('two servers with one drawer', { timeout: 60_000 }, () => {
  let database: Awaited<ReturnType<typeof openRealDatabase>>;
  let a: Awaited<ReturnType<typeof server>>;
  let b: typeof a;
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
    const [run, { getShiftsRepository }, { getOrdersRepository }, { placeCounterOrder }, { takePayment }, { moveOrders }, { openCafe, cart, dishes }] = await Promise.all([
      import('./run'),
      import('./store'),
      import('@/features/orders/orders-store'),
      import('@/features/orders/counter'),
      import('@/features/orders/billing'),
      import('@/features/orders/kitchen'),
      import('@/features/orders/verify-harness'),
    ]);
    /** An order placed and paid in cash, and maybe cancelled and given back. Gives what stays in the drawer. */
    const sell = async (restaurant: Restaurant, isGivenBack = false): Promise<number> => {
      const { id, totalPaise } = await placeCounterOrder(restaurant, cart(dishes('dosa'), { service: 'takeaway' }), new Date(), BY);
      await takePayment(restaurant, { key: randomUUID(), orderIds: [id], leftOutIds: [], seenTotalPaise: totalPaise, discount: null, payments: [{ method: 'cash', paise: totalPaise }] }, true, new Date(), BY);
      if (!isGivenBack) return totalPaise;
      await moveOrders(restaurant, { type: 'cancel', orderId: id, reason: 'Ran out' }, true, new Date(), BY);
      await moveOrders(restaurant, { type: 'refunded', orderId: id, key: randomUUID(), method: 'cash', amountPaise: totalPaise }, true, new Date(), BY);
      return 0;
    };
    const latestId = async (restaurant: Restaurant): Promise<string> => (await getShiftsRepository().latest(restaurant.id))?.id ?? '';
    return { ...run, shifts: getShiftsRepository(), orders: getOrdersRepository(), openCafe, sell, latestId };
  };
  const outcomes = (settled: readonly PromiseSettledResult<unknown>[]) => settled.map((one) => (one.status === 'fulfilled' ? 'saved' : (one.reason as Error).message));
  const saved = (results: readonly string[]) => results.filter((result) => result === 'saved').length;

  it('keep one start, one first count, one second count and one end, however many come at once', async () => {
    const { restaurant } = await a.openCafe();
    const tenAtOnce = async (save: (one: typeof a, index: number) => Promise<void>) => outcomes(await Promise.allSettled(Array.from({ length: 10 }, (_, index) => save(index % 2 ? a : b, index))));

    const starts = await tenAtOnce((one, index) => one.startShift(restaurant.id, { key: randomUUID(), cashPaise: index }, BY));
    expect(saved(starts)).toBe(1);
    expect(new Set(starts)).toEqual(new Set(['saved', 'A shift is already open. This page shows it now.']));
    const shiftId = await a.latestId(restaurant);
    const milk = { key: randomUUID(), shiftId, kind: 'out', paise: 100, reason: 'Milk' } as const;
    expect(saved(await tenAtOnce((one) => one.moveCash(restaurant.id, milk, BY)))).toBe(10);
    const count = { shiftId, onDevice: NONE_WAITING };
    expect(saved(await tenAtOnce((one, index) => one.countShift(restaurant.id, { ...count, key: randomUUID(), countedPaise: index }, BY)))).toBe(1);
    expect(saved(await tenAtOnce((one, index) => one.countShift(restaurant.id, { ...count, key: randomUUID(), countedPaise: index, again: { why: '' } }, BY)))).toBe(1);
    expect(saved(await tenAtOnce((one) => one.endShift(restaurant.id, { key: randomUUID(), shiftId, count: 2, staysPaise: 0, why: '' }, BY)))).toBe(1);
    expect((await b.shifts.latest(restaurant.id))?.entries.map(({ kind }) => kind)).toEqual(['out', 'count', 'count', 'end']);
  });

  it('have every sale made around a count in one shift, or between two, once', async () => {
    const { restaurant } = await a.openCafe();
    let isDone = false;
    const selling = [a, b].map(async (one) => {
      let sold = 0;
      while (!isDone) sold += await one.sell(restaurant);
      return sold;
    });
    for (let index = 0; index < 8; index += 1) {
      const one = index % 2 ? a : b;
      await one.startShift(restaurant.id, { key: randomUUID(), cashPaise: 0 }, BY);
      await new Promise((resolve) => setTimeout(resolve, 50));
      await one.countShift(restaurant.id, { key: randomUUID(), shiftId: await one.latestId(restaurant), countedPaise: 0, onDevice: NONE_WAITING }, BY);
    }
    isDone = true;
    const sold = (await Promise.all(selling)).reduce((sum, paise) => sum + paise, 0);
    const shifts = [...(await a.shifts.list(restaurant.id, null, 20))].reverse();
    expect(shifts).toHaveLength(8);
    const edges = [EVER.after, ...shifts.flatMap((shift) => [shift.startedAt, countsOf(shift)[0].at]), EVER.until];
    const cash = async (after: string, until: string) => (await a.orders.cashDuring(restaurant.id, { after, until })).reduce((sum, { paise }) => sum + paise, 0);
    const parts = await Promise.all(edges.slice(1).map((until, index) => cash(edges[index], until)));
    expect(parts.filter((paise) => paise > 0).length).toBeGreaterThan(4);
    expect(parts.reduce((sum, paise) => sum + paise, 0)).toBe(sold);
  });

  it('sell, take and give back money while a shift is stuck and its tables are locked', async () => {
    const { restaurant } = await a.openCafe();
    await a.startShift(restaurant.id, { key: randomUUID(), cashPaise: 0 }, BY);
    const shiftId = await a.latestId(restaurant);
    const holder = await database.pools[1].connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`shifts/${restaurant.id}`]);
      await holder.query('LOCK TABLE shifts, shift_entries IN ACCESS EXCLUSIVE MODE');
      // More counts than there are turns for them: they wait, and hold nothing that orders use.
      const counts = Promise.allSettled(Array.from({ length: 6 }, () => a.countShift(restaurant.id, { key: randomUUID(), shiftId, countedPaise: 0, onDevice: NONE_WAITING }, BY)));
      const began = performance.now();
      await Promise.all(Array.from({ length: 12 }, (_, index) => a.sell(restaurant, index % 2 === 0)));
      // A sale that waited for a shift would wait until the lock goes, which is after this.
      expect(performance.now() - began).toBeLessThan(5_000);
      await holder.query('ROLLBACK');
      expect(saved(outcomes(await counts))).toBe(1);
    } finally {
      holder.release();
    }
  });
});
