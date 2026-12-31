import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDatabase } from '@netlify/database';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyMove } from '@/features/orders/lifecycle';
import type { OrderMove } from '@/features/orders/schema';
import { line, order } from '@/features/orders/test-fixtures';
import type { DocumentPool } from '@/lib/document-store';
import type { RecordKind } from './contract';
import type { Following } from './ledger';
import type { RecordRequest } from './movements';

/**
 * Two servers moving one restaurant's stock at once, on real Postgres: PGlite has one connection, so it can't show this.
 * Skipped unless STOCK_TEST_PG names a server, as in postgres://me@127.0.0.1:5432/postgres. It makes a database of its
 * own there and drops only that one.
 */

const SERVER = process.env.STOCK_TEST_PG;
const DAY = '2026-12-29';
const PANEER = 'paneer';
type Pool = DocumentPool & { end(): Promise<void> };

describe.skipIf(!SERVER)('two servers', { timeout: 60_000 }, () => {
  const name = `stock_test_${randomUUID().replaceAll('-', '')}`;
  let admin: Pool;
  let pools: readonly Pool[] = [];
  let clock = Date.parse('2026-12-29T07:00:00.000Z');
  const now = (): Date => new Date((clock += 1_000));
  const open = (database?: string): Pool => {
    const url = new URL(SERVER ?? '');
    if (database) url.pathname = `/${database}`;
    return getDatabase({ connectionString: url.href }).pool as unknown as Pool;
  };

  beforeAll(async () => {
    admin = open();
    await admin.query(`CREATE DATABASE ${name}`);
    pools = [open(name), open(name)];
    const migrations = join(process.cwd(), 'netlify/database/migrations');
    for (const file of readdirSync(migrations).filter((entry) => entry.endsWith('.sql')).sort()) await pools[0].query(readFileSync(join(migrations, file), 'utf8'));
  }, 60_000);
  afterAll(async () => {
    await Promise.all(pools.map((pool) => pool.end()));
    await admin.query(`DROP DATABASE IF EXISTS ${name}`);
    await admin.end();
  });

  /** Each has its own copy of the code, so nothing but the database keeps them apart. */
  const server = async (pool: Pool) => {
    vi.resetModules();
    const [{ PostgresStockLedger }, { PostgresOrdersRepository }] = await Promise.all([import('./ledger-postgres'), import('@/features/orders/orders-postgres')]);
    return { ledger: new PostgresStockLedger(pool), orders: new PostgresOrdersRepository(pool) };
  };
  const servers = async () => [await server(pools[0]), await server(pools[1])] as const;
  const entry = (kind: RecordKind, amount: number, seen: string | null = null): RecordRequest => ({
    movements: [{ kind, ingredientId: PANEER, amount, at: now().toISOString(), day: DAY, key: randomUUID(), by: { userId: 'u', role: 'owner' } }],
    seenCounts: new Map([[PANEER, seen]]),
  });

  it('add up what both save, record one save once, and let one of two counts ask', async () => {
    const [a, b] = await servers();
    const id = randomUUID();
    const paneer = async () => (await a.ledger.levels(id)).get(PANEER);
    await a.ledger.record(id, entry('counted', 1_000));
    await Promise.all(Array.from({ length: 40 }, (_, index) => (index % 2 ? a : b).ledger.record(id, index % 4 < 2 ? entry('bought', 100) : entry('wasted', -10))));
    expect((await paneer())?.level).toBe(1_000 + 20 * 100 - 20 * 10);
    const same = entry('bought', 7);
    await Promise.all(Array.from({ length: 10 }, (_, index) => (index % 2 ? a : b).ledger.record(id, same)));
    expect((await paneer())?.level).toBe(2_807);
    const seen = (await paneer())?.counted?.at;
    const counts = await Promise.all([a.ledger.record(id, entry('counted', 5, seen)), b.ledger.record(id, entry('counted', 6, seen))]);
    expect(counts.map(({ status }) => status).sort()).toEqual(['newer', 'saved']);
  });

  it('take an order once between them, also while it is started and undone', async () => {
    const [a, b] = await servers();
    const [id, orderId] = [randomUUID(), randomUUID()];
    const lineId = `${orderId}:1`;
    const recipes: Following['recipes'] = [{ itemId: 'dosa', size: '', uses: [{ ingredientId: PANEER, amount: 100, since: '2026-01-01T00:00:00.000Z' }] }];
    await a.ledger.record(id, entry('counted', 10_000));
    await a.orders.place({ order: order({ id: orderId, restaurantId: id, lines: [line({ id: lineId, quantity: 2 })], placedAt: now().toISOString() }), secretHash: randomUUID(), startNumber: 1, maxWaiting: null }, now());
    const follow = (one: typeof a) => one.ledger.follow(id, async () => ({ orders: await one.orders.byIds(id, [orderId], now()), recipes, dayOf: () => DAY }));
    const move = (one: typeof a, type: 'start' | 'undo') => one.orders.change(id, [orderId], (current) => applyMove(current, { type, lineIds: [lineId] } satisfies OrderMove, now()), now());
    const level = async () => (await a.ledger.levels(id)).get(PANEER)?.level;
    await move(a, 'start');
    await Promise.all(Array.from({ length: 12 }, (_, index) => follow(index % 2 ? a : b)));
    expect(await level()).toBe(9_800);
    for (let index = 0; index < 20; index += 1) {
      const [one, isStart] = [index % 2 ? a : b, index % 2 === 1];
      await Promise.all([move(one, isStart ? 'start' : 'undo').then(() => follow(one)), follow(a), follow(b)]);
      expect(await level()).toBe(isStart ? 9_800 : 10_000);
    }
  });
});
