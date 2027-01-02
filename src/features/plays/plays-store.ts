import { dataFilePath } from '@/lib/data-path';
import { databasePool } from '@/lib/document-store';
import { FilePlaysRepository } from './plays-file';
import { PostgresPlaysRepository } from './plays-postgres';
import type { PlaysRepository } from './plays-repository';

/** The plays table when Netlify Database is configured, else the JSON file. */
export function getPlaysRepository(): PlaysRepository {
  const pool = databasePool();
  return pool ? new PostgresPlaysRepository(pool) : new FilePlaysRepository(dataFilePath('plays.json', process.env.PLAYS_DATA_FILE));
}
