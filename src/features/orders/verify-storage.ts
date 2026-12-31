import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '@netlify/database';
import { NetlifyDB } from '@netlify/database-dev';
import type * as DocumentStoreModule from '@/lib/document-store';
import type { DocumentPool, DocumentStoreOptions } from '@/lib/document-store';

/** QA's switch between the two kinds of storage, so one check runs through the real routes on the JSON file and on Postgres (PGlite). */

export const STORES = ['the JSON file', 'Postgres'] as const;
export type StoreName = (typeof STORES)[number];

const FILES = ['ACCOUNTS', 'MENUS', 'PROMOS', 'SCREENS', 'ORDERING', 'ORDERS', 'STOCK', 'STOCK_LEVELS'];

type Pool = DocumentPool & { end(): Promise<void> };
let database: NetlifyDB | null = null;
let postgres: Pool | null = null;
let current: Pool | null = null;
let directory = '';

/** For `vi.mock('@/lib/document-store', ...)`: the real module, but which pool it uses can change between checks. */
export function switchable(real: typeof DocumentStoreModule): typeof DocumentStoreModule {
  return { ...real, databasePool: () => current, openDocumentStore: <T>(options: DocumentStoreOptions<T>) => real.openDocumentStore(options, current) };
}

export async function startPostgres(): Promise<void> {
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
