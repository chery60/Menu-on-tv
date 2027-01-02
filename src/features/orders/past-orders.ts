import 'server-only';
import { may } from '@/features/accounts/permissions';
import type { RestaurantAccess } from '@/features/accounts/session';
import { onceEach } from './board';
import { businessDay, countsOn, daysBetween, daysOn, eachDay, isDay, orderingDay, type OrderingDay } from './day';
import { dishText } from './components/order-name';
import { refOf } from './lifecycle';
import type { EndedOrder } from './orders-repository';
import { getOrdersRepository } from './orders-store';
import type { PastDay, PastDayOrders, PastDays, PastOrder } from './past-orders-contract';
import { sameDishTogether } from './same-dish';
import { isOver, type Order } from './schema';
import { readWho, whoOf, type ShowWho } from './who';

/** The orders of the last 30 days, to look one up (MT-94). They are deleted after that. A day adds up as Orders added it up while it was today. */

const PAST_DAYS = 30;

const asEnded = ({ id, state, totalPaise, businessDay: soldOn, endedAt, offline }: Order): EndedOrder => ({ id, state, totalPaise, businessDay: soldOn, endedAt, isOffline: offline !== undefined });

/** Open orders the clock has ended that no write has saved as ended yet. */
async function justEnded(restaurantId: string, now: Date): Promise<readonly Order[]> {
  return (await getOrdersRepository().open(restaurantId, now)).filter((order) => isOver(order.state) && !order.test);
}

function totalsOf(day: string, orders: readonly EndedOrder[]): PastDay {
  const completed = orders.filter((order) => order.state === 'completed');
  return { day, completedCount: completed.length, completedPaise: completed.reduce((sum, order) => sum + order.totalPaise, 0), notMadeCount: orders.length - completed.length };
}

/** Null for someone who may not see them. */
export async function loadPastDays({ restaurant, role }: RestaurantAccess, now: Date): Promise<PastDays | null> {
  if (!may(role, 'sales.see')) return null;
  const { timeZone } = restaurant.outlets[0];
  const today = businessDay(now, timeZone);
  const days = eachDay(daysOn(today, 1 - PAST_DAYS), today).map((day) => orderingDay(day, timeZone));
  const [saved, fresh] = await Promise.all([getOrdersRepository().endedSince(restaurant.id, days[0].start), justEnded(restaurant.id, now)]);
  // A sweep can save an order between the two reads, which then both have it.
  const orders = [...new Map([...saved, ...fresh.map(asEnded)].map((order) => [order.id, order])).values()];
  const byDay = Map.groupBy(orders, (order) => days.find((day) => countsOn(order, day))?.day);
  const totals = days.map(({ day }) => totalsOf(day, byDay.get(day) ?? []));
  const oldest = totals.findIndex((day) => day.completedCount + day.notMadeCount > 0);
  return { today, days: totals.slice(oldest < 0 ? -1 : oldest).reverse() };
}

/** `asked` is as the address has it. Null for someone who may not see them, and for a day whose orders are gone. */
export async function loadPastDay({ restaurant, role }: RestaurantAccess, asked: unknown, now: Date): Promise<PastDayOrders | null> {
  if (!may(role, 'sales.see')) return null;
  const { timeZone } = restaurant.outlets[0];
  const today = businessDay(now, timeZone);
  const day = typeof asked === 'string' && isDay(asked) && asked <= today ? asked : today;
  const age = daysBetween(day, today);
  if (age >= PAST_DAYS) return null;
  const [orders, show] = await Promise.all([ordersOn(restaurant.id, orderingDay(day, timeZone), now), may(role, 'bills.who') ? readWho(restaurant.id) : null]);
  return {
    ...totalsOf(day, orders.map(asEnded)),
    today,
    timeZone,
    previous: age === PAST_DAYS - 1 ? null : daysOn(day, -1),
    next: day === today ? null : daysOn(day, 1),
    orders: orders.toSorted((a, b) => b.placedAt.localeCompare(a.placedAt) || b.number - a.number).flatMap((order) => toPast(order, show)),
  };
}

async function ordersOn(restaurantId: string, day: OrderingDay, now: Date): Promise<readonly Order[]> {
  const [saved, fresh] = await Promise.all([getOrdersRepository().endedOn(restaurantId, day, now), justEnded(restaurantId, now)]);
  return onceEach([...saved, ...fresh.filter((order) => countsOn(asEnded(order), day))]);
}

/** No guest's name and no note. */
function toPast(order: Order, show: ShowWho | null): readonly PastOrder[] {
  const { id, number, source, service, table, placedAt, state, reason, totalPaise, paidAt, payment, lines } = order;
  if (state !== 'completed' && state !== 'cancelled' && state !== 'closed') return [];
  return [
    {
      orderId: id,
      number,
      ref: refOf(order),
      source,
      service,
      table: table?.name ?? null,
      placedAt,
      state,
      reason,
      totalPaise,
      paid: paidAt !== null,
      billId: payment?.billId ?? null,
      dishes: sameDishTogether(lines.map((line) => ({ ...line, note: '' }))).map((dish) => ({ text: dishText(dish), unavailable: dish.state === 'unavailable' })),
      ...(show ? { who: whoOf(order, show) } : {}),
    },
  ];
}
