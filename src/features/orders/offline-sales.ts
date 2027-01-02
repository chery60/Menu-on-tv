import 'server-only';
import { randomUUID } from 'node:crypto';
import { getAccountsRepository } from '@/features/accounts/repository';
import { may, type Permission, type Who } from '@/features/accounts/permissions';
import type { Restaurant } from '@/features/accounts/schema';
import type { RestaurantAccess } from '@/features/accounts/session';
import { loadWithPin } from '@/features/counter/studio';
import { lastInWhenCut, type AtCounter } from '@/features/counter/who-is-in';
import { recordActivity } from '@/features/funnel/record';
import { getMenusRepository } from '@/features/menu/repository';
import { getPromosRepository } from '@/features/promos/repository';
import { scheduleState } from '@/features/promos/schedule';
import type { Promo } from '@/features/promos/schema';
import { hashSecret } from '@/features/screens/tokens';
import { stockFollows } from '@/features/stock/after-order';
import { localClock } from '@/lib/local-date';
import { logger } from '@/lib/logger';
import type { Bill } from './bill';
import { NO_DISCOUNT, takePayment, unpaidOrders } from './billing';
import { businessDay } from './day';
import { personOf, type DoneBy } from './done-by';
import { draftOrder, timeZoneOf } from './guest';
import { versionOf } from './guest-view';
import { asServed, canStillCook, FORGET_MS, isAwaitingPayment, OrderingError, refOf, rupeesText } from './lifecycle';
import { offPaise, type OfflineOrder, type OfflinePayment, type OfflineSale, type OfflineSend, type OfflineSnapshot, type SentOrder, type SentPayment, type SentSale, type UnpaidOrder } from './offline-contract';
import { getOrderingRepository } from './ordering-repository';
import type { PlaceRequest } from './orders-repository';
import { getOrdersRepository } from './orders-store';
import { pricesDiffer, withAlone } from './pricing';
import { placedAs, sameOrder } from './same-order';
import type { Order } from './schema';
import { billLines } from './settle';

/** Selling without internet (MT-115, ADR-014): what a device takes along, and recording what it sold, as it was sold, once. */

const MINUTE_MS = 60_000;
const OLDEST_SALE_MS = 7 * 24 * 60 * 60_000;
const CANCELLED = 'Cancelled at the counter.';
const ORDER_FIRST = 'The order this payment is for hasn’t been sent yet. Send the order first.';
const NOT_YOURS = 'This order can’t be recorded here.';
const STOPPED = 'This was made at a counter that has been stopped. An owner or a manager can check it and tap Try again.';

/** For whoever is signed in on the device: with what they may do, which it shows them. What it sends is asked again. */
export const offlineSnapshotFor = ({ restaurant, role, user, counterId }: RestaurantAccess, now: Date): Promise<OfflineSnapshot> =>
  loadOfflineSnapshot(restaurant, role === 'owner', now, user.id, rightsOf(role), counterId);

const rightsOf = (role: Who): { readonly canDiscount: boolean; readonly canSortOut: boolean } => ({ canDiscount: may(role, 'bills.discount'), canSortOut: may(role, 'offline.sort-out') });

export async function loadOfflineSnapshot(restaurant: Restaurant, isOwner: boolean, now: Date, personId?: string, { canDiscount, canSortOut } = { canDiscount: isOwner, canSortOut: isOwner }, counterId?: string): Promise<OfflineSnapshot> {
  const [people, ordering, menu, promos, unpaid] = await Promise.all([counterId ? loadWithPin(restaurant.id) : [], getOrderingRepository().get(restaurant.id), getMenusRepository().get(restaurant.id, now), getPromosRepository().list(restaurant.id), unpaidOrders(restaurant, now)]);
  const hashes = await getOrdersRepository().secretHashes(restaurant.id, unpaid.map(({ id }) => id));
  const content = {
    restaurantId: restaurant.id,
    name: restaurant.name,
    timeZone: timeZoneOf(restaurant),
    fssai: restaurant.fssai,
    menu,
    promos: [...promos],
    tables: ordering.tables.map(({ id, name }) => ({ id, name })),
    unpaid: [...unpaid]
      .sort((a, b) => a.placedAt.localeCompare(b.placedAt) || a.number - b.number)
      .map((order) => ({
        orderId: order.id,
        secretHash: hashOf(order, hashes),
        number: order.number,
        ref: refOf(order),
        service: order.service,
        table: order.table,
        placedAt: order.placedAt,
        totalPaise: order.totalPaise,
        awaitingPayment: isAwaitingPayment(order),
        lines: [...(isAwaitingPayment(order) ? ticketLines(order) : billLines(order.lines))],
      })),
    bill: ordering.bill,
    ...(ordering.upi ? { upi: ordering.upi } : {}),
    canDiscount: canDiscount || ordering.staffDiscounts,
    isOwner,
    canSortOut,
    ...(personId ? { personId } : {}),
    ...(counterId ? { counter: { id: counterId, people: people.filter(({ job }) => may(job, 'offline.sell')).map(({ userId, name, job }) => ({ id: userId, name, job, canSortOut: rightsOf(job).canSortOut })) } } : {}),
  };
  return { version: versionOf(content), savedAt: now.toISOString(), ...content };
}

/** Without it a device could show the order twice, so rather no answer: it keeps the copy it has. */
function hashOf({ id }: Order, hashes: ReadonlyMap<string, string>): string {
  const hash = hashes.get(id);
  if (!hash) throw new Error('An unpaid order has no secret hash.');
  return hash;
}

const ticketLines = ({ lines }: Order): UnpaidOrder['lines'] => lines.flatMap((line) => billLines([line]).map((dish) => ({ ...dish, diet: line.diet, ...(line.note ? { note: line.note } : {}) })));

/** When it was sold by our clock: as long ago as the device says, never in the future and at most 7 days back. */
function saleTime(at: string, sentAt: string, now: Date): Date {
  const age = Date.parse(sentAt) - Date.parse(at);
  return new Date(now.getTime() - Math.min(Math.max(age, 0), OLDEST_SALE_MS));
}

/** Where a sale comes from, by our own cookies. */
export interface SaleFrom {
  /** Whoever sends it. */
  readonly sentById?: string;
  /** The shared counter it is. */
  readonly counterId?: string;
  /** It was one that has been stopped. */
  readonly wasCounter?: boolean;
}

/**
 * Records a sale once: the same one again gives back what the first one made. An `OrderingError` is for staff to sort out.
 * `mayDiscount`: whoever sends it may give one. `allowedById` is only ever whoever sends it: the caller checks that.
 */
export async function recordSale(restaurant: Restaurant, { sale, sentAt, pickedAfter, ...said }: Omit<OfflineSend, 'version' | 'restaurantId'>, mayDiscount: boolean, now: Date, { sentById, counterId: atCounter, wasCounter = false }: SaleFrom = {}): Promise<SentSale> {
  const soldAt = saleTime(sale.at, sentAt, now);
  const notedId = atCounter === undefined ? null : await whoWasIn({ restaurantId: restaurant.id, counterId: atCounter }, sale, now);
  const [madeBy, cancelledBy, allowedBy, sentBy, notedBy] = await peopleBehind(restaurant, [said.madeById, said.cancelledById, said.allowedById, sentById, notedId ?? undefined]);
  // A tablet can leave out its counter, so from a browser that was one only what its counter of now made is taken on its word.
  const isStopped = (wasCounter && (atCounter === undefined || said.counterId !== atCounter)) || (await isFromStopped(restaurant, said.counterId));
  const stopped = isStopped && !allows(allowedBy, 'offline.sort-out') ? new OrderingError(STOPPED, { kind: 'stopped-counter' }) : undefined;
  const saidYes = isStopped ? allowedBy?.by : undefined;
  const maker = pickedAfter ? picked(madeBy?.by) : madeBy?.by;

  const isFromCounter = atCounter !== undefined || said.counterId !== undefined;
  // By our own record of this counter: a name from a tablet isn't enough, and who is in by now doesn't matter.
  const isNoted = (userId: string | undefined, isPicked: boolean): boolean => notedId !== null && userId === notedId && said.counterId === atCounter && !isPicked;
  const nameOf = (by: DoneBy | undefined, isRecorded: boolean): DoneBy | undefined => {
    if (by?.kind !== 'person' || sentBy?.by.kind !== 'person') return by;
    // A name on a counter proves nothing by being the sender's: the tablet can wait for them to come in.
    const isConfirmed = isFromCounter || isStopped ? isRecorded : by.id === sentBy.by.id;
    const noted = notedId !== null && notedId !== by.id ? { noted: { id: notedId, name: notedBy?.by.kind === 'person' ? notedBy.by.name : null } } : {};
    return isConfirmed ? by : { ...by, sentBy: { id: sentBy.by.id, name: sentBy.by.name }, ...noted };
  };
  if (sale.kind === 'order') {
    // shortcut: who took an order is taken as the tablet says it. Only payments and cancellations are noted after a cut.
    const canceller = said.isCancelPicked ? picked(cancelledBy?.by) : cancelledBy?.by;
    return recordOrder(restaurant, sale, { madeBy: maker, cancelledBy: nameOf(canceller, isNoted(said.cancelledById, said.isCancelPicked === true)), allowedBy: saidYes, refusal: stopped }, soldAt, now);
  }

  const isRecorded = isNoted(said.madeById, pickedAfter !== undefined);
  const isShown = isFromCounter ? isRecorded : mayDiscount;
  const hasRight = sale.discount !== null && isShown && allows(madeBy, 'bills.discount');
  const isAllowed = sale.discount !== null && !hasRight && allows(allowedBy, 'bills.discount');
  // Also while the owner lets cashiers and staff give them: somebody who takes payments has to have given it, and at a counter our record has to show who. A device can leave out anything.
  const noDiscount = sale.discount && !isAllowed && (!allows(madeBy, 'bills.take-payment') || (isFromCounter && !isShown)) ? new OrderingError(NO_DISCOUNT, { kind: 'discount' }) : undefined;
  return recordPayment(restaurant, sale, { refusal: stopped ?? noDiscount, by: nameOf(maker, isRecorded), mayDiscount: hasRight || isAllowed, allowedBy: isAllowed ? allowedBy?.by : saidYes }, soldAt, now);
}

const allows = (person: Behind | undefined, permission: Permission): boolean => person !== undefined && may(person.role, permission);

/** Who was in with a PIN by our own record, for a payment or a cancelled order from a cut. It is asked for as `tellCut` tells it. */
const whoWasIn = (at: Pick<AtCounter, 'restaurantId' | 'counterId'>, sale: OfflineSale, now: Date): Promise<string | null> =>
  sale.kind === 'order' ? lastInWhenCut(at, hashSecret(sale.secret), 0, now) : lastInWhenCut(at, sale.key, offPaise(sale), now);

/** Nobody showed it was them. */
const picked = (by: DoneBy | undefined): DoneBy | undefined => (by?.kind === 'person' ? { ...by, isPicked: true } : by);

/** Everything a stopped counter still had, whenever it was made: when that was, only the tablet could say. */
async function isFromStopped(restaurant: Restaurant, counterId: string | undefined): Promise<boolean> {
  return counterId !== undefined && !(await getOrderingRepository().get(restaurant.id)).counters.some(({ id }) => id === counterId);
}

interface SoldBy {
  readonly madeBy: DoneBy | undefined;
  readonly cancelledBy: DoneBy | undefined;
  /** Who said yes to it, when its counter had been stopped. */
  readonly allowedBy: DoneBy | undefined;
  /** Why it isn't recorded, unless we have it already. */
  readonly refusal: OrderingError | undefined;
}

interface Behind {
  readonly by: DoneBy;
  readonly role: Who;
}

/** Only the restaurant's own people, by the name and the job we have for them: a device can say anything. */
async function peopleBehind(restaurant: Restaurant, ids: readonly (string | undefined)[]): Promise<readonly (Behind | undefined)[]> {
  if (ids.every((id) => id === undefined)) return [];
  const { members } = await getAccountsRepository().team(restaurant.id);
  return ids.map((id) => {
    const member = members.find(({ userId }) => userId === id);
    if (id && !member) logger.warn('orders.offline_person_unknown');
    return member && { by: personOf({ user: { id: member.userId }, name: member.name ?? null }), role: member.role };
  });
}

async function recordOrder(restaurant: Restaurant, sale: OfflineOrder, by: SoldBy, soldAt: Date, now: Date): Promise<SentOrder> {
  const orders = getOrdersRepository();
  const order = (await orders.bySecret(hashSecret(sale.secret), now)) ?? (await placeSold(restaurant, sale, by, soldAt, now));
  if (order.restaurantId !== restaurant.id) throw new OrderingError(NOT_YOURS);
  if (sale.cancelled && order.state !== 'cancelled' && order.state !== 'closed') throw new OrderingError(`Order ${order.number} was sent before it was cancelled here. Cancel it in Orders.`);
  if (!sale.cancelled) sameOrder(order, sale.secret, sale.lines);
  const already = (current: Order): Order => asSentAgain(restaurant, current, sale, soldAt, now);
  const kept = already(order) === order ? order : (await orders.change(restaurant.id, [order.id], already, now))[0].after;
  stockFollows(restaurant, [kept.id]);
  return { orderId: kept.id, number: kept.number, servedUntold: kept.servedUntold === true };
}

/** Nobody started it, even if the clock has closed it unpaid since. */
const isUntouched = (order: Order): boolean => order.state === 'placed' || (order.state === 'closed' && order.paidAt === null && !order.startedAt);

/** The kitchen doesn't have it: it waits for payment, or the clock closed it unpaid. */
const isOutOfSight = (order: Order): boolean => isUntouched(order) && order.paidAt === null && (order.payFirst || order.state === 'closed');

/**
 * An order we already had, as the device's word changes it. The live page's order had reached us after all: staff told
 * the kitchen by hand, so it isn't cooked twice, or it is still out of the kitchen's sight, and Pay first is off for an
 * order taken without internet. Anything else only gets the reference on its paper, and sending it again changes nothing.
 */
function asSentAgain(restaurant: Restaurant, order: Order, sale: OfflineOrder, soldAt: Date, now: Date): Order {
  if (sale.cancelled || !(sale.told ? isUntouched(order) : isOutOfSight(order))) return refOf(order) ? order : { ...order, paperRef: sale.ref };
  return arriving(restaurant, { ...order, payFirst: false, offline: order.offline ?? { ref: order.paperRef ?? sale.ref, pricesDiffer: false } }, sale.told, soldAt, now);
}

async function placeSold(restaurant: Restaurant, sale: OfflineOrder, by: SoldBy, soldAt: Date, now: Date): Promise<Order> {
  if (by.refusal) throw by.refusal;
  const [ordering, menu, promos] = await Promise.all([getOrderingRepository().get(restaurant.id), getMenusRepository().get(restaurant.id, now), getPromosRepository().list(restaurant.id)]);
  const wereOn = promos.filter((promo) => wasOn(promo, soldAt, timeZoneOf(restaurant)));
  const differs = pricesDiffer(sale.lines, menu, wereOn);
  const categoryNames = new Map(menu.categories.map(({ id, name }) => [id, name]));
  const lines = withAlone(sale.lines, menu, wereOn).map((line) => ({ ...line, categoryName: line.categoryName ?? categoryNames.get(line.categoryId) }));
  const order = soldOrder(restaurant, { ...sale, lines }, by, differs, soldAt, now);
  const outcome = await getOrdersRepository().place({ order, secretHash: hashSecret(sale.secret), startNumber: ordering.startNumber, maxWaiting: null }, now);
  if (!outcome.ok) throw new OrderingError(outcome.refusal.message);
  recordActivity(restaurant.id, 'sale');
  logger.info('orders.offline_placed', { orderId: outcome.order.id, lines: order.lines.length, minutesLate: Math.round((now.getTime() - soldAt.getTime()) / 60_000), again: outcome.order.id !== order.id });
  return outcome.order;
}

/**
 * Whether a promo was on when a sale was made, by the restaurant's clock. The device's menu may be a few seconds behind,
 * so a minute earlier will do. One that was paused since then counts: we can't tell when it was.
 */
function wasOn(promo: Promo, soldAt: Date, timeZone: string): boolean {
  const at = soldAt.toISOString();
  if (promo.createdAt > at || (promo.paused && promo.updatedAt <= at)) return false;
  return [0, MINUTE_MS].some((earlier) => scheduleState(promo, localClock(new Date(soldAt.getTime() - earlier), timeZone)).state === 'playing');
}

/** The order with its prices as they were sold: never refused for what is sold out, hidden or changed since. */
function soldOrder(restaurant: Restaurant, sale: OfflineOrder, { madeBy, cancelledBy, allowedBy }: SoldBy, differs: boolean, soldAt: Date, now: Date): PlaceRequest['order'] {
  const id = randomUUID();
  // Too old to keep a guest's words: they are never saved, rather than saved and cleared.
  const keepsWords = now.getTime() - soldAt.getTime() < FORGET_MS;
  const { service, table, totalPaise } = sale;
  const lines = sale.lines.map((line, index) => ({ id: `${id}:${index + 1}`, ...line, note: keepsWords ? line.note : '', state: 'waiting' as const, startedAt: null, doneAt: null }));
  const draft = {
    ...draftOrder(id, restaurant, { source: 'counter', sourceId: 'counter', service, table, pickupName: keepsWords ? sale.pickupName : '', lines, totalPaise, payFirst: false, test: false, placedAs: placedAs(sale.secret, sale.lines) }, soldAt),
    placedBy: madeBy,
    allowedBy,
    offline: { ref: sale.ref, pricesDiffer: differs, receivedAt: now.toISOString(), ...(sale.cancelled ? { told: sale.told } : {}) },
  };
  if (sale.cancelled) return { ...draft, state: 'cancelled', reason: CANCELLED, cancelledBy, endedAt: endOf(restaurant, soldAt, now) };
  return arriving(restaurant, draft, sale.told, soldAt, now);
}

/** Served when the kitchen was told, or when it is too late to cook. Otherwise the kitchen gets it now, so its clock starts now. */
function arriving<O extends Omit<Order, 'number'>>(restaurant: Restaurant, order: O, told: boolean, soldAt: Date, now: Date): O {
  if (told) return served(restaurant, order, soldAt, now);
  const at = now.toISOString();
  return canStillCook(soldAt, now) ? { ...order, state: 'placed', reason: null, endedAt: null, queuedAt: at, updatedAt: at } : { ...served(restaurant, order, soldAt, now), servedUntold: true };
}

/** It ended when it was sold. One from an earlier ordering day ends as it arrives, so the owner sees it and it can still be paid. */
function endOf(restaurant: Restaurant, soldAt: Date, now: Date): string {
  const dayOf = (at: Date): string => businessDay(at, timeZoneOf(restaurant));
  return (dayOf(soldAt) === dayOf(now) ? soldAt : now).toISOString();
}

const served = <O extends Omit<Order, 'number'>>(restaurant: Restaurant, order: O, soldAt: Date, now: Date): O => ({ ...asServed(order, soldAt.toISOString()), endedAt: endOf(restaurant, soldAt, now) });

interface PaidBy {
  readonly by: DoneBy | undefined;
  readonly mayDiscount: boolean;
  readonly allowedBy: DoneBy | undefined;
  readonly refusal: OrderingError | undefined;
}

async function recordPayment(restaurant: Restaurant, sale: OfflinePayment, { by, mayDiscount, allowedBy, refusal }: PaidBy, takenAt: Date, now: Date): Promise<SentPayment> {
  const { key, ref, seenTotalPaise, discount, payments, told } = sale;
  const orderIds = [...new Set(await Promise.all(sale.orders.map((order) => ('orderId' in order ? order.orderId : orderIdBySecret(restaurant, order.secret, now)))))];
  const bill = await takePayment(restaurant, { key, orderIds, leftOutIds: [], seenTotalPaise, discount, payments }, mayDiscount, now, by, { at: takenAt, slip: ref, told, allowedBy, refusal }).catch((error: unknown) => refusedPayment(restaurant, error));
  // The live page may have taken this payment already, and sent the order to the kitchen: staff told them by hand since, so it isn't cooked twice.
  const isCookedAlready = (order: Order): boolean => told && order.payFirst && order.state === 'placed' && order.payment?.billId === bill.id;
  const asPaid = (order: Order): Order => withReference(isCookedAlready(order) ? asServed(order, bill.createdAt) : order, bill, ref);
  // Read afterwards, so a payment that is sent again says the same.
  const paid = await getOrdersRepository().change(restaurant.id, orderIds, asPaid, now);
  return { billId: bill.id, number: bill.number, servedUntold: told ? [] : paid.filter(({ after }) => after.servedUntold).map(({ after }) => after.number) };
}

/** The live page made the bill, without the reference on the guest's paper. The first one that comes stays. */
const withReference = (order: Order, bill: Bill, ref: string): Order => (bill.slip || order.payment?.billId !== bill.id || order.payment.slip ? order : { ...order, payment: { ...order.payment, slip: ref } });

async function orderIdBySecret(restaurant: Restaurant, secret: string, now: Date): Promise<string> {
  const order = await getOrdersRepository().bySecret(hashSecret(secret), now);
  if (!order || order.restaurantId !== restaurant.id) throw new OrderingError(ORDER_FIRST, { kind: 'order-first' });
  return order.id;
}

/** The same refusal in words for a payment that is already taken: nobody can "tap again", so it says how things are now. */
async function refusedPayment(restaurant: Restaurant, error: unknown): Promise<Bill> {
  const refusal = error instanceof OrderingError ? error.refusal : undefined;
  if (refusal?.kind === 'amount') {
    const { orderNumbers, totalPaise } = refusal;
    throw new OrderingError(orderNumbers.length === 1 ? `Order ${orderNumbers[0]} is now ${rupeesText(totalPaise)}.` : `Orders ${orderNumbers.join(', ')} now come to ${rupeesText(totalPaise)}.`, refusal);
  }
  if (refusal?.kind === 'paid' && refusal.billId) {
    const billNumber = (await getOrdersRepository().bill(restaurant.id, refusal.billId))?.bill.number ?? null;
    throw new OrderingError(`Order ${refusal.orderNumber} is already paid${billNumber ? `, bill ${billNumber}` : ''}.`, { ...refusal, billNumber });
  }
  throw error;
}
