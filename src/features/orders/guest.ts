import 'server-only';
import { randomUUID } from 'node:crypto';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { Restaurant } from '@/features/accounts/schema';
import { recordActivity } from '@/features/funnel/record';
import { getMenusRepository } from '@/features/menu/repository';
import { getPromosRepository } from '@/features/promos/repository';
import { hashSecret } from '@/features/screens/tokens';
import { stockFollows } from '@/features/stock/after-order';
import { localClock } from '@/lib/local-date';
import { sharedRead } from '@/lib/shared-read';
import { displaysOn } from './board';
import type { GuestMenu, GuestOrder } from './contract';
import { businessDay } from './day';
import { canPayByUpi, closedMessage, guestMenu, guestOrder, readService, sourceIdOf, type GuestSource } from './guest-view';
import { cancelByGuest } from './lifecycle';
import { freshReads, sharedReads, type LiveReads } from './live-reads';
import { getOrderingRepository } from './ordering-repository';
import type { PlaceOutcome, PlaceRequest } from './orders-repository';
import { getOrdersRepository } from './orders-store';
import { dealsOnAir, priceCart } from './pricing';
import { pushPublicKey } from './push';
import type { PushTarget } from './push-target';
import { placedAs } from './same-order';
import { isOver, orderSecretSchema, type Order, type PlaceOrderInput } from './schema';
import type { Ordering } from './settings';
import { averageMinutes, isInKitchen } from './wait';

/** What a guest can do: see a menu from a QR code or a kiosk, order from it, and follow that order. */

/** Someone looking at a restaurant's menu: through which table, reception or kiosk. */
export interface Guest {
  readonly restaurant: Restaurant;
  readonly ordering: Ordering;
  readonly source: GuestSource;
}

export const timeZoneOf = (restaurant: Restaurant): string => restaurant.outlets[0].timeZone;

/** The guest behind a table's or the reception's link, or null when it no longer works. */
export async function guestByLink(link: string): Promise<Guest | null> {
  const found = await getOrderingRepository().findPlace(link);
  const restaurant = found && (await getAccountsRepository().restaurant(found.restaurantId));
  return restaurant ? { restaurant, ordering: found.ordering, source: { kind: found.kind, place: found.place } } : null;
}

/** The guest at a kiosk. Asking also says the kiosk is on. */
export async function guestAtKiosk(token: string, now: Date): Promise<Guest | null> {
  const found = await getOrderingRepository().findDevice('kiosk', token);
  const restaurant = found && (await getAccountsRepository().restaurant(found.restaurantId));
  if (!restaurant) return null;
  await getOrdersRepository().checkIn(restaurant.id, found.device.id, now);
  return { restaurant, ordering: found.ordering, source: { kind: 'kiosk', device: found.device } };
}

export async function isKitchenOn({ restaurant, ordering }: Pick<Guest, 'restaurant' | 'ordering'>, now: Date): Promise<boolean> {
  return displaysOn(ordering, await getOrdersRepository().checkIns(restaurant.id), now.getTime()).length > 0;
}

export async function loadGuestMenu(guest: Guest, now: Date): Promise<GuestMenu> {
  const { restaurant, ordering, source } = guest;
  const [menu, promos, kitchenOn, open] = await Promise.all([getMenusRepository().get(restaurant.id, now), getPromosRepository().list(restaurant.id), isKitchenOn(guest, now), getOrdersRepository().open(restaurant.id, now)]);
  const timeZone = timeZoneOf(restaurant);
  const clock = localClock(now, timeZone);
  return guestMenu({ restaurant, menu, ordering, source, kitchenOn, open, deals: dealsOnAir(promos, menu, clock), clock, businessDay: businessDay(now, timeZone) });
}

export type NewOrder = Pick<Order, 'source' | 'sourceId' | 'service' | 'table' | 'pickupName' | 'lines' | 'totalPaise' | 'payFirst' | 'test' | 'placedAs'>;

/** A new order, ready for its number. `id` is made first because each line's id starts with it. */
export function draftOrder(id: string, restaurant: Restaurant, parts: NewOrder, now: Date): PlaceRequest['order'] {
  const at = now.toISOString();
  return {
    id,
    restaurantId: restaurant.id,
    ...parts,
    businessDay: businessDay(now, timeZoneOf(restaurant)),
    state: 'placed',
    reason: null,
    paidAt: null,
    refundedAt: null,
    placedAt: at,
    queuedAt: parts.payFirst ? null : at,
    readyAt: null,
    endedAt: null,
    updatedAt: at,
  };
}

/** Places the guest's order at today's prices, or says why not. The same secret always gives back the same order. */
export async function placeGuestOrder(guest: Guest, input: PlaceOrderInput, now: Date): Promise<PlaceOutcome> {
  const { restaurant, ordering, source } = guest;
  // Before any check: a retry after a lost reply must find its order, even if a dish has sold out since.
  const existing = await getOrdersRepository().bySecret(hashSecret(input.secret), now);
  if (existing) return { ok: true, order: existing };

  const closed = closedMessage(ordering, source, await isKitchenOn(guest, now));
  if (closed !== null) return { ok: false, refusal: { kind: 'closed', message: closed } };
  const served = readService(ordering, source, input);
  if (!served.ok) return served;

  return placePriced(restaurant, ordering, input, { source: source.kind, sourceId: sourceIdOf(source), service: served.service, table: served.table }, now);
}

/** Prices the order from the menu and today's deals, and places it if that is the total they saw. */
export async function placePriced(restaurant: Restaurant, ordering: Ordering, input: PlaceOrderInput, from: Pick<Order, 'source' | 'sourceId' | 'service' | 'table' | 'placedBy'>, now: Date): Promise<PlaceOutcome> {
  const id = randomUUID();
  const clock = localClock(now, timeZoneOf(restaurant));
  const [menu, promos] = await Promise.all([getMenusRepository().get(restaurant.id, now), getPromosRepository().list(restaurant.id)]);
  const priced = priceCart(menu, input.lines, clock, id, dealsOnAir(promos, menu, clock));
  if (!priced.ok) return priced;
  if (priced.totalPaise !== input.seenTotalPaise) {
    return { ok: false, refusal: { kind: 'total', message: 'Prices changed while you were choosing. Check the new total, then order.', totalPaise: priced.totalPaise } };
  }
  const order = draftOrder(id, restaurant, { ...from, pickupName: input.pickupName, lines: [...priced.lines], totalPaise: priced.totalPaise, payFirst: ordering.payFirst, test: false, placedAs: placedAs(input.secret, input.lines) }, now);
  const outcome = await getOrdersRepository().place({ order, secretHash: hashSecret(input.secret), startNumber: ordering.startNumber, maxWaiting: from.source === 'counter' ? null : ordering.maxWaiting }, now);
  if (outcome.ok) recordActivity(restaurant.id, 'sale');
  return outcome;
}

interface OwnOrder {
  readonly secretHash: string;
  readonly order: Order;
  readonly restaurant: Restaurant;
}

type ReadRestaurant = (restaurantId: string) => Promise<Restaurant | null>;

const readRestaurant: ReadRestaurant = (restaurantId) => getAccountsRepository().restaurant(restaurantId);

/** The order behind a status link. It works until the 04:00 after the order ends (MT-90). */
async function findOwnOrder(secret: string, now: Date, restaurantOf = readRestaurant): Promise<OwnOrder | null> {
  if (!orderSecretSchema.safeParse(secret).success) return null;
  const secretHash = hashSecret(secret);
  const order = await getOrdersRepository().bySecret(secretHash, now);
  const restaurant = order && (await restaurantOf(order.restaurantId));
  if (!restaurant) return null;
  const timeZone = timeZoneOf(restaurant);
  const expired = order.endedAt !== null && businessDay(new Date(order.endedAt), timeZone) !== businessDay(now, timeZone);
  return expired ? null : { secretHash, order, restaurant };
}

/** Asks only for what this order's page shows. */
async function toGuestOrder({ order, restaurant }: Pick<OwnOrder, 'order' | 'restaurant'>, read: LiveReads, now: Date): Promise<GuestOrder> {
  const cooking = isInKitchen(order);
  const [open, finished, ordering] = await Promise.all([cooking ? read.open(restaurant.id) : [], cooking ? read.finished(restaurant.id) : [], cooking || canPayByUpi(order) ? read.ordering(restaurant.id) : null]);
  const averageNow = ordering?.tellWait ? averageMinutes([...open, ...finished], now) : undefined;
  return guestOrder(restaurant.name, order, open, pushPublicKey(), ordering && { upi: ordering.upi, timeZone: timeZoneOf(restaurant), averageMinutes: averageNow });
}

export async function loadGuestOrder(secret: string, now: Date): Promise<GuestOrder | null> {
  const own = await findOwnOrder(secret, now);
  return own ? toGuestOrder(own, freshReads(now), now) : null;
}

/** How long the live pages of one restaurant share what they read about it. Shorter than the time between two checks. */
const SHARE_MS = 1_000;

/** What `loadGuestOrder` would answer, as a version, for a page that asks every few seconds. Its own order is always read afresh. */
export async function guestOrderVersion(secret: string, now: Date): Promise<string | null> {
  const own = await findOwnOrder(secret, now, (id) => sharedRead(`restaurant/${id}`, SHARE_MS, () => readRestaurant(id)));
  if (!own) return null;
  return (await toGuestOrder(own, sharedReads(now), now)).version;
}

export async function cancelGuestOrder(secret: string, now: Date): Promise<GuestOrder | null> {
  const own = await findOwnOrder(secret, now);
  if (!own) return null;
  const [cancelled] = await getOrdersRepository().change(own.restaurant.id, [own.order.id], (order) => cancelByGuest(order, now), now);
  stockFollows(own.restaurant, [own.order.id]);
  return cancelled ? toGuestOrder({ order: cancelled.after, restaurant: own.restaurant }, freshReads(now), now) : null;
}

/** Starts or stops the ready alert for one order. Null for a dead link; false when the order is already over. */
export async function setGuestAlert(secret: string, target: PushTarget | null, now: Date): Promise<boolean | null> {
  const own = await findOwnOrder(secret, now);
  if (!own) return null;
  return isOver(own.order.state) ? false : getOrdersRepository().setPush(own.secretHash, target);
}
