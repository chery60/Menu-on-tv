import { createHash } from 'node:crypto';
import type { Restaurant } from '@/features/accounts/schema';
import { showsAt } from '@/features/menu/dayparts';
import { isSoldOut, todaysSpecial } from '@/features/menu/edit';
import type { Menu, MenuCategoryData, MenuItemData } from '@/features/menu/schema';
import { photoUrl } from '@/features/menu/to-screen';
import { emojiFor } from '@/features/screen/visitor-menu';
import type { LocalClock } from '@/lib/local-date';
import type { Deal } from './deals';
import type { GuestCategory, GuestDish, GuestMenu, GuestOrder, GuestTable, OrderRefusal } from './contract';
import { capRefusal, waitingFor } from './day';
import { isAwaitingPayment, refundPaise } from './lifecycle';
import { isOver, type Order, type OrderService, type PlaceOrderInput } from './schema';
import type { Device, Ordering, Place } from './settings';

/** What a guest's phone and a kiosk see: the menu they can order from, and their own order. Pure. */

export type GuestSource = { readonly kind: 'table' | 'reception'; readonly place: Place } | { readonly kind: 'kiosk'; readonly device: Device };

const PAUSED = 'Ordering is paused. Please order at the counter.';
const AT_COUNTER = 'Please order at the counter.';
const VERSION_LENGTH = 16;

/** A short hash of what someone sees: it changes only when that does. */
export const versionOf = (content: unknown): string => createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, VERSION_LENGTH);

/** The tables a reception guest may pick, without their links. A paused table takes no orders from anywhere. */
const openTables = (ordering: Ordering): readonly GuestTable[] => ordering.tables.filter((table) => !table.paused).map(({ id, name }) => ({ id, name }));

function servicesFor(ordering: Ordering, source: GuestSource): readonly OrderService[] {
  const takeaway: readonly OrderService[] = ordering.takeaway ? ['takeaway'] : [];
  const dineIn: readonly OrderService[] = ordering.dineIn ? ['dine-in'] : [];
  if (source.kind === 'table') return dineIn;
  if (source.kind === 'kiosk') return takeaway;
  return openTables(ordering).length > 0 ? [...takeaway, ...dineIn] : takeaway;
}

/** Why this guest can't order now, or null when they can. `kitchenOn`: some kitchen display is on to receive it. */
export function closedMessage(ordering: Ordering, source: GuestSource, kitchenOn: boolean): string | null {
  if (ordering.mode === 'off') return AT_COUNTER;
  if (ordering.mode === 'paused' || !kitchenOn) return PAUSED;
  if (source.kind !== 'kiosk' && source.place.paused) return PAUSED;
  return servicesFor(ordering, source).length === 0 ? AT_COUNTER : null;
}

export type Served = { readonly ok: true; readonly service: OrderService; readonly table: GuestTable | null } | { readonly ok: false; readonly refusal: OrderRefusal };

/** How this order is served and at which table, or why it can't be. A table's own QR settles both. */
export function readService(ordering: Ordering, source: GuestSource, input: Pick<PlaceOrderInput, 'service' | 'tableId'>): Served {
  if (source.kind === 'table') return { ok: true, service: 'dine-in', table: { id: source.place.id, name: source.place.name } };
  if (source.kind === 'kiosk') return { ok: true, service: 'takeaway', table: null };
  if (!servicesFor(ordering, source).includes(input.service)) {
    return { ok: false, refusal: { kind: 'closed', message: `We aren’t taking ${input.service === 'takeaway' ? 'takeaway' : 'table'} orders right now.` } };
  }
  if (input.service === 'takeaway') return { ok: true, service: 'takeaway', table: null };
  const table = openTables(ordering).find((entry) => entry.id === input.tableId);
  return table ? { ok: true, service: 'dine-in', table } : { ok: false, refusal: { kind: 'table', message: 'Pick your table again.' } };
}

function guestDish(item: MenuItemData, today: string, fssai: boolean): GuestDish {
  return {
    id: item.id,
    name: item.name,
    nameHi: item.nameHi,
    description: item.description,
    prices: item.prices.map((price) => ({ size: item.prices.length === 1 ? '' : price.label, paise: price.paise })),
    diet: item.diet,
    badges: item.badges,
    photo: item.photo ? photoUrl(item.photo) : null,
    emoji: item.emoji || emojiFor(item.name, item.diet),
    soldOut: isSoldOut(item, today),
    kcal: fssai ? item.kcal : null,
    serving: fssai ? item.serving : '',
    allergens: fssai ? item.allergens : [],
  };
}

const guestCategory = (category: MenuCategoryData, today: string, fssai: boolean): GuestCategory => ({
  id: category.id,
  name: category.name,
  nameHi: category.nameHi,
  dishes: category.items.filter((item) => !item.hidden).map((item) => guestDish(item, today, fssai)),
});

export const sourceIdOf = (source: GuestSource): string => (source.kind === 'kiosk' ? source.device.id : source.place.id);

/** The kitchen has it and hasn't finished it. */
const isInKitchen = (order: Order): boolean => order.queuedAt !== null && (order.state === 'placed' || order.state === 'preparing');

const ROUND_TO = 5;
/** Rounded down to fives, so a short queue says nothing and the menu's version doesn't change with every order. */
const roughly = (count: number): number => Math.floor(count / ROUND_TO) * ROUND_TO;

export interface GuestMenuParts {
  readonly restaurant: Pick<Restaurant, 'name' | 'fssai'>;
  readonly menu: Menu;
  readonly ordering: Ordering;
  readonly source: GuestSource;
  readonly kitchenOn: boolean;
  /** The restaurant's open orders. */
  readonly open: readonly Order[];
  readonly deals: readonly Deal[];
  readonly clock: LocalClock;
  readonly businessDay: string;
}

/** What is served at this moment. */
export const servedNow = (menu: Menu, clock: LocalClock, fssai: boolean): readonly GuestCategory[] =>
  menu.categories
    .filter((category) => showsAt(category.daypart ?? null, clock))
    .map((category) => guestCategory(category, clock.today, fssai))
    .filter((category) => category.dishes.length > 0);

/** The deals whose every dish is served at this moment. */
export function dealsServed(deals: readonly Deal[], categories: readonly GuestCategory[]): readonly Deal[] {
  const served = new Set(categories.flatMap((category) => category.dishes.map((dish) => dish.id)));
  return deals.filter((deal) => deal.dishes.every((dish) => served.has(dish.itemId)));
}

/** The same dishes, prices and sold-out marks as the TV shows at this moment, in paise. */
export function guestMenu({ restaurant, menu, ordering, source, kitchenOn, open, deals, clock, businessDay }: GuestMenuParts): GuestMenu {
  const categories = servedNow(menu, clock, restaurant.fssai);
  const special = todaysSpecial(menu, clock.today)?.item.id;
  const specialOn = categories.some((category) => category.dishes.some((dish) => dish.id === special && !dish.soldOut));
  // Said before they choose, not after: a full kitchen would refuse the order.
  const full = capRefusal(source.kind, { ...waitingFor(sourceIdOf(source), open), recent: 0 }, ordering.maxWaiting);
  const closed = closedMessage(ordering, source, kitchenOn) ?? full?.message ?? null;
  const ahead = roughly(open.filter(isInKitchen).length);
  return {
    restaurant: restaurant.name,
    source: source.kind,
    table: source.kind === 'table' ? { id: source.place.id, name: source.place.name } : null,
    tables: source.kind === 'reception' && ordering.dineIn ? openTables(ordering) : [],
    services: servicesFor(ordering, source),
    ordering: closed === null ? { open: true, ...(ahead > 0 ? { ahead } : {}) } : { open: false, message: closed },
    payFirst: ordering.payFirst,
    specialId: special && specialOn ? special : null,
    fssai: restaurant.fssai,
    categories,
    deals: dealsServed(deals, categories),
    businessDay,
  };
}

/** Orders the kitchen got before this one and still has to finish; null once this one is started or while it waits for payment. */
function ordersAhead(order: Order, open: readonly Order[]): number | null {
  const { queuedAt } = order;
  if (order.state !== 'placed' || queuedAt === null) return null;
  const isBefore = (other: Order): boolean => other.queuedAt !== null && (other.queuedAt < queuedAt || (other.queuedAt === queuedAt && other.number < order.number));
  return open.filter((other) => isInKitchen(other) && isBefore(other)).length;
}

export function guestOrder(restaurant: string, order: Order, open: readonly Order[], pushKey: string | null): GuestOrder {
  const content = {
    restaurant,
    number: order.number,
    service: order.service,
    table: order.table?.name ?? null,
    pickupName: order.pickupName,
    state: order.state,
    awaitingPayment: isAwaitingPayment(order),
    paid: order.paidAt !== null,
    refundDue: refundPaise(order) > 0,
    reason: order.reason,
    lines: order.lines.map(({ name, nameHi, size, quantity, paise, note, state, deal }) => ({ name, nameHi, size, quantity, paise, note, state, ...(deal ? { deal: deal.name } : {}) })),
    totalPaise: order.totalPaise,
    ahead: ordersAhead(order, open),
    canCancel: order.state === 'placed',
    placedAt: order.placedAt,
    readyAt: order.readyAt,
    pushKey: isOver(order.state) ? null : pushKey,
  };
  return { version: versionOf(content), ...content };
}
