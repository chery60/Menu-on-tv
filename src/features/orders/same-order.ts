import 'server-only';
import { hashSecret } from '@/features/screens/tokens';
import { OrderingError } from './lifecycle';
import type { Order, OrderLine } from './schema';

/** Telling an order that is sent again from another one sent with its secret (MT-115). */

type Dish = Pick<OrderLine, 'itemId' | 'size' | 'quantity' | 'note'>;

/**
 * What was ordered, whatever it cost, and however a deal split its lines. A hash with the order's secret, which we don't
 * keep: a guest's note can't be guessed from it once the note itself is cleared.
 */
export function placedAs(secret: string, lines: readonly Dish[]): string {
  const counts = lines.reduce<ReadonlyMap<string, number>>((all, { itemId, size, note, quantity }) => {
    const dish = JSON.stringify([itemId, size, note.trim()]);
    return new Map([...all, [dish, (all.get(dish) ?? 0) + quantity]]);
  }, new Map());
  return hashSecret(JSON.stringify([secret, ...[...counts].sort(([a], [b]) => (a < b ? -1 : 1))]));
}

/** The order we have for this secret, unless it was first sent with other dishes. One from before we noted what was ordered always counts as the same. */
export function sameOrder(order: Order, secret: string, lines: readonly Dish[]): Order {
  if (!order.placedAs || order.placedAs === placedAs(secret, lines)) return order;
  throw new OrderingError(`Order ${order.number} was already sent with other dishes. Change it in Orders.`, { kind: 'other-dishes', orderId: order.id, orderNumber: order.number });
}
