import type { OrderRow, OrdersToday } from '../../setup-contract';

export type GroupId = 'refund' | 'ready' | 'unpaid' | 'kitchen';

export interface OrderGroup {
  readonly id: GroupId;
  readonly title: string;
  readonly orders: readonly OrderRow[];
}

/** The counter's list, in the order someone at the counter has to act: money to give back, food to hand over, payment to take, then the kitchen's. */
export function groupOrders({ open, done }: Pick<OrdersToday, 'open' | 'done'>): readonly OrderGroup[] {
  const groups: readonly OrderGroup[] = [
    { id: 'refund', title: 'Refund to give', orders: [...open, ...done].filter((order) => order.refundDue) },
    { id: 'ready', title: 'Ready to hand over', orders: open.filter((order) => !order.refundDue && order.state === 'ready') },
    { id: 'unpaid', title: 'Waiting for payment', orders: open.filter((order) => !order.refundDue && order.awaitingPayment) },
    { id: 'kitchen', title: 'In the kitchen', orders: open.filter((order) => !order.refundDue && !order.awaitingPayment && order.state !== 'ready') },
  ];
  return groups.filter((group) => group.orders.length > 0);
}

/** Money to give back and food getting cold come before the tables to pay: a table that is eating can wait. */
export const isUrgent = ({ id }: OrderGroup): boolean => id === 'refund' || id === 'ready';

/** What one guest or one table still has to pay for. */
export interface Tab {
  /** The table's id, or the order's when it has no table. */
  readonly id: string;
  readonly title: string;
  readonly orders: readonly OrderRow[];
  readonly totalPaise: number;
}

const isUnpaid = (order: OrderRow): boolean => !order.paid && !order.test && order.state !== 'cancelled' && order.state !== 'closed';
export const tabIdOf = (order: OrderRow): string => order.tableId ?? order.orderId;

/** Everything unpaid, a table's rounds together with the served ones; the longest waiting first. */
export function unpaidTabs({ open, done }: Pick<OrdersToday, 'open' | 'done'>): readonly Tab[] {
  const unpaid = [...open, ...done].filter(isUnpaid).sort((a, b) => a.placedAt.localeCompare(b.placedAt));
  return [...new Set(unpaid.map(tabIdOf))].map((id) => {
    const orders = unpaid.filter((order) => tabIdOf(order) === id);
    return { id, title: orders[0].table ?? `Order ${orders[0].number}`, orders, totalPaise: orders.reduce((sum, order) => sum + order.totalPaise, 0) };
  });
}

/** Today's one-line answer to "how is it going?", for the page an owner opens first. */
export interface RightNow {
  readonly kitchen: number;
  readonly ready: number;
  /** Tables, and takeaway orders, that still have to pay. */
  readonly toPay: number;
  readonly toPayPaise: number;
  readonly refunds: number;
}

export function rightNow(orders: Pick<OrdersToday, 'open' | 'done'>): RightNow {
  const groups = groupOrders(orders);
  const count = (id: GroupId): number => groups.find((group) => group.id === id)?.orders.length ?? 0;
  const tabs = unpaidTabs(orders);
  return { kitchen: count('kitchen'), ready: count('ready'), toPay: tabs.length, toPayPaise: tabs.reduce((sum, tab) => sum + tab.totalPaise, 0), refunds: count('refund') };
}

export const isFinished = ({ state }: OrderRow): boolean => state === 'completed' || state === 'cancelled' || state === 'closed';
/** Handed over and never marked paid, as when guests pay after eating. */
export const isOwed = (order: OrderRow): boolean => order.state === 'completed' && !order.paid && !order.test;

export function stateText(order: OrderRow): string {
  if (order.awaitingPayment) return 'Waiting for payment';
  switch (order.state) {
    case 'placed':
      return 'Not started yet';
    case 'preparing':
      return 'Being made';
    case 'ready':
      return 'Ready';
    case 'completed':
      return order.service === 'takeaway' ? 'Collected' : 'Served';
    case 'cancelled':
      return 'Cancelled';
    case 'closed':
      return 'Closed';
  }
}
