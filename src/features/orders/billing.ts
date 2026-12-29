import 'server-only';
import { randomUUID } from 'node:crypto';
import type { Restaurant } from '@/features/accounts/schema';
import { logger } from '@/lib/logger';
import { takingsOf, type Bill } from './bill';
import type { AmountToPay, BillPage, BillsPage } from './billing-contract';
import { businessDay, dayStart } from './day';
import { ALREADY_MOVED, OrderingError } from './lifecycle';
import { getOrderingRepository } from './ordering-repository';
import { getOrdersRepository } from './orders-store';
import type { MoneyMove, Order } from './schema';
import { billLines, giveBack, isUnpaid, settle, type PayRequest } from './settle';

/** Taking money, giving it back, and reading the bills it made (MT-103, MT-113). We record how a guest paid; nothing here checks that they did. */

const NO_DISCOUNT = 'Only an owner can give a discount here. An owner can let staff do it in the setup.';

const zoneOf = (restaurant: Restaurant): string => restaurant.outlets[0].timeZone;

/** Makes one bill for these orders, or takes nothing. `isOwner` false needs the owner's permission for a discount. */
export async function takePayment(restaurant: Restaurant, request: PayRequest, isOwner: boolean, now: Date): Promise<Bill> {
  const repository = getOrdersRepository();
  const [{ bill: details, staffDiscounts }, table] = await Promise.all([getOrderingRepository().get(restaurant.id), tableOf(restaurant, request.orderIds[0], now)]);
  if (request.discount && !isOwner && !staffDiscounts) throw new OrderingError(NO_DISCOUNT);
  const day = businessDay(now, zoneOf(restaurant));
  const billId = randomUUID();
  const bill = await repository.settle(
    {
      restaurantId: restaurant.id,
      key: request.key,
      orderIds: request.orderIds,
      table: table === null ? null : { id: table, since: dayStart(now, zoneOf(restaurant)) },
      settle: (held) => settle(request, held, { billId, restaurantId: restaurant.id, restaurant: { ...details, name: restaurant.name }, businessDay: day, now }),
    },
    now,
  );
  logger.info('bills.made', { orders: bill.orderNumbers.length, payments: request.payments.length, discount: bill.discount !== null, again: bill.id !== billId });
  return bill;
}

/** The table an order is at. An order never moves to another one, so this can be asked before the orders are held. */
async function tableOf(restaurant: Restaurant, orderId: string, now: Date): Promise<string | null> {
  return (await unfinishedOrToday(restaurant, now)).find((order) => order.id === orderId)?.table?.id ?? null;
}

async function unfinishedOrToday(restaurant: Restaurant, now: Date): Promise<readonly Order[]> {
  const orders = getOrdersRepository();
  const [open, completed] = await Promise.all([orders.open(restaurant.id, now), orders.finished(restaurant.id, dayStart(now, zoneOf(restaurant)), ['completed'], null, now)]);
  return [...open, ...completed];
}

/** "Mark paid" for one order with one way of paying, or a refund that was given. */
export async function moveMoney(restaurant: Restaurant, move: MoneyMove, now: Date): Promise<void> {
  const { orderId, key, method, amountPaise } = move;
  if (move.type === 'paid') {
    // One order's own payment: the table's other rounds are none of its business.
    const others = (await unfinishedOrToday(restaurant, now)).filter((order) => order.id !== orderId && isUnpaid(order)).map((order) => order.id);
    await takePayment(restaurant, { key, orderIds: [orderId], leftOutIds: others, seenTotalPaise: amountPaise, discount: null, payments: amountPaise > 0 ? [{ method, paise: amountPaise }] : [] }, false, now);
    return;
  }
  const day = businessDay(now, zoneOf(restaurant));
  const found = await getOrdersRepository().refund(restaurant.id, orderId, key, (order) => giveBack(order, { key, method, amountPaise }, { refundId: randomUUID(), businessDay: day, now }), now);
  if (!found) throw new OrderingError(ALREADY_MOVED);
  logger.info('bills.refunded');
}

/** The bills of one ordering day and what was taken. `asked` is a day from the address, today when it isn't one. */
export async function loadBills(restaurant: Restaurant, asked: string | null, now: Date): Promise<BillsPage> {
  const today = businessDay(now, zoneOf(restaurant));
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(asked)) && asked <= today ? asked : today;
  const { bills, payments } = await getOrdersRepository().billDay(restaurant.id, day);
  return {
    day,
    today,
    takings: takingsOf(payments),
    bills: bills.map(({ id, number, table, totalPaise, createdAt, orderNumbers }) => ({
      billId: id,
      number,
      table,
      orderNumbers,
      totalPaise,
      createdAt,
      methods: [...new Set(payments.filter((payment) => payment.billId === id && payment.kind === 'payment').map((payment) => payment.method))],
      refundedPaise: payments.filter((payment) => payment.billId === id && payment.kind === 'refund').reduce((sum, payment) => sum + payment.paise, 0),
    })),
  };
}

export async function loadBill(restaurant: Restaurant, billId: string): Promise<BillPage | null> {
  const found = await getOrdersRepository().bill(restaurant.id, billId);
  return found ? { bill: found.bill, payments: found.payments.map(({ kind, method, paise, at }) => ({ kind, method, paise, at })), timeZone: zoneOf(restaurant) } : null;
}

/** What these unpaid orders come to, to show or print before the guest pays. Null when none of them is left to pay. */
export async function loadAmount(restaurant: Restaurant, orderIds: readonly string[], now: Date): Promise<AmountToPay | null> {
  const orders = (await unfinishedOrToday(restaurant, now)).filter((order) => orderIds.includes(order.id) && isUnpaid(order));
  if (orders.length === 0) return null;
  const { bill } = await getOrderingRepository().get(restaurant.id);
  return {
    restaurant: { ...bill, name: restaurant.name },
    table: orders[0].table?.name ?? null,
    orderNumbers: orders.map((order) => order.number),
    lines: billLines(orders.flatMap((order) => order.lines)),
    totalPaise: orders.reduce((sum, order) => sum + order.totalPaise, 0),
    at: now.toISOString(),
    timeZone: zoneOf(restaurant),
  };
}
