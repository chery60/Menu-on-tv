import 'server-only';
import { randomUUID } from 'node:crypto';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { Restaurant } from '@/features/accounts/schema';
import { applyEdit, MenuEditError } from '@/features/menu/edit';
import { getMenusRepository } from '@/features/menu/repository';
import { stockFollows } from '@/features/stock/after-order';
import { localDate } from '@/lib/local-date';
import { logger } from '@/lib/logger';
import { moveMoney } from './billing';
import { kitchenBoard, onceEach, RECENT } from './board';
import type { KitchenBoard } from './contract';
import type { DoneBy } from './done-by';
import { dayStart } from './day';
import { ALREADY_MOVED, applyMove, isUnclaimed, OrderingError } from './lifecycle';
import { getOrderingRepository, type FoundDevice } from './ordering-repository';
import type { Change } from './orders-repository';
import { getOrdersRepository } from './orders-store';
import { orderIdOf } from './pricing';
import { sendReadyAlert } from './push';
import type { KitchenMove, Order, OrderMove } from './schema';

/** What a kitchen display does: say it is on, show its board and move orders. The owner app moves orders the same way. */

export interface Kitchen extends FoundDevice {
  readonly restaurant: Restaurant;
}

export async function findKitchen(token: string): Promise<Kitchen | null> {
  const found = await getOrderingRepository().findDevice('kitchen', token);
  const restaurant = found && (await getAccountsRepository().restaurant(found.restaurantId));
  return restaurant ? { ...found, restaurant } : null;
}

export const checkInKitchen = (kitchen: Kitchen, now: Date): Promise<void> => getOrdersRepository().checkIn(kitchen.restaurantId, kitchen.device.id, now);

export async function loadBoard({ restaurant, ordering, device }: Kitchen, now: Date): Promise<KitchenBoard> {
  const orders = getOrdersRepository();
  const since = dayStart(now, restaurant.outlets[0].timeZone);
  const [open, finished, checkIns] = await Promise.all([
    orders.open(restaurant.id, now),
    orders.finished(restaurant.id, since, ['completed'], RECENT, now),
    orders.checkIns(restaurant.id),
  ]);
  return kitchenBoard({ restaurant: restaurant.name, ordering, device, checkIns, orders: onceEach([...open.filter((order) => order.endedAt === null || order.endedAt >= since.toISOString()), ...finished]), now: now.getTime() });
}

function ordersIn(move: OrderMove): readonly string[] {
  if ('lineIds' in move) return [...new Set(move.lineIds.map(orderIdOf))];
  return ['lineId' in move ? orderIdOf(move.lineId) : move.orderId];
}

/** The dish is off every menu until tomorrow. A dish the owner has since removed needs nothing. */
async function markSoldOut(restaurant: Restaurant, itemId: string, now: Date): Promise<void> {
  const today = localDate(now, restaurant.outlets[0].timeZone);
  try {
    await getMenusRepository().update(restaurant.id, (menu) => applyEdit(menu, { type: 'set-sold-out', itemId, soldOut: true }, { today, now, newId: randomUUID }), now);
  } catch (error) {
    if (!(error instanceof MenuEditError)) throw error;
  }
}

const COULD_NOT_TAKE = 'The restaurant couldn’t take this order.';

const becameReady = (before: Order, after: Order): boolean => after.state === 'ready' && (before.state === 'placed' || before.state === 'preparing');

/** Rings the phones of the guests whose orders these changes made ready. */
export async function announceReady(restaurant: Restaurant, changes: readonly Change[]): Promise<void> {
  const ready = changes.filter(({ before, after }) => becameReady(before, after));
  await Promise.all(ready.map(({ after, push }) => (push ? sendReadyAlert(push, after) : undefined)));
  if (ready.some(({ after }) => after.test)) await getOrderingRepository().update(restaurant.id, (ordering) => (ordering.testOrderDone ? ordering : { ...ordering, testOrderDone: true }));
}

const PAID_ALREADY = 'This order is paid, so you can’t cancel it. Ask an owner or a manager.';

/** One tap from a kitchen display or the owner app, on this restaurant's orders only. Throws when nothing could move. */
export async function moveOrders(restaurant: Restaurant, move: KitchenMove, mayCancelPaid: boolean, now: Date, by: DoneBy): Promise<void> {
  if (move.type === 'paid' || move.type === 'refunded') return moveMoney(restaurant, move, now, by);
  const apply = (order: Order): Order => {
    // Asked under the lock: it may have been paid since the page showed it.
    if (move.type === 'cancel' && order.paidAt !== null && !mayCancelPaid) throw new OrderingError(PAID_ALREADY);
    return applyMove(order, move, now, by);
  };
  const changes = await getOrdersRepository().change(restaurant.id, ordersIn(move), apply, now);
  // "We're out" may be sent again after a lost reply: the order is done with it, but the menu may not be.
  if (move.type !== 'unavailable' && !changes.some(({ before, after }) => after !== before)) throw new OrderingError(ALREADY_MOVED);
  if (changes.length === 0) throw new OrderingError(ALREADY_MOVED);
  stockFollows(restaurant, changes.map(({ after }) => after.id));

  if (move.type === 'unavailable') {
    const line = changes[0].after.lines.find((entry) => entry.id === move.lineId);
    if (line) await markSoldOut(restaurant, line.itemId, now);
  }
  logger.info('orders.moved', { move: move.type, orders: changes.length });
  await announceReady(restaurant, changes);
}

/** Clears a flood of fake orders: everything from one table or the reception that nobody has started or paid for. Says how many went. */
export async function cancelWaiting(restaurant: Restaurant, placeId: string, now: Date, by: DoneBy): Promise<number> {
  const orders = getOrdersRepository();
  const waiting = (await orders.open(restaurant.id, now)).filter((order) => order.sourceId === placeId && isUnclaimed(order));
  // Asked again under the lock: one the kitchen starts in between stays.
  const changes = await orders.change(restaurant.id, waiting.map((order) => order.id), (order) => (isUnclaimed(order) ? applyMove(order, { type: 'cancel', orderId: order.id, reason: COULD_NOT_TAKE }, now, by) : order), now);
  const cancelled = changes.filter(({ before, after }) => after !== before).length;
  stockFollows(restaurant, changes.map(({ after }) => after.id));
  logger.info('orders.waiting_cancelled', { orders: cancelled });
  return cancelled;
}
