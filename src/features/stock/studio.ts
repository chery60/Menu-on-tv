import 'server-only';
import { cache } from 'react';
import { formatPerson } from '@/features/accounts/identifier';
import { getAccountsRepository } from '@/features/accounts/repository';
import { may } from '@/features/accounts/permissions';
import type { Restaurant } from '@/features/accounts/schema';
import type { RestaurantAccess } from '@/features/accounts/session';
import { getMenusRepository } from '@/features/menu/repository';
import { businessDay, daysOn } from '@/features/orders/day';
import { localDate } from '@/lib/local-date';
import { logger } from '@/lib/logger';
import type { LowIngredient, OwnerIngredientPage, OwnerStock, StaffIngredientPage, StaffStock, StockMovement } from './contract';
import { catchUp } from './follow';
import type { History } from './ledger';
import type { RecordMovement } from './movements';
import { getStockBooks, getStockLedger } from './store';
import { lowStock, stockDishes, stockIngredients, withPrice } from './view';

/** What the Stock pages and the low stock card read (MT-116). */

const HISTORY_DAYS = 30;

/** Once for a page, however many parts of it ask. If it fails, the page still shows what we have. */
const catchUpQuietly = cache(async (restaurant: Restaurant, now: Date): Promise<void> => {
  try {
    await catchUp(restaurant, now);
  } catch (error) {
    logger.error('stock.catch_up_failed', error, { restaurantId: restaurant.id });
  }
});

async function read(restaurant: Restaurant, now: Date) {
  const [book, menu, levels] = await Promise.all([getStockBooks().get(restaurant.id), getMenusRepository().get(restaurant.id, now), getStockLedger().levels(restaurant.id)]);
  return { book, menu, levels };
}

export async function loadStock({ restaurant, role }: RestaurantAccess, now: Date): Promise<OwnerStock | StaffStock> {
  await catchUpQuietly(restaurant, now);
  const { book, menu, levels } = await read(restaurant, now);
  const ingredients = stockIngredients(book, menu, levels);
  if (!may(role, 'stock.set-up')) return { role: 'staff', ingredients };
  return { role: 'owner', ingredients: ingredients.map((ingredient) => withPrice(book, ingredient)), dishes: stockDishes(book, menu) };
}

/** Null for one that isn't tracked here. */
export async function loadIngredient(access: RestaurantAccess, ingredientId: string, now: Date): Promise<OwnerIngredientPage | StaffIngredientPage | null> {
  const { restaurant, role } = access;
  await catchUpQuietly(restaurant, now);
  const { book, menu, levels } = await read(restaurant, now);
  const ingredient = stockIngredients(book, menu, levels).find(({ id }) => id === ingredientId);
  if (!ingredient) return null;
  const from = daysOn(businessDay(now, restaurant.outlets[0].timeZone), 1 - HISTORY_DAYS);
  const [history, nameOf] = await Promise.all([getStockLedger().history(restaurant.id, ingredientId, from), namesFor(access)]);
  const movements = toMovements(history, nameOf);
  if (!may(role, 'stock.set-up')) return { role: 'staff', ingredient, movements };
  return { role: 'owner', ingredient: withPrice(book, ingredient), dishes: stockDishes(book, menu), movements };
}

/** For Today: what we know now, without looking for missed orders first. */
export async function loadLowStock(restaurant: Restaurant, now: Date): Promise<readonly LowIngredient[]> {
  const { book, menu, levels } = await read(restaurant, now);
  return lowStock(book, menu, levels, localDate(now, restaurant.outlets[0].timeZone));
}

type NameOf = (by: RecordMovement['by']) => string;

const ROLE_NAMES = { owner: 'Owner', staff: 'Staff' } as const;

/** Owners see their people as People shows them, and staff only what someone's job was. */
async function namesFor({ restaurant, role, user }: RestaurantAccess): Promise<NameOf> {
  if (!may(role, 'restaurant.change')) return (by) => (by.userId === user.id ? 'You' : ROLE_NAMES[by.role]);
  const { members } = await getAccountsRepository().team(restaurant.id);
  return (by) => {
    const member = members.find(({ userId }) => userId === by.userId);
    // Someone who has left since.
    return member ? formatPerson(member) : ROLE_NAMES[by.role];
  };
}

function toMovements({ used, records }: History, nameOf: NameOf): readonly StockMovement[] {
  return [
    ...used.map(({ day, amount }) => ({ kind: 'used' as const, day, amount })),
    ...records.map(({ id, kind, day, at, amount, by }) => ({ kind, id, day, at, amount: Math.abs(amount), who: nameOf(by) })),
  ].sort((a, b) => b.day.localeCompare(a.day));
}
