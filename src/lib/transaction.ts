import type { DocumentClient, DocumentPool } from './document-store';
import { BusyError } from './lanes';

/** How long a write waits for a row or a lock, and for any one query, before it gives up and says busy. */
const BEGIN = `BEGIN; SET LOCAL lock_timeout = '4s'; SET LOCAL statement_timeout = '8s'`;

/** How long a write waits for a connection to the database. */
const CONNECT_MS = 4_000;

/** Postgres gave up before anything was saved: a lock or a query took too long, two writes crossed, or it has no room for another connection. */
const GAVE_UP: ReadonlySet<unknown> = new Set(['55P03', '57014', '40P01', '40001', '53300']);
const gaveUp = (error: unknown): boolean => error instanceof Error && 'code' in error && GAVE_UP.has(error.code);

/** Runs it in one transaction. A `BusyError` means nothing was saved. Call it through a `Lanes`, so writes never use up the pool. */
export async function inTransaction<R>(pool: DocumentPool, run: (client: DocumentClient) => Promise<R>): Promise<R> {
  try {
    return await commit(pool, run);
  } catch (error) {
    throw gaveUp(error) ? new BusyError({ cause: error }) : error;
  }
}

/** A connection, or a `BusyError` when none comes: waiting for one would hold the caller's place in line for good. */
async function connect(pool: DocumentPool): ReturnType<DocumentPool['connect']> {
  const asked = pool.connect();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new BusyError()), CONNECT_MS);
  });
  try {
    return await Promise.race([asked, late]);
  } catch (error) {
    // One that comes after all goes straight back.
    asked.then((client) => client.release(), () => undefined);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function commit<R>(pool: DocumentPool, run: (client: DocumentClient) => Promise<R>): Promise<R> {
  const client = await connect(pool);
  try {
    await client.query(BEGIN);
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
