import type { GuestCategory, GuestDish } from '../../contract';

/** What a guest is looking for: typed words, and whether to leave out dishes that aren't vegetarian. */
export interface DishFilter {
  readonly typed: string;
  readonly vegOnly: boolean;
}

export const NO_FILTER: DishFilter = { typed: '', vegOnly: false };

/** A menu of this many dishes or more gets a "Find a dish" box, like the owner's lists. */
export const SEARCH_FROM = 12;

const dishesOf = (categories: readonly GuestCategory[]): readonly GuestDish[] => categories.flatMap((category) => category.dishes);

/** "Veg only" helps only where the menu has both. */
export const hasBothDiets = (categories: readonly GuestCategory[]): boolean => new Set(dishesOf(categories).map((dish) => dish.diet)).size > 1;
export const isLong = (categories: readonly GuestCategory[]): boolean => dishesOf(categories).length >= SEARCH_FROM;
export const isFiltering = ({ typed, vegOnly }: DishFilter): boolean => vegOnly || typed.trim() !== '';

/** The dishes that fit, by category. Typing a category's name finds everything in it. */
export function filterCategories(categories: readonly GuestCategory[], { typed, vegOnly }: DishFilter): readonly GuestCategory[] {
  const wanted = typed.trim().toLocaleLowerCase();
  const holds = (...names: readonly string[]): boolean => names.some((name) => name.toLocaleLowerCase().includes(wanted));
  return categories
    .map((category) => ({ ...category, dishes: category.dishes.filter((dish) => (!vegOnly || dish.diet === 'veg') && (holds(category.name, category.nameHi) || holds(dish.name, dish.nameHi, dish.description))) }))
    .filter((category) => category.dishes.length > 0);
}
