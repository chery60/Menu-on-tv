import { findItem } from '@/features/menu/edit';
import { parseRupees } from '@/features/menu/money';
import type { Menu, MenuItemData } from '@/features/menu/schema';
import { readAmount, sameName } from './amounts';
import { STOCK_LIMITS, type DishSizeName, type IngredientChange, type NewIngredient, type StockActionState, type UseChange } from './contract';
import type { Ingredient, Recipe, StockBook } from './schema';

/** Edits to a restaurant's ingredients and recipes, as pure functions that return a new book or refuse (MT-116). */

/** A problem the person can act on. `details` go back to the page with its message. */
export class StockError extends Error {
  constructor(
    message: string,
    readonly details: Pick<StockActionState, 'ingredientId' | 'problems' | 'newerCounts'> = {},
  ) {
    super(message);
    this.name = 'StockError';
  }
}

export const NOT_TRACKED = 'That ingredient isn’t tracked any more. Reload the page.';
const MENU_CHANGED = 'The menu has changed. Reload the page and try again.';

/** A dish's sizes as orders and recipes name them: a dish with one price has one, without a name. */
export const sizesOf = ({ prices }: Pick<MenuItemData, 'prices'>): readonly { readonly size: string; readonly paise: number }[] => (prices.length === 1 ? [{ size: '', paise: prices[0].paise }] : prices.map(({ label, paise }) => ({ size: label, paise })));

const isFor = ({ itemId, size }: DishSizeName) => (recipe: Recipe): boolean => recipe.itemId === itemId && recipe.size === size;
export const recipeFor = (book: StockBook, dish: DishSizeName): Recipe | undefined => book.recipes.find(isFor(dish));

export function ingredientOf(book: StockBook, id: string): Ingredient {
  const found = book.ingredients.find((ingredient) => ingredient.id === id);
  if (!found) throw new StockError(NOT_TRACKED);
  return found;
}

function requireNewName(book: StockBook, name: string, id: string): void {
  const same = book.ingredients.find((other) => other.id !== id && sameName(other.name, name));
  if (same) throw new StockError(`You already track ${same.name}.`, { ingredientId: same.id });
}

export function addIngredient(book: StockBook, { name, unit }: NewIngredient, id: string): StockBook {
  requireNewName(book, name, id);
  if (book.ingredients.length >= STOCK_LIMITS.ingredients) throw new StockError(`You can track ${STOCK_LIMITS.ingredients} ingredients. Stop tracking one to add another.`);
  return { ...book, ingredients: [...book.ingredients, { id, name, unit, warnAt: null, pricePaise: null }] };
}

function readMark(typed: string, unit: Ingredient['unit']): number {
  const read = readAmount(typed, unit, 0);
  if (!read.ok) throw new StockError(read.message);
  return read.amount;
}

function readPrice(typed: string): number {
  const paise = parseRupees(typed);
  if (paise === null) throw new StockError('Type the price in rupees, like 400 or 8.50.');
  return paise;
}

/** What a box with nothing in it means. */
const isEmpty = (typed: string | null): typed is null => (typed ?? '').trim() === '';

/** `hasMoved`: something was bought, used, wasted or counted, so its numbers are in this unit for good. */
export function changeIngredient(book: StockBook, { ingredientId, name, unit, warnAt, price }: IngredientChange, hasMoved: boolean): StockBook {
  const before = ingredientOf(book, ingredientId);
  if (name !== undefined) requireNewName(book, name, ingredientId);
  const isNewUnit = unit !== undefined && unit !== before.unit;
  if (isNewUnit && (hasMoved || book.recipes.some(({ uses }) => uses.some((use) => use.ingredientId === ingredientId)))) throw new StockError(`${before.name} is already in use, so its unit can’t change. Add it again with the new unit.`);
  // A mark or a price in the old unit means nothing in the new one.
  const kept = isNewUnit ? { ...before, unit, warnAt: null, pricePaise: null } : before;
  const after: Ingredient = {
    ...kept,
    name: name ?? kept.name,
    warnAt: warnAt === undefined ? kept.warnAt : isEmpty(warnAt) ? null : readMark(warnAt, kept.unit),
    pricePaise: price === undefined ? kept.pricePaise : isEmpty(price) ? null : readPrice(price),
  };
  return { ...book, ingredients: book.ingredients.map((ingredient) => (ingredient === before ? after : ingredient)) };
}

export function stopTracking(book: StockBook, ingredientId: string): StockBook {
  const { id } = ingredientOf(book, ingredientId);
  const recipes = book.recipes.map((recipe) => ({ ...recipe, uses: recipe.uses.filter((use) => use.ingredientId !== id) })).filter(({ uses }) => uses.length > 0);
  return { ingredients: book.ingredients.filter((ingredient) => ingredient.id !== id), recipes };
}

/** The recipe for one size, or none when nothing is left in it. An amount that stays the same keeps counting from when it was saved. */
function withUses(book: StockBook, menu: Menu, dish: DishSizeName, amounts: ReadonlyMap<string, number>, at: string): StockBook {
  const before = recipeFor(book, dish);
  if (amounts.size > STOCK_LIMITS.perRecipe) throw new StockError(`${findItem(menu, dish.itemId)?.item.name ?? 'This dish'} already has ${STOCK_LIMITS.perRecipe} ingredients. Take one out to add another.`);
  const uses = [...amounts].map(([ingredientId, amount]) => before?.uses.find((use) => use.ingredientId === ingredientId && use.amount === amount) ?? { ingredientId, amount, since: at });
  const others = book.recipes.filter((recipe) => recipe !== before);
  return { ...book, recipes: uses.length > 0 ? [...others, { itemId: dish.itemId, size: dish.size, uses }] : others };
}

const amountsIn = (recipe: Recipe | undefined): ReadonlyMap<string, number> => new Map((recipe?.uses ?? []).map(({ ingredientId, amount }) => [ingredientId, amount]));

const isOnMenu = (menu: Menu, { itemId, size }: DishSizeName): boolean => sizesOf(findItem(menu, itemId)?.item ?? { prices: [] }).some((entry) => entry.size === size);

/** Puts ingredients in recipes or takes them out: all of these, or none. */
export function saveUses(book: StockBook, menu: Menu, changes: readonly UseChange[], now: Date): StockBook {
  return changes.reduce((current, { itemId, size, ingredientId, amount }) => {
    const { unit } = ingredientOf(current, ingredientId);
    if (!isOnMenu(menu, { itemId, size })) throw new StockError(MENU_CHANGED);
    const amounts = new Map(amountsIn(recipeFor(current, { itemId, size })));
    if (amount === null) amounts.delete(ingredientId);
    else {
      const read = readAmount(amount, unit);
      if (!read.ok) throw new StockError(read.message, { problems: { [ingredientId]: read.message } });
      amounts.set(ingredientId, read.amount);
    }
    return withUses(current, menu, { itemId, size }, amounts, now.toISOString());
  }, book);
}

/** `to` gets exactly what `from` has. When `from` is a size of the same dish that left the menu, its recipe has moved on. */
export function copyRecipe(book: StockBook, menu: Menu, from: DishSizeName, to: DishSizeName, now: Date): StockBook {
  const source = recipeFor(book, from);
  if (!source || !isOnMenu(menu, to)) throw new StockError(MENU_CHANGED);
  const copied = withUses(book, menu, to, amountsIn(source), now.toISOString());
  if (from.itemId !== to.itemId || isOnMenu(menu, from)) return copied;
  return { ...copied, recipes: copied.recipes.map((recipe) => (isFor(from)(recipe) ? { ...recipe, movedOn: true } : recipe)) };
}
