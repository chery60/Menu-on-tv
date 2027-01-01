import 'server-only';
import { randomUUID } from 'node:crypto';
import { may } from '@/features/accounts/permissions';
import type { Restaurant } from '@/features/accounts/schema';
import type { RestaurantAccess } from '@/features/accounts/session';
import { recordActivity } from '@/features/funnel/record';
import { stockFollows } from '@/features/stock/after-order';
import { logger } from '@/lib/logger';
import { takingsOf, type Bill } from './bill';
import type { AmountToPay, BillPage, BillsPage } from './billing-contract';
import { onceEach } from './board';
import { businessDay, isDay, payableSince } from './day';
import type { DoneBy } from './done-by';
import { ALREADY_MOVED, asPaidOffline, OrderingError } from './lifecycle';
import { getOrderingRepository } from './ordering-repository';
import { getOrdersRepository } from './orders-store';
import type { MoneyMove, Order } from './schema';
import { billLines, giveBack, isUnpaid, settle, type PayRequest } from './settle';
import { upiLink } from './upi';
import { readWho } from './who';

/** Taking money, giving it back, and reading the bills it made (MT-103, MT-113). We record how a guest paid; nothing here checks that they did. */

export const NO_DISCOUNT = 'Only an owner or a manager can give a discount here. An owner can let cashiers and staff do it in the setup.';

const zoneOf = (restaurant: Restaurant): string => restaurant.outlets[0].timeZone;

/** A payment taken without internet that reaches us now (MT-115). */
export interface TakenOffline {
  readonly at: Date;
  /** The reference on its paper. */
  readonly slip: string;
  /** The kitchen was told of the orders that had to be paid first. */
  readonly told: boolean;
  /** Who said it may be recorded, when someone had to. */
  readonly allowedBy?: DoneBy;
  /** Why it isn't taken unless it was before. */
  readonly refusal?: OrderingError;
}

/** Makes one bill for these orders, or takes nothing. Without `mayDiscount`, a discount needs the owner's switch. */
export async function takePayment(restaurant: Restaurant, request: PayRequest, mayDiscount: boolean, now: Date, by?: DoneBy, offline?: TakenOffline): Promise<Bill> {
  const { bill: details, staffDiscounts } = await getOrderingRepository().get(restaurant.id);
  const billId = randomUUID();
  const bill = await getOrdersRepository().settle(
    {
      restaurantId: restaurant.id,
      key: request.key,
      orderIds: request.orderIds,
      since: payableSince(now, zoneOf(restaurant)),
      settle: (held) => {
        // Asked only for a new payment: one that is already in gives back its bill, whoever sends it again.
        if (offline?.refusal) throw offline.refusal;
        if (request.discount && !mayDiscount && !staffDiscounts) throw new OrderingError(NO_DISCOUNT, { kind: 'discount' });
        const isPaidFor = (order: Order): boolean => request.orderIds.includes(order.id);
        // A payment is never dated before its orders were placed, whatever the device says.
        const takenAt = offline ? new Date(Math.max(offline.at.getTime(), ...held.filter(isPaidFor).map((order) => Date.parse(order.placedAt)))) : now;
        const parts = { billId, restaurantId: restaurant.id, restaurant: { ...details, name: restaurant.name }, businessDay: businessDay(takenAt, zoneOf(restaurant)), now, by };
        if (!offline) return settle(request, held, parts);
        const orders = held.map((order) => (isPaidFor(order) ? asPaidOffline(order, { takenAt, told: offline.told, now }) : order));
        // Staff couldn't see what else came in for the table, so all of it is left out.
        return settle({ ...request, leftOutIds: held.map((order) => order.id) }, orders, { ...parts, takenAt, slip: offline.slip, allowedBy: offline.allowedBy });
      },
    },
    now,
  );
  stockFollows(restaurant, request.orderIds);
  // The same payment sent again is no new one.
  if (bill.id === billId) recordActivity(restaurant.id, 'sale');
  logger.info('bills.made', { orders: bill.orderNumbers.length, payments: request.payments.length, discount: bill.discount !== null, again: bill.id !== billId });
  return bill;
}

/** Every order still to pay: those that aren't over, and the finished ones that can still be paid for. */
export async function unpaidOrders(restaurant: Restaurant, now: Date): Promise<readonly Order[]> {
  const orders = getOrdersRepository();
  const [open, completed] = await Promise.all([orders.open(restaurant.id, now), orders.finished(restaurant.id, payableSince(now, zoneOf(restaurant)), ['completed'], null, now)]);
  return onceEach([...open, ...completed]).filter(isUnpaid);
}

/** "Mark paid" for one order with one way of paying, or a refund that was given. */
export async function moveMoney(restaurant: Restaurant, move: MoneyMove, now: Date, by: DoneBy): Promise<void> {
  const { orderId, key, method, amountPaise } = move;
  if (move.type === 'paid') {
    // One order's own payment: the table's other rounds are none of its business.
    const others = (await unpaidOrders(restaurant, now)).filter((order) => order.id !== orderId).map((order) => order.id);
    await takePayment(restaurant, { key, orderIds: [orderId], leftOutIds: others, seenTotalPaise: amountPaise, discount: null, payments: amountPaise > 0 ? [{ method, paise: amountPaise }] : [] }, false, now, by);
    return;
  }
  const day = businessDay(now, zoneOf(restaurant));
  const found = await getOrdersRepository().refund(restaurant.id, orderId, key, (order) => giveBack(order, { key, method, amountPaise }, { refundId: randomUUID(), businessDay: day, now, by }), now);
  if (!found) throw new OrderingError(ALREADY_MOVED);
  logger.info('bills.refunded');
}

/** The bills of one ordering day, as this person may see them: today's only, or without what the day came to. */
export async function billsFor({ restaurant, role }: RestaurantAccess, asked: string | null, now: Date): Promise<BillsPage> {
  const { takings, ...page } = await loadBills(restaurant, may(role, 'bills.past') ? asked : null, now);
  return may(role, 'bills.totals') ? { ...page, takings } : page;
}

/** Everything about one ordering day. A page asks `billsFor`. `asked` is a day from the address, today when it isn't one. */
export async function loadBills(restaurant: Restaurant, asked: string | null, now: Date): Promise<BillsPage & Required<Pick<BillsPage, 'takings'>>> {
  const today = businessDay(now, zoneOf(restaurant));
  const day = asked && isDay(asked) && asked <= today ? asked : today;
  const { bills, payments } = await getOrdersRepository().billDay(restaurant.id, day);
  return {
    day,
    today,
    takings: takingsOf(payments),
    bills: bills.map(({ id, number, table, totalPaise, createdAt, orderNumbers, slip, receivedAt, pricesDiffer }) => ({
      billId: id,
      number,
      table,
      orderNumbers,
      totalPaise,
      createdAt,
      slip,
      receivedAt,
      pricesDiffer,
      methods: [...new Set(payments.filter((payment) => payment.billId === id && payment.kind === 'payment').map((payment) => payment.method))],
      refundedPaise: payments.filter((payment) => payment.billId === id && payment.kind === 'refund').reduce((sum, payment) => sum + payment.paise, 0),
    })),
  };
}

/** One bill, as this person may see it. Null when there is none, or it is another day's and they see only today's. */
export async function billFor({ restaurant, role }: RestaurantAccess, billId: string, now: Date): Promise<BillPage | null> {
  const found = await loadBill(restaurant, billId, may(role, 'bills.who'));
  return found && (may(role, 'bills.past') || found.bill.businessDay === businessDay(now, zoneOf(restaurant))) ? found : null;
}

/** One bill, whoever asks: a page asks `billFor`. `seesWho`: with who took the money (`bills.who`). The bill itself never says, since it is printed as it is. */
export async function loadBill(restaurant: Restaurant, billId: string, seesWho = false): Promise<BillPage | null> {
  const found = await getOrdersRepository().bill(restaurant.id, billId);
  if (!found) return null;
  const { bill, payments } = found;
  const show = seesWho ? await readWho(restaurant.id) : null;
  return {
    // A bill keeps more about each dish than a guest reads (MT-117).
    bill: { ...bill, lines: [...billLines(bill.lines)], discount: bill.discount && { ...bill.discount, by: undefined }, allowedBy: undefined },
    payments: payments.map(({ kind, method, paise, at }) => ({ kind, method, paise, at })),
    timeZone: zoneOf(restaurant),
    ...(show ? { who: { payments: payments.map(({ by }) => show(by)), ...(bill.discount ? { discount: show(bill.discount.by) } : {}), ...(bill.allowedBy ? { allowed: show(bill.allowedBy) } : {}) } } : {}),
  };
}

/** What these unpaid orders come to, to show or print before the guest pays. Null when none of them is left to pay. */
export async function loadAmount(restaurant: Restaurant, orderIds: readonly string[], now: Date): Promise<AmountToPay | null> {
  const orders = (await unpaidOrders(restaurant, now)).filter((order) => orderIds.includes(order.id));
  if (orders.length === 0) return null;
  const { bill, upi } = await getOrderingRepository().get(restaurant.id);
  const table = orders[0].table?.name ?? null;
  const totalPaise = orders.reduce((sum, order) => sum + order.totalPaise, 0);
  const timeZone = zoneOf(restaurant);
  const payLink = upi && upiLink({ upi, orders, table, timeZone, paise: totalPaise, mode: 'qr' });
  return {
    restaurant: { ...bill, name: restaurant.name },
    table,
    orderNumbers: orders.map((order) => order.number),
    lines: billLines(orders.flatMap((order) => order.lines)),
    totalPaise,
    at: now.toISOString(),
    timeZone,
    ...(payLink ? { payLink } : {}),
  };
}
