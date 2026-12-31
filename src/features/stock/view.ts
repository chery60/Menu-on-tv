import { isSoldOut } from '@/features/menu/edit';
import type { Menu, MenuItemData } from '@/features/menu/schema';
import { perUnit } from './amounts';
import { recipeFor, sizesOf } from './book';
import type { DishCost, DishName, DishSize, LostRecipe, LowIngredient, OwnerIngredient, RecipeUse, StockDish, StockIngredient } from './contract';
import type { Level, Levels } from './movements';
import type { Ingredient, Recipe, StockBook } from './schema';

/** What the Stock pages show, worked out from what is stored. Recipes for dishes that left the menu are left out here. */

const NOT_MOVED: Level = { level: null, counted: null };

/** An ingredient at or below its mark, once it has been counted. */
const isAtMark = (warnAt: number | null, level: number | null): boolean => level !== null && warnAt !== null && level <= warnAt;

const itemsOf = (menu: Menu): readonly MenuItemData[] => menu.categories.flatMap(({ items }) => items);
const isUsedIn = (book: StockBook, item: MenuItemData, ingredientId: string): boolean => sizesOf(item).some(({ size }) => recipeFor(book, { itemId: item.id, size })?.uses.some((use) => use.ingredientId === ingredientId));
const dishesWith = (book: StockBook, menu: Menu, ingredientId: string): readonly MenuItemData[] => itemsOf(menu).filter((item) => isUsedIn(book, item, ingredientId));

/** Field by field, so what staff may not see is never here to begin with. */
function toIngredient(book: StockBook, menu: Menu, levels: Levels, { id, name, unit, warnAt }: Ingredient): StockIngredient {
  const { level, counted } = levels.get(id) ?? NOT_MOVED;
  const dishes = dishesWith(book, menu, id).map((item): DishName => ({ itemId: item.id, name: item.name }));
  return { id, name, unit, level, warnAt, isLow: isAtMark(warnAt, level), dishes, lastCount: counted };
}

const byName = (a: Ingredient, b: Ingredient): number => a.name.localeCompare(b.name, 'en-IN');

/** Low ones first, then by name. */
export const stockIngredients = (book: StockBook, menu: Menu, levels: Levels): readonly StockIngredient[] =>
  book.ingredients
    .toSorted(byName)
    .map((ingredient) => toIngredient(book, menu, levels, ingredient))
    .sort((a, b) => Number(b.isLow) - Number(a.isLow));

export const withPrice = (book: StockBook, ingredient: StockIngredient): OwnerIngredient => ({ ...ingredient, pricePaise: book.ingredients.find(({ id }) => id === ingredient.id)?.pricePaise ?? null });

export function costOf({ ingredients }: StockBook, uses: readonly RecipeUse[]): DishCost {
  const used = uses.flatMap(({ ingredientId, amount }) => ingredients.filter(({ id }) => id === ingredientId).map((ingredient) => ({ ...ingredient, amount })));
  const unpriced = used.filter(({ pricePaise }) => pricePaise === null);
  if (unpriced.length > 0) return { kind: 'needs-price', ingredients: unpriced.map(({ name }) => name) };
  return { kind: 'cost', paise: Math.round(used.reduce((sum, { amount, pricePaise, unit }) => sum + (amount * (pricePaise ?? 0)) / perUnit(unit), 0)) };
}

const usesOf = (recipe: Recipe | undefined): readonly RecipeUse[] => (recipe?.uses ?? []).map(({ ingredientId, amount }) => ({ ingredientId, amount }));

function toDish(book: StockBook, category: string, item: MenuItemData): StockDish {
  const sizes = sizesOf(item).map(({ size, paise }): DishSize => {
    const uses = usesOf(recipeFor(book, { itemId: item.id, size }));
    return { size, pricePaise: paise, uses, cost: uses.length > 0 ? costOf(book, uses) : null };
  });
  const couldBeFor = sizes.filter(({ uses }) => uses.length === 0).map(({ size }) => size);
  const gone = book.recipes.filter((recipe) => recipe.itemId === item.id && !recipe.movedOn && !sizes.some(({ size }) => size === recipe.size));
  const lost = couldBeFor.length > 0 ? gone.map((recipe): LostRecipe => ({ size: recipe.size, uses: usesOf(recipe), couldBeFor })) : [];
  return { itemId: item.id, name: item.name, nameHi: item.nameHi, category, sizes, lost };
}

export const stockDishes = (book: StockBook, menu: Menu): readonly StockDish[] => menu.categories.flatMap(({ name, items }) => items.map((item) => toDish(book, name, item)));

/** Most urgent first: what is left as a part of its mark. */
export function lowStock(book: StockBook, menu: Menu, levels: Levels, today: string): readonly LowIngredient[] {
  return book.ingredients
    .toSorted(byName)
    .flatMap(({ id, name, unit, warnAt }) => {
      const level = levels.get(id)?.level ?? null;
      if (level === null || warnAt === null || !isAtMark(warnAt, level)) return [];
      const dishes = dishesWith(book, menu, id).map((item) => ({ itemId: item.id, name: item.name, soldOut: isSoldOut(item, today) }));
      return [{ urgency: level / Math.max(warnAt, 1), low: { id, name, unit, level, dishes } }];
    })
    .sort((a, b) => a.urgency - b.urgency)
    .map(({ low }) => low);
}
