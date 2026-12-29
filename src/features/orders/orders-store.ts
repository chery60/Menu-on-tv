import { dataFilePath } from '@/lib/data-path';
import { databasePool } from '@/lib/document-store';
import { FileOrdersRepository } from './orders-file';
import { PostgresOrdersRepository } from './orders-postgres';
import type { OrdersRepository } from './orders-repository';

/** The orders table when Netlify Database is configured, else the JSON file. */
export function getOrdersRepository(): OrdersRepository {
  const pool = databasePool();
  return pool ? new PostgresOrdersRepository(pool) : new FileOrdersRepository(dataFilePath('orders.json', process.env.ORDERS_DATA_FILE));
}
