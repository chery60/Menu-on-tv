import { getAccountsRepository } from '@/features/accounts/repository';
import type { Restaurant } from '@/features/accounts/schema';
import { businessDay } from '@/features/orders/day';
import { getOrdersRepository } from '@/features/orders/orders-store';
import { ORDER_STATES, isOver, type Order } from '@/features/orders/schema';
import { logger } from '@/lib/logger';
import { getStockBooks, getStockLedger } from './store';

/**
 * Makes stock agree with what was made (ADR-016): of an order that just changed, or of all the recent ones, which
 * catches what was missed. The hourly function runs this outside Next.js, so nothing here may need a request.
 */

const DAY_MS = 24 * 60 * 60_000;
/** How far back the hourly clean-up looks: it sees each order many times before it is older. */
const HOURLY_LOOKS_BACK_MS = 3 * DAY_MS;

type Site = Pick<Restaurant, 'id' | 'outlets'>;

async function follow({ id, outlets }: Site, orders: () => Promise<readonly Order[]>): Promise<void> {
  if ((await getStockBooks().get(id)).ingredients.length === 0) return;
  const { timeZone } = outlets[0];
  const moved = await getStockLedger().follow(id, async () => ({ orders: await orders(), recipes: (await getStockBooks().get(id)).recipes, dayOf: (at) => businessDay(new Date(at), timeZone) }));
  if (moved > 0) logger.info('stock.moved', { movements: moved });
}

export const followOrders = (site: Site, orderIds: readonly string[], now: Date): Promise<void> => follow(site, () => getOrdersRepository().byIds(site.id, orderIds, now));

/** A page looks one day back, since someone is waiting for it. */
export const catchUp = (site: Site, now: Date, looksBackMs = DAY_MS): Promise<void> =>
  follow(site, async () => {
    const orders = getOrdersRepository();
    const open = await orders.open(site.id, now);
    // Read after the open ones, so an order that ends in between is in at least one of the two; this copy is the newer.
    const ended = await orders.finished(site.id, new Date(now.getTime() - looksBackMs), ORDER_STATES.filter(isOver), null, now);
    return [...new Map([...open, ...ended].map((order) => [order.id, order])).values()];
  });

/** Every restaurant that tracks something. One that fails doesn't stop the rest. */
export async function catchUpAll(now: Date): Promise<void> {
  for (const restaurantId of await getStockBooks().tracking()) {
    try {
      const restaurant = await getAccountsRepository().restaurant(restaurantId);
      if (restaurant) await catchUp(restaurant, now, HOURLY_LOOKS_BACK_MS);
    } catch (error) {
      logger.error('stock.catch_up_failed', error, { restaurantId });
    }
  }
}
