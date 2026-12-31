import { sellOutDishesAction, undoSellOutAction } from '@/app/studio/stock/actions';
import type { Restaurant } from '@/features/accounts/schema';
import { logger } from '@/lib/logger';
import { loadLowStock } from '../studio';
import { LowStockCard } from './low-stock-card';

/** For Today, in one line: the card when something is low, and nothing otherwise. Stock that can't be read never takes Today down with it. */
export async function LowStockToday({ restaurant, now }: { readonly restaurant: Restaurant; readonly now: Date }) {
  const low = await loadLowStock(restaurant, now).catch((error: unknown) => {
    logger.error('stock.low_failed', error, { restaurantId: restaurant.id });
    return [];
  });
  return <LowStockCard low={low} actions={{ sellOutDishesAction, undoSellOutAction }} />;
}
