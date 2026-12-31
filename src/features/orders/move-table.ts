import 'server-only';
import { z } from 'zod';
import type { Restaurant } from '@/features/accounts/schema';
import { logger } from '@/lib/logger';
import { ALREADY_MOVED, OrderingError } from './lifecycle';
import { getOrderingRepository } from './ordering-repository';
import { getOrdersRepository } from './orders-store';
import type { Order } from './schema';
import { isUnpaid, MOST_ORDERS } from './settle';

/** Orders whose guests changed tables, or that were sent to the wrong one (MT-103). Their dishes don't change, so stock has nothing to follow. */

const id = z.string().min(1).max(64);
export const tableMoveSchema = z.object({
  orderIds: z.array(id).min(1, { error: 'Pick an order to move.' }).max(MOST_ORDERS),
  /** Where staff saw them: an order someone has moved since isn't moved again. */
  fromTableId: id,
  toTableId: id,
});
export type TableMove = z.infer<typeof tableMoveSchema>;

type Table = NonNullable<Order['table']>;

/** The order at its new table. Its number, prices, times and where it was ordered stay. Throws when it can't be moved. */
export function atTable(order: Order, fromTableId: string, to: Table, now: Date): Order {
  const { number, table } = order;
  if (!table || order.test) throw new OrderingError(`Order ${number} isn’t at a table, so it can’t be moved to one.`);
  // The same move again, after its reply was lost.
  if (table.id === to.id) return order;
  if (table.id !== fromTableId) throw new OrderingError(`Order ${number} is at ${table.name} now, so nothing was moved.`);
  if (order.paidAt) throw new OrderingError(`Order ${number} is paid, so it stays at ${table.name}. Tell the kitchen where to take it.`);
  if (!isUnpaid(order)) throw new OrderingError(`Order ${number} was cancelled or closed, so it can’t be moved.`);
  const first = order.firstTable ?? table;
  return { ...order, table: to, firstTable: first.id === to.id ? undefined : first, updatedAt: now.toISOString() };
}

/** Moves all of them or none, and says where they are now. A paused table will do: staff decide. */
export async function moveToTable(restaurant: Restaurant, { orderIds, fromTableId, toTableId }: TableMove, now: Date): Promise<string> {
  const ids = [...new Set(orderIds)];
  const orders = getOrdersRepository();
  const [{ tables }, found] = await Promise.all([getOrderingRepository().get(restaurant.id), orders.byIds(restaurant.id, ids, now)]);
  const table = tables.find((entry) => entry.id === toTableId);
  if (!table) throw new OrderingError('That table isn’t there any more. Pick another one.');
  if (found.length !== ids.length) throw new OrderingError(ALREADY_MOVED);
  const to = { id: table.id, name: table.name };
  await orders.change(restaurant.id, ids, (order) => atTable(order, fromTableId, to, now), now, 'no-payments');
  logger.info('orders.table_moved', { orders: ids.length });
  return ids.length === 1 ? `Order ${found[0].number} is now at ${to.name}.` : `${ids.length} orders are now at ${to.name}.`;
}
