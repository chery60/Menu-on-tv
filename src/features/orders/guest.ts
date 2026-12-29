import 'server-only';
import { randomUUID } from 'node:crypto';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { Restaurant } from '@/features/accounts/schema';
import { getMenusRepository } from '@/features/menu/repository';
import { hashSecret } from '@/features/screens/tokens';
import { localClock } from '@/lib/local-date';
import { displaysOn } from './board';
import type { GuestMenu, GuestOrder } from './contract';
import { businessDay } from './day';
import { closedMessage, guestMenu, guestOrder, readService, type GuestSource } from './guest-view';
import { cancelByGuest } from './lifecycle';
import { getOrderingRepository } from './ordering-repository';
import type { PlaceOutcome, PlaceRequest } from './orders-repository';
import { getOrdersRepository } from './orders-store';
import { priceCart } from './pricing';
import { pushPublicKey } from './push';
import type { PushTarget } from './push-target';
import { isOver, orderSecretSchema, type Order, type PlaceOrderInput } from './schema';
import type { Ordering } from './settings';

/** What a guest can do: see a menu from a QR code or a kiosk, order from it, and follow that order. */

/** Someone looking at a restaurant's menu: through which table, reception or kiosk. */
export interface Guest {
  readonly restaurant: Restaurant;
  readonly ordering: Ordering;
  readonly source: GuestSource;
}

const timeZoneOf = (restaurant: Restaurant): string => restaurant.outlets[0].timeZone;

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

async function isKitchenOn({ restaurant, ordering }: Pick<Guest, 'restaurant' | 'ordering'>, now: Date): Promise<boolean> {
  return displaysOn(ordering, await getOrdersRepository().checkIns(restaurant.id), now.getTime()).length > 0;
}

export async function loadGuestMenu(guest: Guest, now: Date): Promise<GuestMenu> {
  const { restaurant, ordering, source } = guest;
  const [menu, kitchenOn] = await Promise.all([getMenusRepository().get(restaurant.id, now), isKitchenOn(guest, now)]);
  const timeZone = timeZoneOf(restaurant);
  return guestMenu({ restaurant, menu, ordering, source, kitchenOn, clock: localClock(now, timeZone), businessDay: businessDay(now, timeZone) });
}

export type NewOrder = Pick<Order, 'source' | 'sourceId' | 'service' | 'table' | 'pickupName' | 'lines' | 'totalPaise' | 'payFirst' | 'test'>;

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
  const orders = getOrdersRepository();
  const secretHash = hashSecret(input.secret);
  // Before any check: a retry after a lost reply must find its order, even if a dish has sold out since.
  const existing = await orders.bySecret(secretHash, now);
  if (existing) return { ok: true, order: existing };

  const closed = closedMessage(ordering, source, await isKitchenOn(guest, now));
  if (closed !== null) return { ok: false, refusal: { kind: 'closed', message: closed } };
  const served = readService(ordering, source, input);
  if (!served.ok) return served;

  const id = randomUUID();
  const priced = priceCart(await getMenusRepository().get(restaurant.id, now), input.lines, localClock(now, timeZoneOf(restaurant)), id);
  if (!priced.ok) return priced;
  if (priced.totalPaise !== input.seenTotalPaise) {
    return { ok: false, refusal: { kind: 'total', message: 'Prices changed while you were choosing. Check the new total, then order.', totalPaise: priced.totalPaise } };
  }
  const order = draftOrder(
    id,
    restaurant,
    {
      source: source.kind,
      sourceId: source.kind === 'kiosk' ? source.device.id : source.place.id,
      service: served.service,
      table: served.table,
      pickupName: input.pickupName,
      lines: [...priced.lines],
      totalPaise: priced.totalPaise,
      payFirst: ordering.payFirst,
      test: false,
    },
    now,
  );
  return orders.place({ order, secretHash, startNumber: ordering.startNumber }, now);
}

interface OwnOrder {
  readonly secretHash: string;
  readonly order: Order;
  readonly restaurant: Restaurant;
}

/** The order behind a status link. It works until the 04:00 after the order ends (MT-90). */
async function findOwnOrder(secret: string, now: Date): Promise<OwnOrder | null> {
  if (!orderSecretSchema.safeParse(secret).success) return null;
  const secretHash = hashSecret(secret);
  const order = await getOrdersRepository().bySecret(secretHash, now);
  const restaurant = order && (await getAccountsRepository().restaurant(order.restaurantId));
  if (!restaurant) return null;
  const timeZone = timeZoneOf(restaurant);
  const expired = order.endedAt !== null && businessDay(new Date(order.endedAt), timeZone) !== businessDay(now, timeZone);
  return expired ? null : { secretHash, order, restaurant };
}

async function toGuestOrder({ order, restaurant }: Pick<OwnOrder, 'order' | 'restaurant'>, now: Date): Promise<GuestOrder> {
  const open = order.state === 'placed' ? await getOrdersRepository().open(restaurant.id, now) : [];
  return guestOrder(restaurant.name, order, open, pushPublicKey());
}

export async function loadGuestOrder(secret: string, now: Date): Promise<GuestOrder | null> {
  const own = await findOwnOrder(secret, now);
  return own ? toGuestOrder(own, now) : null;
}

export async function cancelGuestOrder(secret: string, now: Date): Promise<GuestOrder | null> {
  const own = await findOwnOrder(secret, now);
  if (!own) return null;
  const [cancelled] = await getOrdersRepository().change(own.restaurant.id, [own.order.id], (order) => cancelByGuest(order, now), now);
  return cancelled ? toGuestOrder({ order: cancelled.after, restaurant: own.restaurant }, now) : null;
}

/** Starts or stops the ready alert for one order. Null for a dead link; false when the order is already over. */
export async function setGuestAlert(secret: string, target: PushTarget | null, now: Date): Promise<boolean | null> {
  const own = await findOwnOrder(secret, now);
  if (!own) return null;
  return isOver(own.order.state) ? false : getOrdersRepository().setPush(own.secretHash, target);
}
