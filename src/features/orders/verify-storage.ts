import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '@netlify/database';
import { NetlifyDB } from '@netlify/database-dev';
import type * as DocumentStoreModule from '@/lib/document-store';
import type { DocumentPool, DocumentStoreOptions } from '@/lib/document-store';
import type { Bill, BillPayment } from './bill';

/** QA's switch between the two kinds of storage, so one check runs through the real routes on the JSON file and on Postgres. That is PGlite, which has one connection, unless `QA_POSTGRES_URL` names a real server to make a database on: only there can two saves really meet. */

export const STORES = ['the JSON file', 'Postgres'] as const;
export type StoreName = (typeof STORES)[number];

const FILES = ['ACCOUNTS', 'MENUS', 'PROMOS', 'SCREENS', 'ORDERING', 'ORDERS', 'STOCK', 'STOCK_LEVELS', 'SHIFTS', 'COUNTER'];

type Pool = DocumentPool & { end(): Promise<void> };
let database: NetlifyDB | null = null;
let postgres: Pool | null = null;
let current: Pool | null = null;
let directory = '';

/** For `vi.mock('@/lib/document-store', ...)`: the real module, but which pool it uses can change between checks. */
export function switchable(real: typeof DocumentStoreModule): typeof DocumentStoreModule {
  return { ...real, databasePool: () => current, openDocumentStore: <T>(options: DocumentStoreOptions<T>) => real.openDocumentStore(options, current) };
}

export const hasRealPostgres = Boolean(process.env.QA_POSTGRES_URL);

/** A new database on the real server, with the same migrations. */
async function startRealPostgres(server: string): Promise<void> {
  const name = `qa_${randomUUID().replaceAll('-', '')}`;
  const admin = getDatabase({ connectionString: server }).pool as unknown as Pool;
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const url = new URL(server);
  url.pathname = `/${name}`;
  postgres = getDatabase({ connectionString: url.href }).pool as unknown as Pool;
  const folder = join(process.cwd(), 'netlify/database/migrations');
  for (const file of (await readdir(folder)).filter((entry) => entry.endsWith('.sql')).sort()) await postgres.query(await readFile(join(folder, file), 'utf8'));
}

export async function startPostgres(): Promise<void> {
  if (process.env.QA_POSTGRES_URL) return startRealPostgres(process.env.QA_POSTGRES_URL);
  database = new NetlifyDB({ logger: () => undefined });
  const connectionString = await database.start();
  await database.applyMigrations(join(process.cwd(), 'netlify/database/migrations'));
  postgres = getDatabase({ connectionString }).pool as unknown as Pool;
}

export async function stopPostgres(): Promise<void> {
  current = null;
  await postgres?.end();
  await database?.stop();
}

/** Starts from nothing in the chosen storage. */
export async function openStorage(name: StoreName): Promise<void> {
  directory = await mkdtemp(join(tmpdir(), 'menuontv-verify-orders-'));
  for (const file of FILES) process.env[`${file}_DATA_FILE`] = join(directory, `${file.toLowerCase()}.json`);
  current = name === 'Postgres' ? postgres : null;
  if (name === 'Postgres' && !current) throw new Error('Call startPostgres first.');
  if (current) for (const table of ['orders', 'device_checkins', 'documents']) await current.query(`DELETE FROM ${table}`);
}

export async function closeStorage(): Promise<void> {
  current = null;
  for (const file of FILES) delete process.env[`${file}_DATA_FILE`];
  await rm(directory, { recursive: true, force: true });
}

/** Every saved order as it lies in storage, with no clock rule applied on the way out. */
export async function storedOrders(): Promise<readonly Record<string, unknown>[]> {
  if (current) return (await current.query('SELECT * FROM orders ORDER BY placed_at, number')).rows;
  return (JSON.parse(await readFile(join(directory, 'orders.json'), 'utf8')) as { orders: Record<string, unknown>[] }).orders;
}

/** Puts a bill and the money for it straight in storage, past the app: how a check has a month of sales with figures it chose, and bills as they were before 2027. No bill: only money, for one that is there. */
export async function putBill(bill: Bill | null, payments: readonly BillPayment[]): Promise<void> {
  if (!current) {
    const path = join(directory, 'orders.json');
    const file = JSON.parse(await readFile(path, 'utf8').catch(() => '{"version":1,"orders":[],"checkIns":{},"bills":[],"payments":[]}')) as { bills: unknown[]; payments: unknown[] };
    await writeFile(path, JSON.stringify({ ...file, bills: [...file.bills, ...(bill ? [{ key: `put-${bill.id}`, bill }] : [])], payments: [...file.payments, ...payments] }));
    return;
  }
  if (bill) await current.query('INSERT INTO bills (id, restaurant_id, number, business_day, key, created_at, body) VALUES ($1, $2, $3, $4, $5, $6, $7)', [bill.id, bill.restaurantId, bill.number, bill.businessDay, `put-${bill.id}`, bill.createdAt, JSON.stringify(bill)]);
  for (const { id, restaurantId, billId, kind, method, paise, businessDay, key, at } of payments) {
    await current.query('INSERT INTO bill_payments (id, restaurant_id, bill_id, kind, method, paise, business_day, key, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [id, restaurantId, billId, kind, method, paise, businessDay, key, at]);
  }
}

/** A restaurant's bills as they lie in storage, by number. */
export async function storedBills(restaurantId: string): Promise<readonly Record<string, unknown>[]> {
  if (current) return (await current.query('SELECT body FROM bills WHERE restaurant_id = $1 ORDER BY number', [restaurantId])).rows.map((row) => row.body as Record<string, unknown>);
  const { bills } = JSON.parse(await readFile(join(directory, 'orders.json'), 'utf8')) as { bills: { bill: Bill }[] };
  return bills.map(({ bill }) => bill).filter((bill) => bill.restaurantId === restaurantId).sort((a, b) => a.number - b.number) as unknown as Record<string, unknown>[];
}

/** Rewrites every stored order, past the app: as one placed before an update was. */
export async function rewriteOrders(change: (order: Record<string, unknown>) => Record<string, unknown>): Promise<void> {
  if (current) {
    for (const { id, body } of (await current.query('SELECT id, body FROM orders')).rows) await current.query('UPDATE orders SET body = $2 WHERE id = $1', [id, JSON.stringify(change(body as Record<string, unknown>))]);
    return;
  }
  const path = join(directory, 'orders.json');
  const file = JSON.parse(await readFile(path, 'utf8')) as { orders: { order: Record<string, unknown> }[] };
  await writeFile(path, JSON.stringify({ ...file, orders: file.orders.map((record) => ({ ...record, order: change(record.order) })) }));
}

/** Everything saved about ordering, as text to search for what must not be there. */
export async function storedText(): Promise<string> {
  if (!current) return (await Promise.all(['ordering', 'orders'].map((name) => readFile(join(directory, `${name}.json`), 'utf8')))).join('\n');
  const tables = await Promise.all([current.query('SELECT * FROM orders'), current.query('SELECT * FROM device_checkins'), current.query(`SELECT * FROM documents WHERE name = 'ordering'`)]);
  return JSON.stringify(tables.map((table) => table.rows));
}

/** One statement straight at Postgres, past the app. */
export async function query(statement: string): Promise<readonly Record<string, unknown>[]> {
  if (!current) throw new Error('Only for Postgres.');
  return (await current.query(statement)).rows;
}

/** Makes every later read and write fail, as when the store is down. */
export function breakStorage(): void {
  const down = async (): Promise<never> => {
    throw new Error('connection refused');
  };
  if (current) current = { query: down, connect: down, end: async () => undefined };
  else for (const file of FILES) process.env[`${file}_DATA_FILE`] = directory;
}
