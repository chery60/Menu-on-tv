import { dataFilePath } from '@/lib/data-path';
import { databasePool } from '@/lib/document-store';
import type { ShiftsRepository } from './repository';
import { FileShiftsRepository } from './shifts-file';
import { PostgresShiftsRepository } from './shifts-postgres';

/** The tables when Netlify Database is configured, else a JSON file. */
export function getShiftsRepository(): ShiftsRepository {
  const pool = databasePool();
  return pool ? new PostgresShiftsRepository(pool) : new FileShiftsRepository(dataFilePath('shifts.json', process.env.SHIFTS_DATA_FILE));
}
