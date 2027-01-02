import { showsAt } from '@/features/menu/dayparts';
import { isSoldOut } from '@/features/menu/edit';
import type { Menu, MenuCategoryData, MenuItemData } from '@/features/menu/schema';
import { photoUrl } from '@/features/menu/to-screen';
import { emojiFor } from '@/features/screen/visitor-menu';
import type { LocalClock } from '@/lib/local-date';
import type { GuestCategory, GuestDish } from './contract';
import type { Deal } from './deals';

/** What of the menu is served at a moment, on the server and on a device without internet (MT-115). Pure, and safe to import in the browser. */

function guestDish(item: MenuItemData, today: string, fssai: boolean): GuestDish {
  return {
    id: item.id,
    name: item.name,
    nameHi: item.nameHi,
    description: item.description,
    prices: item.prices.map((price) => ({ size: item.prices.length === 1 ? '' : price.label, paise: price.paise })),
    diet: item.diet,
    badges: item.badges,
    photo: item.photo ? photoUrl(item.photo) : null,
    emoji: item.emoji || emojiFor(item.name, item.diet),
    soldOut: isSoldOut(item, today),
    kcal: fssai ? item.kcal : null,
    serving: fssai ? item.serving : '',
    allergens: fssai ? item.allergens : [],
  };
}

const guestCategory = (category: MenuCategoryData, today: string, fssai: boolean): GuestCategory => ({
  id: category.id,
  name: category.name,
  nameHi: category.nameHi,
  dishes: category.items.filter((item) => !item.hidden).map((item) => guestDish(item, today, fssai)),
});

/** What is served at this moment. */
export const servedNow = (menu: Menu, clock: LocalClock, fssai: boolean): readonly GuestCategory[] =>
  menu.categories
    .filter((category) => showsAt(category.daypart ?? null, clock))
    .map((category) => guestCategory(category, clock.today, fssai))
    .filter((category) => category.dishes.length > 0);

/** The deals whose every dish is served at this moment. */
export function dealsServed(deals: readonly Deal[], categories: readonly GuestCategory[]): readonly Deal[] {
  const served = new Set(categories.flatMap((category) => category.dishes.map((dish) => dish.id)));
  return deals.filter((deal) => deal.dishes.every((dish) => served.has(dish.itemId)));
}
