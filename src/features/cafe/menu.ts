import { MENU_FRAMES, paginateMenu } from '@/features/screen/loop';
import type { MenuItem, Restaurant } from '@/features/screen/types';

export const PRICE_STEP = 5;
const MIN_PRICE = 5;
const MAX_PRICE = 995;

export function findDish(restaurant: Restaurant, id: string): MenuItem | undefined {
  return restaurant.categories.flatMap((category) => category.items).find((item) => item.id === id);
}

/** The menu with one dish changed, as an owner's edit would leave it. Prices stay within the demo's range. */
export function withDish(restaurant: Restaurant, id: string, change: Partial<Pick<MenuItem, 'price' | 'soldOut'>>): Restaurant {
  const edit = change.price === undefined ? change : { ...change, price: Math.min(MAX_PRICE, Math.max(MIN_PRICE, change.price)) };
  return {
    ...restaurant,
    categories: restaurant.categories.map((category) => ({ ...category, items: category.items.map((item) => (item.id === id ? { ...item, ...edit } : item)) })),
  };
}

const COMBO = { chai: 'masala-chai', snack: 'samosa' } as const;

/**
 * What the café's TV plays beside the menu: the chai and samosa combo, struck through with the real total of the two.
 * It leaves the screen when either sells out, or when it would no longer be cheaper, as a true offer must.
 */
export function cafeRestaurant(restaurant: Restaurant): Restaurant {
  const [chai, snack] = [findDish(restaurant, COMBO.chai), findDish(restaurant, COMBO.snack)];
  const combo = restaurant.promos.find((promo) => promo.kind === 'combo');
  const separately = (chai?.price ?? 0) + (snack?.price ?? 0);
  const plays = combo?.price !== undefined && chai && snack && !chai.soldOut && !snack.soldOut && separately > combo.price;
  return { ...restaurant, ads: [], promos: plays ? [{ ...combo, wasPrice: separately }] : [] };
}

/** The Split layout's menu page a dish is on, so the TV can hold it on screen while it changes. */
export function pageOf(restaurant: Restaurant, id: string): number {
  const page = paginateMenu(restaurant.categories, MENU_FRAMES.split).findIndex((categories) => categories.some((category) => category.items.some((item) => item.id === id)));
  return Math.max(0, page);
}
