import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '@netlify/database';
import { NetlifyDB } from '@netlify/database-dev';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentPool } from '@/lib/document-store';
import { BusyError } from '@/lib/lanes';
import { applyMove } from './lifecycle';
import { FileOrdersRepository } from './orders-file';
import { PostgresOrdersRepository } from './orders-postgres';
import type { OrdersRepository, PlaceOutcome } from './orders-repository';
import type { Order } from './schema';
import { later, line, NOW, order, play, type AnyMove } from './test-fixtures';

/** One contract, both kinds of storage. PGlite is a single session, so row locks between server instances rest on the SQL. */

let db: NetlifyDB;
let pool: DocumentPool & { end(): Promise<void> };
let directory: string;

beforeAll(async () => {
  db = new NetlifyDB({ logger: () => undefined });
  const connectionString = await db.start();
  await db.applyMigrations(join(process.cwd(), 'netlify/database/migrations'));
  pool = getDatabase({ connectionString }).pool as unknown as DocumentPool & { end(): Promise<void> };
  directory = await mkdtemp(join(tmpdir(), 'menuontv-orders-'));
}, 60_000);

afterAll(async () => {
  await pool?.end();
  await db?.stop();
  await rm(directory, { recursive: true, force: true });
});

let next = 0;
const push = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BPk', auth: 'xyz' } };

const stores: readonly (readonly [string, () => Promise<OrdersRepository>])[] = [
  ['the JSON file', async () => new FileOrdersRepository(join(directory, `orders-${(next += 1)}.json`))],
  [
    'Postgres',
    async () => {
      await pool.query('DELETE FROM orders');
      await pool.query('DELETE FROM device_checkins');
      return new PostgresOrdersRepository(pool);
    },
  ],
];

describe.each(stores)('orders in %s', (_name, open) => {
  let orders: OrdersRepository;

  beforeEach(async () => {
    orders = await open();
  });

  /** Places one order whose lines are named after it, as the server does. */
  const place = (change: Partial<Order> = {}, secret = `secret-${(next += 1)}`, now = NOW): Promise<PlaceOutcome> => {
    const id = change.id ?? `order-${(next += 1)}`;
    return orders.place({ order: order({ id, lines: [line({ id: `${id}:1` }), line({ id: `${id}:2`, itemId: 'chai' })], placedAt: now.toISOString(), ...change }), secretHash: secret, startNumber: 501, maxWaiting: 60 }, now);
  };
  const placed = async (...args: Parameters<typeof place>): Promise<Order> => {
    const outcome = await place(...args);
    if (!outcome.ok) throw new Error(outcome.refusal.message);
    return outcome.order;
  };

  it('gives 20 orders sent at once 20 numbers in a row', async () => {
    const made = await Promise.all(Array.from({ length: 20 }, (_, index) => placed({ sourceId: `t${index}` })));
    expect(made.map((entry) => entry.number).sort()).toEqual(Array.from({ length: 20 }, (_, index) => 501 + index));
    expect(await orders.open('r1', NOW)).toHaveLength(20);
  });

  it('makes one order from a double tap and from a late retry', async () => {
    const [first, second] = await Promise.all([placed({ id: 'a' }, 'same'), placed({ id: 'b' }, 'same')]);
    expect(second).toMatchObject({ id: first.id, number: first.number });
    await orders.change('r1', [first.id], (current) => applyMove(current, { type: 'cancel', orderId: first.id, reason: 'Guest left' }, later(1)), later(1));
    expect(await placed({ id: 'c' }, 'same', later(2))).toMatchObject({ id: first.id, state: 'cancelled' });
  });

  it('gives the secret’s hash of the restaurant’s own orders that are asked for', async () => {
    const one = await placed({}, 'hash-one');
    const two = await placed({ state: 'completed', readyAt: NOW.toISOString(), endedAt: NOW.toISOString() }, 'hash-two');
    await placed({}, 'hash-three');
    const elsewhere = await placed({ restaurantId: 'r2' }, 'hash-four');
    expect(await orders.secretHashes('r1', [one.id, two.id, elsewhere.id, 'gone'])).toEqual(new Map([[one.id, 'hash-one'], [two.id, 'hash-two']]));
    expect(await orders.secretHashes('r1', [])).toEqual(new Map());
  });

  it('keeps an order that is already over when it is placed among the finished ones', async () => {
    const { id } = await placed({ state: 'completed', readyAt: NOW.toISOString(), endedAt: NOW.toISOString() });
    expect(await orders.open('r1', later(1))).toEqual([]);
    expect(await orders.finished('r1', NOW, ['completed'], null, later(1))).toMatchObject([{ id }]);
  });

  it('stops at exactly 10 waiting orders a table, however fast they come', async () => {
    const outcomes = await Promise.all(Array.from({ length: 15 }, () => place()));
    expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(10);
    expect(outcomes.find((outcome) => !outcome.ok)).toMatchObject({ refusal: { kind: 'busy' } });
    expect((await place({ sourceId: 't2' })).ok).toBe(true);
    const [first] = await orders.open('r1', NOW);
    await orders.change('r1', [first.id], (current) => applyMove(current, { type: 'start', lineIds: [current.lines[0].id] }, later(1)), later(1));
    expect((await place()).ok).toBe(true);
  });

  it('finds every finished order that still owes a refund, whatever its day, until it is given back', async () => {
    const { id } = await placed({ payFirst: true, queuedAt: null });
    await placed({ id: 'unpaid' });
    await placed({ id: 'other', restaurantId: 'r2' });
    const move = (orderId: string, ...moves: readonly AnyMove[]) => orders.change('r1', [orderId], (current) => moves.reduce((entry, next) => play(entry, next, later(1)), current), later(1));
    await move(id, { type: 'paid', orderId: id, amountPaise: 24_000 });
    expect(await orders.owed('r1', later(2))).toEqual([]);
    await move(id, { type: 'cancel', orderId: id, reason: 'x' });
    await move('unpaid', { type: 'cancel', orderId: 'unpaid', reason: 'x' });
    expect((await orders.owed('r1', later(26 * 60))).map((entry) => entry.id)).toEqual([id]);
    await move(id, { type: 'refunded', orderId: id, amountPaise: 24_000 });
    expect(await orders.owed('r1', later(26 * 60))).toEqual([]);
  });

  it('stops order, cancel, repeat: cancelled orders count toward 20 from a table and 60 from reception or a kiosk in 10 minutes', async () => {
    const spam = async (change: Partial<Order>, times: number): Promise<readonly boolean[]> => {
      const results: boolean[] = [];
      for (let index = 0; index < times; index += 1) {
        const outcome = await place(change);
        if (outcome.ok) await orders.change('r1', [outcome.order.id], (current) => applyMove(current, { type: 'cancel', orderId: current.id, reason: 'Guest left' }, NOW), NOW);
        results.push(outcome.ok);
      }
      return results;
    };
    expect((await spam({}, 22)).filter(Boolean)).toHaveLength(20);
    expect(await place()).toMatchObject({ ok: false, refusal: { kind: 'busy' } });
    expect((await place({ sourceId: 't2' })).ok).toBe(true);
    expect((await place({ restaurantId: 'r2' })).ok).toBe(true);
    expect((await place({ test: true })).ok).toBe(true);
    expect((await place({}, 'ten-minutes-on', later(10))).ok).toBe(true);
    for (const source of ['reception', 'kiosk'] as const) expect((await spam({ source, sourceId: source }, 62)).filter(Boolean)).toHaveLength(60);
  }, 20_000);

  it('stops at the owner’s limit for the whole restaurant, and never for staff', async () => {
    const ask = (sourceId: string, maxWaiting: number | null) => orders.place({ order: order({ id: sourceId, sourceId }), secretHash: sourceId, startNumber: 1, maxWaiting }, NOW);
    for (let index = 0; index < 5; index += 1) expect((await ask(`t${index}`, 5)).ok).toBe(true);
    expect(await ask('t5', 5)).toMatchObject({ ok: false, refusal: { kind: 'busy' } });
    expect((await ask('counter', null)).ok).toBe(true);
    expect((await ask('t6', 7)).ok).toBe(true);
  });

  it('never counts test orders toward a place’s limit', async () => {
    for (let index = 0; index < 25; index += 1) {
      const { id } = await placed({ test: true });
      await orders.change('r1', [id], (current) => applyMove(current, { type: 'cancel', orderId: id, reason: 'x' }, NOW), NOW);
    }
    expect((await place()).ok).toBe(true);
  });

  it('starts numbers again each day, past one still open, and separately per restaurant', async () => {
    expect((await placed()).number).toBe(501);
    expect((await placed({ businessDay: '2026-12-30' })).number).toBe(502);
    expect((await placed({ restaurantId: 'r2' })).number).toBe(501);
  });

  it('becomes ready once when two stations finish at the same moment', async () => {
    const { id } = await placed();
    const finish = (lineId: string) => orders.change('r1', [id], (current) => applyMove(current, { type: 'done', lineIds: [lineId] }, later(1)), later(1));
    const results = await Promise.all([finish(`${id}:1`), finish(`${id}:2`)]);
    expect(results.flat().filter(({ before, after }) => before.state !== 'ready' && after.state === 'ready')).toHaveLength(1);
    expect((await orders.open('r1', later(1)))[0].state).toBe('ready');
  });

  it('changes nothing in another restaurant, and nothing at all when the change throws', async () => {
    const [a, b] = [await placed({ id: 'a' }), await placed({ id: 'b' })];
    expect(await orders.change('r2', [a.id], () => { throw new Error('never called'); }, NOW)).toEqual([]);
    await expect(
      orders.change('r1', [a.id, b.id], (current) => {
        if (current.id === 'b') throw new Error('no');
        return applyMove(current, { type: 'start', lineIds: ['a:1'] }, later(1));
      }, later(1)),
    ).rejects.toThrow('no');
    expect((await orders.open('r1', NOW)).map((entry) => entry.state)).toEqual(['placed', 'placed']);
  });

  it('reads as the clock leaves it before any sweep, and sweeps other restaurants after a write', async () => {
    const named = await placed({ id: 'old', restaurantId: 'quiet', pickupName: 'Asha', lines: [line({ id: 'old:1', note: 'less spicy' })] }, 'old');
    expect(named.number).toBe(501);
    await placed({ id: 'unpaid', payFirst: true, queuedAt: null }, 'unpaid');
    expect(await orders.bySecret('unpaid', later(15))).toMatchObject({ state: 'closed' });
    expect(await orders.bySecret('old', later(24 * 60))).toMatchObject({ pickupName: '', state: 'closed' });

    await placed({}, 'new', later(24 * 60 + 1));
    // Read with the old clock: what comes back now is what is stored.
    const stored = await orders.bySecret('old', NOW);
    expect(stored).toMatchObject({ pickupName: '', state: 'closed' });
    expect(stored?.lines[0].note).toBe('');
    expect(await orders.finished('quiet', NOW, ['closed'], null, NOW)).toHaveLength(1);
  });

  it('deletes orders after 30 days', async () => {
    await placed({}, 'month-old');
    await orders.sweep(later(30 * 24 * 60 - 1));
    expect(await orders.bySecret('month-old', NOW)).not.toBeNull();
    await orders.sweep(later(30 * 24 * 60 + 1));
    expect(await orders.bySecret('month-old', NOW)).toBeNull();
  });

  it('lists what finished since a moment, newest first, whatever day it was placed', async () => {
    for (const [id, minute] of [['a', 5], ['b', 9], ['c', 7]] as const) {
      await placed({ id });
      await orders.change('r1', [id], (current) => applyMove(current, { type: 'cancel', orderId: id, reason: 'Mistake' }, later(minute)), later(minute));
    }
    await placed({ id: 'd' });
    await orders.change('r1', ['d'], (current) => applyMove(applyMove(current, { type: 'done', lineIds: ['d:1', 'd:2'] }, later(1)), { type: 'complete', orderId: 'd' }, later(1)), later(1));
    const ids = async (...args: Parameters<OrdersRepository['finished']>) => (await orders.finished(...args)).map((entry) => entry.id);
    expect(await ids('r1', NOW, ['cancelled', 'closed'], 2, later(10))).toEqual(['b', 'c']);
    expect(await ids('r1', later(7), ['cancelled', 'closed'], null, later(10))).toEqual(['b', 'c']);
    expect(await ids('r1', NOW, ['completed'], null, later(10))).toEqual(['d']);
    expect(await orders.open('r1', later(10))).toEqual([]);
  });

  it('keeps the ready alert’s address only while the order is open', async () => {
    await placed({ id: 'a' }, 'mine');
    expect(await orders.setPush('unknown', push)).toBe(false);
    expect(await orders.setPush('mine', push)).toBe(true);
    const end = (minute: number) => orders.change('r1', ['a'], (current) => applyMove(current, { type: minute === 1 ? 'done' : 'complete', orderId: 'a', lineIds: ['a:1', 'a:2'] }, later(minute)), later(minute));
    expect((await end(1))[0].push).toEqual(push);
    await end(2);
    const reopened = await orders.change('r1', ['a'], (current) => applyMove(current, { type: 'reopen', orderId: 'a' }, later(3)), later(3));
    expect(reopened[0]).toMatchObject({ push: null, after: { state: 'ready' } });
    await orders.setPush('mine', push);
    await orders.setPush('mine', null);
    expect((await orders.change('r1', ['a'], (current) => current, later(4)))[0].push).toBeNull();
  });

  it('remembers when each device was last on', async () => {
    await orders.checkIn('r1', 'd1', NOW);
    await orders.checkIn('r1', 'd1', later(1));
    await orders.checkIn('r2', 'd2', NOW);
    expect(await orders.checkIns('r1')).toEqual({ d1: later(1).toISOString() });
  });
});

describe('the orders table', () => {
  it('says busy, with nothing saved and the connection given back, when the database gives up waiting', async () => {
    let released = 0;
    const asked: string[] = [];
    const stuck = (code: string) => {
      const query = async (text: string) => {
        asked.push(text);
        if (text.includes('advisory_xact_lock') || text.includes('FOR UPDATE')) throw Object.assign(new Error('gave up'), { code });
        return { rows: [] };
      };
      return new PostgresOrdersRepository({ query, connect: async () => ({ query, release: () => void (released += 1) }) });
    };
    const request = { order: order(), secretHash: 'x', startNumber: 1, maxWaiting: 60 };
    await expect(stuck('55P03').place(request, NOW)).rejects.toBeInstanceOf(BusyError);
    await expect(stuck('40P01').change('r1', ['o1'], (current) => current, NOW)).rejects.toBeInstanceOf(BusyError);
    await expect(stuck('23505').place(request, NOW)).rejects.toThrow('gave up');
    expect(released).toBe(3);
    expect(asked.filter((text) => text === 'ROLLBACK')).toHaveLength(3);
    expect(asked).not.toContain('COMMIT');
  });

  it('says busy when no connection comes, and gives back one that comes late', async () => {
    vi.useFakeTimers();
    try {
      let give: (client: { query: () => Promise<never>; release: () => void }) => void = () => undefined;
      const release = vi.fn();
      const query = async (): Promise<never> => Promise.reject(new Error('never asked'));
      const orders = new PostgresOrdersRepository({ query, connect: () => new Promise((resolve) => (give = resolve)) });
      const asked = expect(orders.change('r-late', ['o1'], (current) => current, NOW)).rejects.toBeInstanceOf(BusyError);
      await vi.advanceTimersByTimeAsync(4_000);
      await asked;
      give({ query, release });
      await vi.advanceTimersByTimeAsync(0);
      expect(release).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears every name that is due in one sweep, however many there are', async () => {
    await pool.query('DELETE FROM orders');
    const orders = new PostgresOrdersRepository(pool);
    await orders.place({ order: order({ id: 'first', pickupName: 'Asha' }), secretHash: 'first', startNumber: 1, maxWaiting: 60 }, NOW);
    await pool.query(`INSERT INTO orders (id, restaurant_id, secret_hash, business_day, number, placed_at, tick_at, body)
      SELECT 'copy-' || n, restaurant_id, 'copy-' || n, business_day, number + n, placed_at, tick_at, body || jsonb_build_object('id', 'copy-' || n) FROM orders, generate_series(1, 450) AS n`);
    await orders.sweep(later(24 * 60));
    expect((await pool.query(`SELECT id FROM orders WHERE body->>'pickupName' <> ''`)).rows).toEqual([]);
  });

  it('sweeps past an order it can’t read', async () => {
    await pool.query('DELETE FROM orders');
    const orders = new PostgresOrdersRepository(pool);
    for (const id of ['bad', 'good']) await orders.place({ order: order({ id, sourceId: id }), secretHash: id, startNumber: 1, maxWaiting: 60 }, NOW);
    await pool.query(`UPDATE orders SET body = '{}' WHERE id = 'bad'`);
    await orders.sweep(later(7 * 60));
    expect(await orders.bySecret('good', NOW)).toMatchObject({ state: 'closed' });
  });
});
