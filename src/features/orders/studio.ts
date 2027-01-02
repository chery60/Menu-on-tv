import 'server-only';
import { randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import { may } from '@/features/accounts/permissions';
import type { Restaurant } from '@/features/accounts/schema';
import { anyoneCanSignIn } from '@/features/accounts/send-code';
import type { RestaurantAccess } from '@/features/accounts/session';
import { getMenusRepository } from '@/features/menu/repository';
import { generateToken, hashSecret } from '@/features/screens/tokens';
import { tvStatus } from '@/features/screens/status';
import { localClock } from '@/lib/local-date';
import { requestOrigin } from '@/lib/origin';
import { DEVICE_ON_WITHIN_MS, displaysOn, onceEach, shows } from './board';
import { businessDay, countsOn, dayStart, orderingDay, payableSince } from './day';
import { draftOrder } from './guest';
import { isAwaitingPayment, isUnclaimed, OrderingError, refundPaise } from './lifecycle';
import { getOrderingRepository } from './ordering-repository';
import { getOrdersRepository } from './orders-store';
import { priceCart } from './pricing';
import { sameDishTogether } from './same-dish';
import { isOver, type Order } from './schema';
import { DEFAULT_PREP_MINUTES } from './sequence';
import { isUnpaid } from './settle';
import { stationFor, type Place } from './settings';
import { readWho, whoOf, type ShowWho } from './who';
import type { OrderingSetup, OrderRow, OrdersToday, SetupPlace } from './setup-contract';

/** What the owner app's Orders pages read, and the test order they send. Every call is for the signed-in member's restaurant. */

/** Of the day's cancelled and closed orders, so a flood of them can't load without end. Completed ones all load: they are the takings. */
const NOT_MADE_LIMIT = 2000;

/** The Orders page refreshes every few seconds, and a place's address changes only when its QR code is replaced. */
const drawnCodes = new Map<string, string>();
const MAX_DRAWN_CODES = 1000;

async function qrCode(url: string): Promise<string> {
  const drawn = drawnCodes.get(url);
  if (drawn) return drawn;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } });
  if (drawnCodes.size >= MAX_DRAWN_CODES) drawnCodes.clear();
  drawnCodes.set(url, svg);
  return svg;
}

async function setupPlace({ id, name, link, paused }: Place, origin: string, open: readonly Order[]): Promise<SetupPlace> {
  const url = `${origin}/t/${link}`;
  return { id, name, url, qrSvg: await qrCode(url), paused, waiting: open.filter((order) => order.sourceId === id && isUnclaimed(order)).length };
}

export async function loadOrderingSetup(restaurant: Restaurant, now: Date): Promise<OrderingSetup> {
  const [ordering, menu, checkIns, open, origin] = await Promise.all([
    getOrderingRepository().get(restaurant.id),
    getMenusRepository().get(restaurant.id, now),
    getOrdersRepository().checkIns(restaurant.id),
    getOrdersRepository().open(restaurant.id, now),
    requestOrigin(),
  ]);
  const on = displaysOn(ordering, checkIns, now.getTime());
  const { mode, dineIn, takeaway, payFirst, startNumber, maxWaiting, testOrderDone, bill, staffDiscounts, upi, tellWait } = ordering;
  return {
    mode,
    dineIn,
    takeaway,
    payFirst,
    startNumber,
    maxWaiting,
    bill,
    staffDiscounts,
    upi,
    canSetUpi: !anyoneCanSignIn(),
    tellWait,
    defaultPrepMinutes: DEFAULT_PREP_MINUTES,
    hasMenu: menu.categories.some((category) => category.items.some((item) => !item.hidden)),
    kitchenOn: on.length > 0,
    reception: await setupPlace(ordering.reception, origin, open),
    tables: await Promise.all(ordering.tables.map((table) => setupPlace(table, origin, open))),
    stations: ordering.stations.map(({ id, name, categoryIds }) => ({ id, name, categoryIds, covered: on.some((device) => shows(device, id)) })),
    categories: menu.categories.map(({ id, name }) => ({ id, name, stationId: stationFor(ordering, id).id, prepMinutes: ordering.prepMinutes[id] ?? null })),
    devices: ordering.devices.map(({ id, kind, name, stationIds }) => {
      const { online, text } = tvStatus(checkIns[id] ?? null, now.getTime(), DEVICE_ON_WITHIN_MS);
      return { id, kind, name, stationIds, online, status: text };
    }),
    testOrderDone,
  };
}

function toRow(order: Order, since: Date, show: ShowWho | null): OrderRow {
  const owed = refundPaise(order);
  return {
    orderId: order.id,
    number: order.number,
    source: order.source,
    service: order.service,
    table: order.table?.name ?? null,
    tableId: order.table?.id ?? null,
    pickupName: order.pickupName,
    state: order.state,
    awaitingPayment: isAwaitingPayment(order),
    paid: order.paidAt !== null,
    refundDue: owed > 0,
    refundPaise: owed,
    test: order.test,
    reason: order.reason,
    placedAt: order.placedAt,
    totalPaise: order.totalPaise,
    canReopen: order.state === 'completed' && (order.endedAt ?? '') >= since.toISOString(),
    offline: order.offline ?? (order.paperRef ? { ref: order.paperRef, pricesDiffer: false } : undefined),
    dishes: sameDishTogether(order.lines).map(({ quantity, name, size, note, state }) => ({ text: `${quantity} × ${name}${size ? ` (${size})` : ''}`, note, unavailable: state === 'unavailable' })),
    ...(show ? { who: whoOf(order, show) } : {}),
  };
}

/** Today's orders, as this person may see them. */
export async function ordersTodayFor({ restaurant, role }: RestaurantAccess, now: Date): Promise<OrdersToday> {
  const { completedPaise, ...today } = await loadOrdersToday(restaurant, now, may(role, 'bills.who'));
  return may(role, 'bills.totals') ? { ...today, completedPaise } : today;
}

/** Today's orders, whoever asks: a page asks `ordersTodayFor`. `seesWho`: with who took the money, cancelled and so on (`bills.who`). */
export async function loadOrdersToday(restaurant: Restaurant, now: Date, seesWho = false): Promise<OrdersToday & Required<Pick<OrdersToday, 'completedPaise'>>> {
  const { timeZone } = restaurant.outlets[0];
  const since = dayStart(now, timeZone);
  const orders = getOrdersRepository();
  const [show, open, completed, notMade, owed] = await Promise.all([
    seesWho ? readWho(restaurant.id) : null,
    orders.open(restaurant.id, now),
    orders.finished(restaurant.id, payableSince(now, timeZone), ['completed'], null, now),
    orders.finished(restaurant.id, since, ['cancelled', 'closed'], NOT_MADE_LIMIT, now),
    orders.owed(restaurant.id, now),
  ]);
  // The clock may have just ended an order that no write has saved as ended yet.
  const justEnded = open.filter((order) => isOver(order.state));
  const isToday = (order: Order): boolean => (order.endedAt ?? '') >= since.toISOString();
  const ended = onceEach([...justEnded, ...completed, ...notMade]).filter(isToday);
  // A table that finished just before 4 am still has to pay after it.
  const unpaid = onceEach([...justEnded, ...completed]).filter((order) => !isToday(order) && order.state === 'completed' && isUnpaid(order));
  // A refund stays in view until staff mark it given back, past 04:00 too (MT-91), but only what ended today counts as today's sales.
  const refunds = onceEach([...justEnded, ...owed]).filter((order) => refundPaise(order) > 0);
  const done = [...refunds, ...unpaid, ...ended.filter((order) => refundPaise(order) === 0)].sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''));
  const today = orderingDay(businessDay(now, timeZone), timeZone);
  const sales = ended.filter((order) => order.state === 'completed' && !order.test && countsOn({ ...order, isOffline: order.offline !== undefined }, today));
  return {
    open: open.filter((order) => !isOver(order.state)).map((order) => toRow(order, since, show)),
    done: done.map((order) => toRow(order, since, show)),
    completedCount: sales.length,
    completedPaise: sales.reduce((sum, order) => sum + order.totalPaise, 0),
    waiting: open.filter((order) => order.state === 'placed').length,
  };
}

/** The first dish a guest could order right now, sent as a takeaway order marked as a test. It skips Pay first and never counts as a sale. */
export async function sendTestOrder(restaurant: Restaurant, now: Date): Promise<void> {
  const [ordering, menu] = await Promise.all([getOrderingRepository().get(restaurant.id), getMenusRepository().get(restaurant.id, now)]);
  const dishes = menu.categories.flatMap((category) => category.items).filter((item) => !item.hidden);
  if (dishes.length === 0) throw new OrderingError('Add a dish to your menu first.');
  const id = randomUUID();
  const clock = localClock(now, restaurant.outlets[0].timeZone);
  for (const item of dishes) {
    const size = item.prices.length === 1 ? '' : item.prices[0].label;
    const priced = priceCart(menu, [{ itemId: item.id, size, quantity: 1, note: '' }], clock, id);
    if (!priced.ok) continue;
    const order = draftOrder(id, restaurant, { source: 'reception', sourceId: ordering.reception.id, service: 'takeaway', table: null, pickupName: '', lines: [...priced.lines], totalPaise: priced.totalPaise, payFirst: false, test: true }, now);
    const placed = await getOrdersRepository().place({ order, secretHash: hashSecret(generateToken()), startNumber: ordering.startNumber, maxWaiting: ordering.maxWaiting }, now);
    if (!placed.ok) throw new OrderingError(placed.refusal.message);
    return;
  }
  throw new OrderingError('Every dish is sold out or off the menu at this hour. Put one back, then send the test order.');
}
