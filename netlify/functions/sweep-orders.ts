import { getOrdersRepository } from '../../src/features/orders/orders-store';
import { logger } from '../../src/lib/logger';

/**
 * Every hour, for every restaurant: closes orders whose time is up, clears names and notes before 24 hours and deletes
 * orders after 30 days (D3, ADR-010). Order writes sweep too; this covers the hours when nobody orders.
 */
export default async function sweepOrders(): Promise<void> {
  try {
    await getOrdersRepository().sweep(new Date());
  } catch (error) {
    logger.error('orders.sweep_failed', error);
    throw error;
  }
}

export const config = { schedule: '@hourly' };
