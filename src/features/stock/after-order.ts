import 'server-only';
import { after } from 'next/server';
import type { Restaurant } from '@/features/accounts/schema';
import { logger } from '@/lib/logger';
import { followOrders } from './follow';

/**
 * Has stock follow orders that were just saved, once the reply is on its way. It never throws and nobody waits for it:
 * a sale goes on whatever happens to stock, and what is missed here is caught when Stock opens and every hour (ADR-016).
 */
export function stockFollows(restaurant: Restaurant, orderIds: readonly string[]): void {
  const run = async (): Promise<void> => {
    try {
      await followOrders(restaurant, orderIds, new Date());
    } catch (error) {
      logger.error('stock.follow_failed', error, { restaurantId: restaurant.id });
    }
  };
  try {
    after(run);
  } catch (error) {
    logger.error('stock.follow_failed', error, { restaurantId: restaurant.id });
  }
}
