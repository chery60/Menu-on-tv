import { getOrdersRepository } from '../../src/features/orders/orders-store';
import { catchUpAll } from '../../src/features/stock/follow';
import { logger } from '../../src/lib/logger';

/**
 * Every hour, for every restaurant: closes orders whose time is up, clears names and notes before 24 hours and deletes
 * orders after 30 days (D3, ADR-010). Order writes sweep too; this covers the hours when nobody orders. Then stock
 * catches up with any order it missed (ADR-016), whether or not that worked.
 */
export default async function sweepOrders(): Promise<void> {
  const now = new Date();
  const [orders, stock] = [await settled('orders.sweep_failed', () => getOrdersRepository().sweep(now)), await settled('stock.catch_up_failed', () => catchUpAll(now))];
  if (!orders || !stock) throw new Error('The hourly clean-up did not finish.');
}

async function settled(event: string, run: () => Promise<void>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (error) {
    logger.error(event, error);
    return false;
  }
}

export const config = { schedule: '@hourly' };
