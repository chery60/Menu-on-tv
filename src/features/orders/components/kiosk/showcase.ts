import type { GuestDish, GuestMenu } from '../../contract';

/** Dishes for the start screen's slip: today's special, then bestsellers, then the rest of the menu, all in stock. */
export function showcase(menu: Pick<GuestMenu, 'categories' | 'specialId'>): readonly GuestDish[] {
  const rank = (dish: GuestDish): number => (dish.id === menu.specialId ? 0 : dish.badges.includes('bestseller') ? 1 : 2);
  return menu.categories
    .flatMap((category) => category.dishes)
    .filter((dish) => !dish.soldOut)
    .toSorted((a, b) => rank(a) - rank(b));
}

/** The `page`-th slip of `size` dishes, starting again after the last one. */
export function slipPage(dishes: readonly GuestDish[], page: number, size: number): readonly GuestDish[] {
  const pages = Math.max(1, Math.ceil(dishes.length / size));
  const start = (page % pages) * size;
  return dishes.slice(start, start + size);
}
