import { localClock } from '@/lib/local-date';
import { discountPaise, type BillLine } from '../bill';
import { priceCart, type Cart } from '../components/guest/cart';
import type { BoardLine, BoardTicket } from '../contract';
import type { CounterMenu } from '../counter-contract';
import { applyDeals } from '../deals';
import type { OfflineOrder, OfflinePayment, OfflineSnapshot, SoldLine } from '../offline-contract';
import { dealsOnAir } from '../pricing';
import type { BillSlip } from '../print/slip';
import { dealsServed, servedNow } from '../served';
import { billLines, type PayRequest } from '../settle';
import type { OrderRow } from '../setup-contract';
import type { KeptSale } from './sales';

/** Selling without internet, worked out on the device (MT-115). Pure: no storage, no clock of its own and no React. */

/** What the counter sells at `now`, which is our clock (`counterNow()`), not the device's. Pay first is off in a cut: staff are there. */
export function menuAt(snapshot: OfflineSnapshot, now: Date): CounterMenu {
  const clock = localClock(now, snapshot.timeZone);
  const categories = servedNow(snapshot.menu, clock, snapshot.fssai);
  return { categories, deals: dealsServed(dealsOnAir(snapshot.promos, snapshot.menu, clock), categories), payFirst: false, tables: snapshot.tables, warning: null };
}

export interface OrderChoices {
  /** Made once for this order, as for the live action. */
  readonly secret: string;
  readonly service: OfflineOrder['service'];
  readonly tableId: string | null;
  readonly pickupName: string;
  readonly now: Date;
}

/** The order as sold from the menu on screen, so its total is the one staff saw. Null when it has a dish that can't be sold now, or no table to eat at. */
export function orderSale(cart: Cart, menu: Pick<CounterMenu, 'categories' | 'deals' | 'tables'>, { secret, service, tableId, pickupName, now }: OrderChoices): Omit<OfflineOrder, 'ref'> | null {
  const { lines: priced, blocked, totalPaise } = priceCart(cart, menu);
  const table = service === 'dine-in' ? (menu.tables.find((entry) => entry.id === tableId) ?? null) : null;
  if (blocked || cart.length === 0 || (service === 'dine-in' && !table)) return null;
  const parts = applyDeals(priced, menu.deals);
  const lines = priced.flatMap(({ dish, itemId, size, note, paise: menuPaise }, index): readonly SoldLine[] => {
    const category = menu.categories.find(({ dishes }) => dishes.some(({ id }) => id === itemId));
    if (!dish || !category) return [];
    return parts[index].map(({ paise, quantity, deal }) => ({
      itemId,
      categoryId: category.id,
      name: dish.name,
      nameHi: dish.nameHi,
      diet: dish.diet,
      size,
      paise,
      quantity,
      note: note.trim(),
      ...(deal ? { deal: { id: deal.id, name: deal.name, menuPaise } } : {}),
    }));
  });
  return { kind: 'order', secret, at: now.toISOString(), service, table: table && { id: table.id, name: table.name }, pickupName: service === 'takeaway' ? pickupName.trim() : '', lines, totalPaise, told: false };
}

/** An order still to pay in a cut. It fits where the counter's payment sheet takes an `OrderRow`, but has no number while it is only here. */
export interface UnpaidHere extends Pick<OrderRow, 'orderId' | 'service' | 'table' | 'tableId' | 'placedAt' | 'totalPaise' | 'awaitingPayment' | 'dishes'> {
  /** Our number, or null for an order taken here. */
  readonly number: number | null;
  /** Its reference on paper, for an order taken here. */
  readonly ref: string | null;
  /** Set for an order taken here: a payment names it by this. */
  readonly secret?: string;
  readonly lines: readonly BillLine[];
}

export interface TabHere {
  /** The table's id, or the order's when it has no table. */
  readonly id: string;
  readonly title: string;
  readonly orders: readonly UnpaidHere[];
  readonly totalPaise: number;
}

/** What to call it: "Order 12", or "Order KTP-1" for one taken here. */
export const nameOf = ({ number, ref }: Pick<UnpaidHere, 'number' | 'ref'>): string => `Order ${ref ?? number}`;

const dishesOf = (lines: readonly BillLine[]): UnpaidHere['dishes'] => lines.map(({ quantity, name, size }) => ({ text: `${quantity} × ${name}${size ? ` (${size})` : ''}`, note: '', unavailable: false }));

const fromSnapshot = ({ orderId, number, service, table, placedAt, totalPaise, awaitingPayment, lines }: OfflineSnapshot['unpaid'][number]): UnpaidHere => ({
  orderId,
  number,
  ref: null,
  service,
  table: table?.name ?? null,
  tableId: table?.id ?? null,
  placedAt,
  totalPaise,
  awaitingPayment,
  dishes: dishesOf(lines),
  lines,
});

function fromSale({ id, sale }: KeptSale): readonly UnpaidHere[] {
  if (sale.kind !== 'order' || sale.cancelled) return [];
  const { ref, service, table, at, totalPaise } = sale;
  const lines = billLines(sale.lines);
  return [{ orderId: id, secret: id, number: null, ref, service, table: table?.name ?? null, tableId: table?.id ?? null, placedAt: at, totalPaise, awaitingPayment: false, dishes: dishesOf(lines), lines }];
}

/** Every order this device knows of, paid here or not. Once we have one taken here, a newer snapshot says how it is. */
function ordersHere(snapshot: OfflineSnapshot, sales: readonly KeptSale[]): readonly UnpaidHere[] {
  const known = new Set(snapshot.unpaid.map(({ orderId }) => orderId));
  const isOnlyHere = ({ serverId, state }: KeptSale): boolean => !serverId || (!known.has(serverId) && !(state.kind === 'sent' && state.sentAt <= snapshot.savedAt));
  return [...snapshot.unpaid.map(fromSnapshot), ...sales.filter(isOnlyHere).flatMap(fromSale)];
}

type Payment = Extract<KeptSale['sale'], { kind: 'payment' }>;

/** The orders a payment is for. One taken here goes by its secret until the snapshot has it, and by our id from then on. */
function ordersOf(payment: Payment, snapshot: OfflineSnapshot, sales: readonly KeptSale[]): readonly (UnpaidHere | undefined)[] {
  const here = ordersHere(snapshot, sales);
  return payment.orders.map((order) => {
    const own = sales.find(({ id, serverId }) => ('secret' in order ? id === order.secret : serverId === order.orderId));
    const names = ['secret' in order ? order.secret : order.orderId, own?.id, own?.serverId];
    return here.find(({ orderId }) => names.includes(orderId));
  });
}

/** Everything still to pay, a table's rounds together, the longest waiting first. A payment taken here covers its orders, whatever became of it. */
export function tabsHere(snapshot: OfflineSnapshot, sales: readonly KeptSale[]): readonly TabHere[] {
  const covered = new Set(sales.flatMap(({ sale }) => (sale.kind === 'payment' ? ordersOf(sale, snapshot, sales).map((order) => order?.orderId) : [])));
  const unpaid = ordersHere(snapshot, sales)
    .filter(({ orderId }) => !covered.has(orderId))
    .toSorted((a, b) => a.placedAt.localeCompare(b.placedAt));
  const tabIdOf = ({ tableId, orderId }: UnpaidHere): string => tableId ?? orderId;
  return [...new Set(unpaid.map(tabIdOf))].map((id) => {
    const orders = unpaid.filter((order) => tabIdOf(order) === id);
    return { id, title: orders[0].table ?? nameOf(orders[0]), orders, totalPaise: orders.reduce((sum, order) => sum + order.totalPaise, 0) };
  });
}

/** The payment as it was taken, from what the payment sheet sends. `orders` are the ones on it: `UnpaidHere` in a cut, `OrderRow` on the live page. */
export function paymentSale({ key, orderIds, seenTotalPaise, discount, payments }: PayRequest, orders: readonly (Pick<OrderRow, 'orderId' | 'awaitingPayment'> & { readonly secret?: string })[], now: Date): Omit<OfflinePayment, 'ref'> {
  const paid = orders.filter(({ orderId }) => orderIds.includes(orderId));
  return {
    kind: 'payment',
    key,
    at: now.toISOString(),
    orders: orderIds.map((orderId) => {
      const secret = paid.find((order) => order.orderId === orderId)?.secret;
      return secret ? { secret } : { orderId };
    }),
    seenTotalPaise,
    discount,
    payments,
    // The kitchen has the others already. A Pay first order it gets only now, so someone has to say.
    told: !paid.some(({ awaitingPayment }) => awaitingPayment),
  };
}

/** `BillSlip` for a bill made here. The words for it are still to come in `print/slip.ts`: with no number, `billRows` says it isn't a bill. */
export interface SlipHere extends BillSlip {
  /** The references of the orders taken here: they have no number yet. */
  readonly orderRefs: readonly string[];
}

/** The amount to pay for these orders. */
export const amountSlip = (snapshot: OfflineSnapshot, orders: readonly UnpaidHere[], now: Date): SlipHere => ({
  restaurant: { ...snapshot.bill, name: snapshot.name },
  table: orders[0]?.table ?? null,
  orderNumbers: orders.flatMap(({ number }) => number ?? []),
  orderRefs: orders.flatMap(({ ref }) => ref ?? []),
  lines: billLines(orders.flatMap(({ lines }) => lines)),
  number: null,
  at: now.toISOString(),
  timeZone: snapshot.timeZone,
  totalPaise: orders.reduce((sum, { totalPaise }) => sum + totalPaise, 0),
});

/** The bill for a payment taken here. Null when one of its orders isn't known here any more. */
export function paidSlip(snapshot: OfflineSnapshot, sales: readonly KeptSale[], payment: Payment): SlipHere | null {
  const orders = ordersOf(payment, snapshot, sales).flatMap((order) => order ?? []);
  if (orders.length !== payment.orders.length) return null;
  const { seenTotalPaise: subtotalPaise, discount } = payment;
  const off = discountPaise(discount, subtotalPaise);
  return {
    ...amountSlip(snapshot, orders, new Date(payment.at)),
    slip: payment.ref,
    subtotalPaise,
    discount: discount && { paise: off, percent: discount.kind === 'percent' ? discount.value : null, reason: discount.reason },
    totalPaise: subtotalPaise - off,
    payments: payment.payments.map(({ method, paise }) => ({ kind: 'payment', method, paise, at: payment.at })),
  };
}

export interface TicketHere {
  readonly ticket: BoardTicket;
  readonly lines: readonly BoardLine[];
}

type Cooked = Pick<BoardLine, 'itemId' | 'name' | 'nameHi' | 'size' | 'diet' | 'quantity' | 'note'>;

function ticketOf({ orderId, number, ref, service, table, queuedAt }: Pick<UnpaidHere, 'orderId' | 'number' | 'ref' | 'service' | 'table'> & { readonly queuedAt: string }, cooked: readonly Cooked[]): TicketHere {
  const lines = cooked.map((line, index): BoardLine => ({ id: `${orderId}:${index + 1}`, itemId: line.itemId, name: line.name, nameHi: line.nameHi, size: line.size, diet: line.diet, quantity: line.quantity, note: line.note, state: 'waiting', startedAt: null }));
  return {
    ticket: { id: orderId, orderId, number: number ?? 0, ...(ref ? { ref } : {}), service, source: 'counter', table, pickupName: '', station: 'Kitchen', covering: false, test: false, lines, cooking: false, queuedAt, dueAt: queuedAt, reason: null, waitingOn: [] },
    lines,
  };
}

/** The kitchen tickets of a sale: the order's own, or one for each Pay first order a payment is for. Those come without the guest's notes, which the snapshot doesn't have. */
export function ticketsOf(snapshot: OfflineSnapshot, sales: readonly KeptSale[], { id, sale }: KeptSale): readonly TicketHere[] {
  if (sale.kind === 'order') return [ticketOf({ orderId: id, number: null, ref: sale.ref, service: sale.service, table: sale.table?.name ?? null, queuedAt: sale.at }, sale.lines)];
  return ordersOf(sale, snapshot, sales).flatMap((order) => {
    if (!order?.awaitingPayment) return [];
    // Told apart by name: a bill's lines carry no dish id.
    return [ticketOf({ ...order, queuedAt: sale.at }, order.lines.map(({ name, size, quantity }) => ({ itemId: name, name, nameHi: '', size, diet: 'veg', quantity, note: '' })))];
  });
}
