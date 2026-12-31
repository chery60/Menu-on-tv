import 'server-only';
import { randomUUID } from 'node:crypto';
import type { Restaurant } from '@/features/accounts/schema';
import { getMenusRepository } from '@/features/menu/repository';
import { getPromosRepository } from '@/features/promos/repository';
import { hashSecret } from '@/features/screens/tokens';
import { stockFollows } from '@/features/stock/after-order';
import { localClock } from '@/lib/local-date';
import { logger } from '@/lib/logger';
import { amendOrder } from './amend';
import type { CounterMenu, CounterOrder, OrderChange } from './counter-contract';
import type { DoneBy } from './done-by';
import { isKitchenOn, placePriced, timeZoneOf } from './guest';
import { announceReady } from './kitchen';
import { OrderingError } from './lifecycle';
import { getOrderingRepository } from './ordering-repository';
import { getOrdersRepository } from './orders-store';
import { dealsOnAir, priceCart } from './pricing';
import { sameOrder } from './same-order';
import { placeOrderSchema, type Order, type PlaceOrderInput } from './schema';
import { dealsServed, servedNow } from './served';

/** Orders staff take for a guest, and dishes they add to one (MT-111). No guest limit or pause stops them. */

const ORDERING_OFF = 'Ordering is off. An owner can turn it on in Orders.';
const ORDER_GONE = 'That order isn’t open any more. Start a new order instead.';

async function pricing(restaurant: Restaurant, now: Date) {
  const clock = localClock(now, timeZoneOf(restaurant));
  const [menu, promos] = await Promise.all([getMenusRepository().get(restaurant.id, now), getPromosRepository().list(restaurant.id)]);
  return { menu, clock, deals: dealsOnAir(promos, menu, clock) };
}

/** The page's menu, or null while ordering is off. */
export async function loadCounter(restaurant: Restaurant, now: Date): Promise<CounterMenu | null> {
  const ordering = await getOrderingRepository().get(restaurant.id);
  if (ordering.mode === 'off') return null;
  const [{ menu, clock, deals }, kitchenOn, open] = await Promise.all([pricing(restaurant, now), isKitchenOn({ restaurant, ordering }, now), getOrdersRepository().open(restaurant.id, now)]);
  const categories = servedNow(menu, clock, restaurant.fssai);
  const waiting = open.filter((order) => order.state === 'placed').length;
  return {
    categories,
    deals: dealsServed(deals, categories),
    payFirst: ordering.payFirst,
    tables: ordering.tables.map(({ id, name }) => ({ id, name })),
    warning: !kitchenOn ? 'no-display' : waiting >= ordering.maxWaiting ? 'full' : null,
  };
}

/** An open, unpaid order of this restaurant to add dishes to; null when it can't be changed. */
export async function loadCounterOrder(restaurant: Restaurant, orderId: string, now: Date): Promise<CounterOrder | null> {
  const order = (await getOrdersRepository().open(restaurant.id, now)).find((entry) => entry.id === orderId && entry.endedAt === null && entry.paidAt === null && !entry.test);
  if (!order) return null;
  const { number, service, table, pickupName, lines } = order;
  return {
    orderId,
    number,
    service,
    table: table?.name ?? null,
    pickupName,
    lines: lines.map(({ id, itemId, name, size, quantity, paise, note, state, deal }) => ({ id, itemId, name, size, quantity, paise, note, state, deal })),
  };
}

/** Whether we have an order with the secret in this input, which may be anything. */
export async function wasPlaced(restaurant: Restaurant, input: unknown, now: Date): Promise<boolean> {
  const { data } = placeOrderSchema.pick({ secret: true }).safeParse(input);
  return data !== undefined && (await getOrdersRepository().bySecret(hashSecret(data.secret), now))?.restaurantId === restaurant.id;
}

/** The same order again, by its secret, gives back the first one. */
export async function placeCounterOrder(restaurant: Restaurant, input: PlaceOrderInput, now: Date, placedBy?: DoneBy): Promise<Order> {
  // Before any check: a retry after a lost reply must find its order, even if a dish has sold out since.
  const existing = await getOrdersRepository().bySecret(hashSecret(input.secret), now);
  if (existing?.restaurantId === restaurant.id) return sameOrder(existing, input.secret, input.lines);
  const ordering = await getOrderingRepository().get(restaurant.id);
  if (ordering.mode === 'off') throw new OrderingError(ORDERING_OFF);
  const table = input.service === 'dine-in' ? ordering.tables.find((entry) => entry.id === input.tableId) : undefined;
  if (input.service === 'dine-in' && !table) throw new OrderingError('Pick the guest’s table.');
  const outcome = await placePriced(restaurant, ordering, input, { source: 'counter', sourceId: 'counter', service: input.service, table: table ? { id: table.id, name: table.name } : null, placedBy }, now);
  if (!outcome.ok) throw new OrderingError(outcome.refusal.message);
  // An earlier try may have arrived in the meantime.
  const order = sameOrder(outcome.order, input.secret, input.lines);
  logger.info('orders.counter_placed', { lines: order.lines.length });
  return order;
}

/** Adds and takes off dishes in one step, or changes nothing. */
export async function changeCounterOrder(restaurant: Restaurant, { orderId, key, add, remove, seenTotalPaise }: OrderChange, now: Date, by?: DoneBy): Promise<Order> {
  const { menu, clock, deals } = await pricing(restaurant, now);
  const priced = add.length > 0 ? priceCart(menu, add, clock, orderId, deals, `${randomUUID().slice(0, 8)}-`) : { ok: true as const, lines: [] };
  const changes = await getOrdersRepository().change(
    restaurant.id,
    [orderId],
    (order) => {
      // The same change sent again: it is already made, whatever the menu says now.
      if (order.changeKeys?.includes(key)) return order;
      if (order.test) throw new OrderingError(ORDER_GONE);
      if (!priced.ok) throw new OrderingError(priced.refusal.message);
      return amendOrder(order, { key, add: priced.lines, remove, seenTotalPaise }, now, by);
    },
    now,
  );
  if (changes.length === 0) throw new OrderingError(ORDER_GONE);
  stockFollows(restaurant, [orderId]);
  await announceReady(restaurant, changes);
  logger.info('orders.counter_changed', { added: add.length, removed: remove.length });
  return changes[0].after;
}
