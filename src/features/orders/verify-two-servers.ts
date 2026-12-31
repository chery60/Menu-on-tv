import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDatabase } from '@netlify/database';
import type { DocumentPool } from '@/lib/document-store';

/**
 * A database of its own on a real Postgres server, for what two servers do at once: PGlite has one connection, so it
 * can't show that. Tests skip unless STOCK_TEST_PG names a server, as in postgres://me@127.0.0.1:5432/postgres.
 */
export const REAL_POSTGRES = process.env.STOCK_TEST_PG;

export type EndingPool = DocumentPool & { end(): Promise<void> };

/** With every migration in, and a pool for each server. `drop` takes away only this one. */
export async function openRealDatabase(): Promise<{ readonly pools: readonly [EndingPool, EndingPool]; readonly drop: () => Promise<void> }> {
  const name = `two_servers_${randomUUID().replaceAll('-', '')}`;
  const open = (database?: string): EndingPool => {
    const url = new URL(REAL_POSTGRES ?? '');
    if (database) url.pathname = `/${database}`;
    return getDatabase({ connectionString: url.href }).pool as unknown as EndingPool;
  };
  const admin = open();
  await admin.query(`CREATE DATABASE ${name}`);
  const pools = [open(name), open(name)] as const;
  const migrations = join(process.cwd(), 'netlify/database/migrations');
  for (const file of readdirSync(migrations).filter((entry) => entry.endsWith('.sql')).sort()) await pools[0].query(readFileSync(join(migrations, file), 'utf8'));
  const drop = async (): Promise<void> => {
    await Promise.all(pools.map((pool) => pool.end()));
    await admin.query(`DROP DATABASE IF EXISTS ${name}`);
    await admin.end();
  };
  return { pools, drop };
}
