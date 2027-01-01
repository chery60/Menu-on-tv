import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDatabase } from '@netlify/database';
import { vi } from 'vitest';
import type { DocumentPool } from '@/lib/document-store';

/**
 * A database of its own on a real Postgres server, for what two servers do at once: PGlite has one connection, so it
 * can't show that. Tests skip unless STOCK_TEST_PG names a server, as in postgres://me@127.0.0.1:5432/postgres.
 */
export const REAL_POSTGRES = process.env.STOCK_TEST_PG;

export type EndingPool = DocumentPool & { end(): Promise<void> };

interface RealDatabase {
  readonly pools: readonly [EndingPool, EndingPool];
  /** Whatever is imported from now on is a server of its own, with its own connections: nothing but the database keeps it apart from the one before. */
  readonly startServer: () => Promise<void>;
  /** Takes away only this database. */
  readonly drop: () => Promise<void>;
}

/** With every migration in. `pools` are for what takes a pool itself; what opens its own storage needs `startServer`. */
export async function openRealDatabase(): Promise<RealDatabase> {
  const name = `two_servers_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(REAL_POSTGRES ?? '');
  const open = (): EndingPool => getDatabase({ connectionString: url.href }).pool as unknown as EndingPool;
  const admin = open();
  await admin.query(`CREATE DATABASE ${name}`);
  url.pathname = `/${name}`;
  const pools = [open(), open()] as const;
  const servers: EndingPool[] = [];
  const startServer = async (): Promise<void> => {
    vi.resetModules();
    // Another test file in this worker may have left its mock. We make none: two servers would share the real module inside it, with the queue that puts one server's saves in turn.
    vi.doUnmock('@/lib/document-store');
    vi.stubEnv('NETLIFY_DB_URL', url.href);
    const { databasePool } = await import('@/lib/document-store');
    servers.push(databasePool() as EndingPool);
  };
  const migrations = join(process.cwd(), 'netlify/database/migrations');
  for (const file of readdirSync(migrations).filter((entry) => entry.endsWith('.sql')).sort()) await pools[0].query(readFileSync(join(migrations, file), 'utf8'));
  const drop = async (): Promise<void> => {
    vi.unstubAllEnvs();
    await Promise.all([...pools, ...servers].map((pool) => pool.end()));
    await admin.query(`DROP DATABASE IF EXISTS ${name}`);
    await admin.end();
  };
  return { pools, startServer, drop };
}
