'use server';

import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { Permission } from '@/features/accounts/permissions';
import { storedAs } from '@/features/accounts/roles';
import type { Restaurant } from '@/features/accounts/schema';
import type { RestaurantAccess } from '@/features/accounts/session';
import { applyEdit, findItem, isSoldOut } from '@/features/menu/edit';
import { getMenusRepository } from '@/features/menu/repository';
import type { Menu } from '@/features/menu/schema';
import { businessDay } from '@/features/orders/day';
import { readAmount } from '@/features/stock/amounts';
import { addIngredient, changeIngredient, copyRecipe, ingredientOf, saveUses, StockError, stopTracking } from '@/features/stock/book';
import type { DishSizeName, IngredientChange, NewIngredient, StockActionState, StockEntry, StockRecord, UseChange } from '@/features/stock/contract';
import { catchUp } from '@/features/stock/follow';
import type { RecordRequest } from '@/features/stock/movements';
import { copySchema, ingredientChangeSchema, itemIdsSchema, newIngredientSchema, recordSchema, stockIdSchema, usesSchema, type StockBook } from '@/features/stock/schema';
import { getStockBooks, getStockLedger } from '@/features/stock/store';
import { localDate } from '@/lib/local-date';
import { guarded, TRY_AGAIN } from '../guard';

const SAVED: StockActionState = { status: 'ok', message: 'Saved.' };
const CHECK = 'Check the form and try again.';
const NOT_SAVED = 'That didn’t save. Try again.';

/** `guarded`, for input that is checked first and refusals that tell the page more than a sentence. */
async function stockAction<S extends z.ZodType>(permission: Permission, event: string, schema: S, input: unknown, run: (access: RestaurantAccess, input: z.output<S>) => Promise<StockActionState>): Promise<StockActionState> {
  const answer = await guarded<StockActionState>(permission, event, async (access) => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) return { status: 'error', message: parsed.error.issues[0]?.message ?? CHECK };
    try {
      return await run(access, parsed.data);
    } catch (error) {
      if (error instanceof StockError) return { status: 'error', message: error.message, ...error.details };
      throw error;
    }
  });
  return answer.message === TRY_AGAIN ? { ...answer, message: NOT_SAVED } : answer;
}

/* ---- Owners and staff ---- */

export async function recordStockAction(record: StockRecord): Promise<StockActionState> {
  return stockAction('stock.record', 'stock.record_failed', recordSchema, record, async ({ restaurant, role, user }, { kind, key, entries }) => {
    const now = new Date();
    const amounts = readEntries(await getStockBooks().get(restaurant.id), kind, entries);
    const day = businessDay(now, restaurant.outlets[0].timeZone);
    const request: RecordRequest = {
      movements: amounts.map(({ ingredientId, amount }) => ({ kind, ingredientId, amount: kind === 'wasted' ? -amount : amount, at: now.toISOString(), day, key, by: { userId: user.id, role: storedAs(role).role } })),
      seenCounts: new Map(entries.map(({ ingredientId, seenCountAt }) => [ingredientId, seenCountAt ?? null])),
    };
    const outcome = await getStockLedger().record(restaurant.id, request);
    if (outcome.status === 'newer') throw new StockError('Someone counted since you opened this.', { newerCounts: outcome.counts });
    if (outcome.status === 'different') throw new StockError('Your first try was saved. Reload the page to see it.');
    return SAVED;
  });
}

/** What was typed, all of it or a refusal that says which boxes are wrong. */
function readEntries(book: StockBook, kind: StockRecord['kind'], entries: readonly StockEntry[]): readonly { readonly ingredientId: string; readonly amount: number }[] {
  const read = entries.map(({ ingredientId, amount }) => ({ ingredientId, read: readAmount(amount, ingredientOf(book, ingredientId).unit, kind === 'counted' ? 0 : 1) }));
  const wrong = read.flatMap(({ ingredientId, read: result }) => (result.ok ? [] : [[ingredientId, result.message] as const]));
  if (wrong.length > 0) throw new StockError(wrong.length === 1 ? wrong[0][1] : 'Check the amounts that are marked.', { problems: Object.fromEntries(wrong) });
  return read.flatMap(({ ingredientId, read: result }) => (result.ok ? [{ ingredientId, amount: result.amount }] : []));
}

export async function sellOutDishesAction(itemIds: readonly string[]): Promise<StockActionState> {
  return stockAction('menu.sold-out', 'stock.sold_out_failed', itemIdsSchema, itemIds, async ({ restaurant }, ids) => ({ status: 'ok', soldOut: await setSoldOut(restaurant, ids, true) }));
}

export async function undoSellOutAction(itemIds: readonly string[]): Promise<StockActionState> {
  return stockAction('menu.sold-out', 'stock.sold_out_failed', itemIdsSchema, itemIds, async ({ restaurant }, ids) => {
    await setSoldOut(restaurant, ids, false);
    return { status: 'ok' };
  });
}

/** Changes those that aren't so already and are still on the menu, together, and says which. */
async function setSoldOut(restaurant: Restaurant, itemIds: readonly string[], soldOut: boolean): Promise<readonly string[]> {
  const now = new Date();
  const today = localDate(now, restaurant.outlets[0].timeZone);
  let changed: readonly string[] = [];
  const change = (menu: Menu): Menu => {
    changed = [...new Set(itemIds)].filter((itemId) => {
      const found = findItem(menu, itemId);
      return found !== null && isSoldOut(found.item, today) !== soldOut;
    });
    return changed.reduce((current, itemId) => applyEdit(current, { type: 'set-sold-out', itemId, soldOut }, { today, now, newId: randomUUID }), menu);
  };
  await getMenusRepository().update(restaurant.id, change, now);
  return changed;
}

/* ---- Owners ---- */

export async function addIngredientAction(ingredient: NewIngredient): Promise<StockActionState> {
  return stockAction('stock.set-up', 'stock.ingredient_failed', newIngredientSchema, ingredient, async ({ restaurant }, input) => {
    const ingredientId = randomUUID();
    await getStockBooks().update(restaurant.id, (book) => addIngredient(book, input, ingredientId));
    return { ...SAVED, ingredientId };
  });
}

export async function changeIngredientAction(change: IngredientChange): Promise<StockActionState> {
  return stockAction('stock.set-up', 'stock.ingredient_failed', ingredientChangeSchema, change, async ({ restaurant }, input) => {
    const hasMoved = input.unit !== undefined && (await getStockLedger().levels(restaurant.id)).has(input.ingredientId);
    await getStockBooks().update(restaurant.id, (book) => changeIngredient(book, input, hasMoved));
    return SAVED;
  });
}

export async function stopTrackingAction(ingredientId: string): Promise<StockActionState> {
  return stockAction('stock.set-up', 'stock.ingredient_failed', stockIdSchema, ingredientId, async ({ restaurant }, id) => {
    await getStockBooks().update(restaurant.id, (book) => stopTracking(book, id));
    return SAVED;
  });
}

export async function saveUsesAction(changes: readonly UseChange[]): Promise<StockActionState> {
  return stockAction('stock.set-up', 'stock.recipe_failed', usesSchema, changes, ({ restaurant }, input) => changeRecipes(restaurant, (book, menu, now) => saveUses(book, menu, input, now)));
}

export async function copyRecipeAction(from: DishSizeName, to: DishSizeName): Promise<StockActionState> {
  return stockAction('stock.set-up', 'stock.recipe_failed', copySchema, { from, to }, ({ restaurant }, input) => changeRecipes(restaurant, (book, menu, now) => copyRecipe(book, menu, input.from, input.to, now)));
}

async function changeRecipes(restaurant: Restaurant, change: (book: StockBook, menu: Menu, now: Date) => StockBook): Promise<StockActionState> {
  // What was made so far takes what the recipe says until now, so stock has to hear of it first.
  await catchUp(restaurant, new Date());
  const now = new Date();
  const menu = await getMenusRepository().get(restaurant.id, now);
  await getStockBooks().update(restaurant.id, (book) => change(book, menu, now));
  return SAVED;
}
