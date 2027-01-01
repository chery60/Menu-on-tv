import { z } from 'zod';
import { discountPaise, discountSchema, MOST_PAISE, PAY_METHODS, shareOut, type Bill, type BillDetails, type BillLine, type BillPayment, type PayMethod } from './bill';
import { ALREADY_MOVED, OrderingError, refundPaise, rupeesText, sameAmount } from './lifecycle';
import type { DoneBy } from './done-by';
import type { Order, OrderLine } from './schema';

/** Taking the money for orders and giving it back (MT-103, MT-113), as pure functions. Storage runs them while it holds the orders. */

const id = z.string().min(1).max(64);
export const MOST_ORDERS = 50;

export const payRequestSchema = z.object({
  /** Made by the page for this one payment. */
  key: id,
  orderIds: z.array(id).min(1, { error: 'Pick an order to take payment for.' }).max(MOST_ORDERS),
  /** The table's other unpaid orders staff saw and left out. */
  leftOutIds: z.array(id).max(MOST_ORDERS),
  /** What the orders came to, before any discount. */
  seenTotalPaise: z.number().int().min(0),
  discount: discountSchema.nullable(),
  payments: z.array(z.object({ method: z.enum(PAY_METHODS), paise: z.number().int().positive() })).max(PAY_METHODS.length),
});
export type PayRequest = z.infer<typeof payRequestSchema>;

/** Food the guest has had or will get, not paid for yet. */
export const isUnpaid = (order: Pick<Order, 'paidAt' | 'test' | 'state'>): boolean => order.paidAt === null && !order.test && order.state !== 'cancelled' && order.state !== 'closed';

type OrderedLine = BillLine & Partial<Pick<OrderLine, 'state'>>;

const looksSame = (a: BillLine, b: BillLine): boolean => a.name === b.name && a.size === b.size && a.paise === b.paise && a.deal?.name === b.deal?.name;
const isSameDish = (a: BillLine, b: BillLine): boolean => looksSame(a, b) && a.itemId === b.itemId && a.categoryId === b.categoryId;

const together = (lines: readonly BillLine[], isSame: (a: BillLine, b: BillLine) => boolean): readonly BillLine[] =>
  lines.reduce<readonly BillLine[]>((all, line) => {
    const at = all.findIndex((other) => isSame(other, line));
    return at < 0 ? [...all, line] : all.map((other, index) => (index === at ? { ...other, quantity: other.quantity + line.quantity } : other));
  }, []);

const served = (lines: readonly OrderedLine[]): readonly OrderedLine[] => lines.filter((line) => line.state !== 'unavailable');
const asPrinted = ({ name, size, quantity, paise, deal }: OrderedLine): BillLine => ({ name, size, quantity, paise, ...(deal ? { deal: { name: deal.name, menuPaise: deal.menuPaise } } : {}) });

/** Dishes as a guest reads them, the ones that look the same together. No notes: a bill says nothing about the guest. */
export const billLines = (lines: readonly OrderedLine[]): readonly BillLine[] => together(served(lines).map(asPrinted), looksSame);

/** Dishes as a bill keeps them: each says which dish and category it was, so two dishes with one name stay apart in reports (MT-117). */
const keptLines = (lines: readonly OrderedLine[]): readonly BillLine[] =>
  together(served(lines).map((line) => ({ ...asPrinted(line), itemId: line.itemId, categoryId: line.categoryId, categoryName: line.categoryName })), isSameDish);

export interface SettleParts {
  readonly billId: string;
  readonly restaurantId: string;
  readonly restaurant: BillDetails & { readonly name: string };
  readonly businessDay: string;
  readonly now: Date;
  /** When the money was taken, if that was before now: the payment was taken without internet (MT-115). */
  readonly takenAt?: Date;
  /** The reference on the paper the guest got for it. */
  readonly slip?: string;
  readonly by?: DoneBy;
  /** Who said it may be recorded, when someone had to (MT-118). */
  readonly allowedBy?: DoneBy;
}

export interface Settlement {
  readonly bill: Omit<Bill, 'number'>;
  readonly payments: readonly BillPayment[];
  readonly orders: readonly Order[];
}

/** The orders to pay for, or why they can't be. `held` also has the table's other unpaid orders, so a new round is noticed. */
function ordersToPay({ orderIds, leftOutIds }: PayRequest, held: readonly Order[], isTaken: boolean): readonly Order[] {
  const orders = held.filter((order) => orderIds.includes(order.id)).sort((a, b) => a.placedAt.localeCompare(b.placedAt) || a.number - b.number);
  if (orders.length !== new Set(orderIds).size) throw new OrderingError(ALREADY_MOVED);
  const paid = orders.find((order) => order.paidAt !== null);
  if (paid) throw new OrderingError(`Order ${paid.number} is already paid. Open Bills to see how.`, { kind: 'paid', orderNumber: paid.number, billId: paid.payment?.billId ?? null, billNumber: null });
  const over = orders.find((order) => !isUnpaid(order));
  if (over?.test) throw new OrderingError('A test order isn’t paid for.');
  if (over) throw new OrderingError(`Order ${over.number} was cancelled or closed, so there’s nothing to pay.`, { kind: 'cancelled', orderNumber: over.number });
  const [{ table }] = orders;
  // Money that was taken without internet is recorded, even if one of its orders was moved to another table since.
  const isTogether = orders.length === 1 || orders.every((order) => order.table && (isTaken || order.table.id === table?.id));
  if (!isTogether) throw new OrderingError('These orders aren’t at one table now, so they can’t go on one bill. Check the new total, then take the payment.');
  const fresh = held.find((order) => !orderIds.includes(order.id) && !leftOutIds.includes(order.id) && isUnpaid(order) && order.table?.id === table?.id);
  if (fresh) throw new OrderingError(`${fresh.table?.name ?? 'The guest'} has another order, ${fresh.number}. Check the new total, then take the payment.`);
  return orders;
}

/** One bill for these orders, its payments, and the orders marked paid. Throws, changing nothing, when anything differs from what staff saw. */
export function settle(request: PayRequest, held: readonly Order[], { billId, restaurantId, restaurant, businessDay, now, takenAt = now, slip, by, allowedBy }: SettleParts): Settlement {
  const orders = ordersToPay(request, held, slip !== undefined);
  const subtotalPaise = orders.reduce((sum, order) => sum + order.totalPaise, 0);
  sameAmount(orders.length === 1 ? 'This order' : 'The total', request.seenTotalPaise, subtotalPaise, { kind: 'amount', orderNumbers: orders.map((order) => order.number), totalPaise: subtotalPaise });
  const off = discountPaise(request.discount, subtotalPaise);
  const totalPaise = subtotalPaise - off;
  if (totalPaise > MOST_PAISE) throw new OrderingError(`One bill can’t come to more than ${rupeesText(MOST_PAISE)}. Take the payment for fewer orders.`);
  const givenPaise = request.payments.reduce((sum, payment) => sum + payment.paise, 0);
  if (givenPaise !== totalPaise) throw new OrderingError(`The payments come to ${rupeesText(givenPaise)}, and the total is ${rupeesText(totalPaise)}. Make them match.`);

  const at = takenAt.toISOString();
  const shares = shareOut(totalPaise, orders.map((order) => order.totalPaise));
  return {
    bill: {
      id: billId,
      restaurantId,
      businessDay,
      createdAt: at,
      restaurant,
      table: orders[0].table?.name ?? null,
      orderNumbers: orders.map((order) => order.number),
      orders: orders.map(({ number, source, placedAt }, index) => ({ number, source, placedAt, paidPaise: shares[index] })),
      lines: [...keptLines(orders.flatMap((order) => order.lines))],
      subtotalPaise,
      discount: request.discount ? { paise: off, percent: request.discount.kind === 'percent' ? request.discount.value : null, reason: request.discount.reason, by } : null,
      totalPaise,
      ...(slip ? { slip, receivedAt: now.toISOString() } : {}),
      ...(orders.some((order) => order.offline?.pricesDiffer) ? { pricesDiffer: true } : {}),
      ...(allowedBy ? { allowedBy } : {}),
    },
    payments: request.payments.map(({ method, paise }, index) => ({ id: `${billId}:${index + 1}`, restaurantId, billId, kind: 'payment', method, paise, businessDay, key: `${request.key}:${index + 1}`, at, by })),
    orders: orders.map((order, index) => ({
      ...order,
      paidAt: at,
      // With Pay first on, the kitchen's clock starts now.
      queuedAt: order.queuedAt ?? now.toISOString(),
      updatedAt: now.toISOString(),
      payment: { billId, billedPaise: order.totalPaise, paidPaise: shares[index], refundedPaise: 0, by },
    })),
  };
}

export interface RefundRequest {
  readonly key: string;
  readonly method: PayMethod;
  /** What the button said. */
  readonly amountPaise: number;
}

export interface Refund {
  readonly order: Order;
  /** Null for an order marked paid before there were bills. */
  readonly payment: BillPayment | null;
}

/** Records that what is owed on this order was given back. */
export function giveBack(order: Order, { key, method, amountPaise }: RefundRequest, { refundId, businessDay, now, by }: { readonly refundId: string; readonly businessDay: string; readonly now: Date; readonly by?: DoneBy }): Refund {
  const owed = refundPaise(order);
  if (owed === 0) throw new OrderingError(ALREADY_MOVED);
  sameAmount('The refund', amountPaise, owed);
  const at = now.toISOString();
  const refunded: Order = { ...order, refundedAt: at, refundedBy: by, updatedAt: at };
  if (!order.payment) return { order: refunded, payment: null };
  return {
    order: { ...refunded, payment: { ...order.payment, refundedPaise: order.payment.refundedPaise + owed } },
    payment: { id: refundId, restaurantId: order.restaurantId, billId: order.payment.billId, kind: 'refund', method, paise: owed, businessDay, key, at, by },
  };
}
