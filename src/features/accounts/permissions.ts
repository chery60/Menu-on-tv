import type { MenuEdit } from '@/features/menu/schema';
import type { KitchenMove } from '@/features/orders/schema';
import type { Role } from './schema';

/**
 * Who may do what in the owner app (MT-118, ADR-017): one name for each thing a job can differ in. Every action, page
 * and route asks for its name, and what has no line here is refused. `src/app/permissions.test.ts` finds the app's
 * actions, pages and routes itself, so a new one fails there until it says what it asks.
 */

// Written out, never "all roles": a new role gets nothing until a line gives it something.
const OWNER: readonly Role[] = ['owner'];
const OWNER_AND_STAFF: readonly Role[] = ['owner', 'staff'];

export const PERMISSIONS = {
  /** Orders and Today. Everyone has it, since a page someone may not open sends them to Orders. */
  'orders.see': OWNER_AND_STAFF,
  /** Start, done, undo, ran out, collected, and back to Ready. */
  'orders.cook': OWNER_AND_STAFF,
  /** Pause and resume ordering, or one table. */
  'orders.pause': OWNER_AND_STAFF,
  'orders.call-number': OWNER_AND_STAFF,
  /** Take an order, change one nobody has paid for, and move orders to another table. */
  'orders.take': OWNER_AND_STAFF,
  /** One order, or all that wait at a table. One that is paid also needs the next line. */
  'orders.cancel': OWNER_AND_STAFF,
  'orders.cancel-paid': OWNER_AND_STAFF,
  /** Turn ordering on or off, and everything set up once: tables, links, displays, bill details, the UPI ID. */
  'orders.set-up': OWNER,

  /** Take a payment, see the amount to pay and print a slip. */
  'bills.take-payment': OWNER_AND_STAFF,
  /** Always. The others may while the owner's switch for it is on. */
  'bills.discount': OWNER,
  'bills.give-back': OWNER_AND_STAFF,
  'bills.see': OWNER_AND_STAFF,
  /** Who took the money, gave a discount or money back, cancelled, or took a dish off: on a bill and on an order. */
  'bills.who': OWNER,
  /** Start a shift, put cash in, take it out, count and end. And what one's own shift came to. */
  'shifts.run': OWNER_AND_STAFF,
  /** Every shift, with who gave what. */
  'shifts.see-all': OWNER,
  /** Sales, its file, and past orders. */
  'sales.see': OWNER,

  'menu.sold-out': OWNER_AND_STAFF,
  /** Everything else on the menu: dishes, prices, the special, photos and adding a menu. */
  'menu.edit': OWNER_AND_STAFF,
  'promos.see': OWNER_AND_STAFF,
  'promos.change': OWNER,
  /** What's left; what was bought, wasted and counted. */
  'stock.record': OWNER_AND_STAFF,
  /** Ingredients, recipes, prices and costs. */
  'stock.set-up': OWNER,

  /** A device's copy for selling without internet, and sending what it sold. */
  'offline.sell': OWNER_AND_STAFF,
  /** A sale under "Needs a look". */
  'offline.sort-out': OWNER,

  'tvs.see': OWNER_AND_STAFF,
  'tvs.change': OWNER,
  /** What the TVs played, and its file (MT-31). */
  'tvs.plays': OWNER,
  'restaurant.see': OWNER_AND_STAFF,
  /** Its details, calories on TVs, and people. */
  'restaurant.change': OWNER,
} as const;

export type Permission = keyof typeof PERMISSIONS;

export const may = (role: Role, permission: Permission): boolean => Object.hasOwn(PERMISSIONS, permission) && PERMISSIONS[permission].includes(role);

/** What each tap on an order needs. */
export const MOVE_NEEDS: Readonly<Record<KitchenMove['type'], Permission>> = {
  start: 'orders.cook',
  done: 'orders.cook',
  undo: 'orders.cook',
  unavailable: 'orders.cook',
  complete: 'orders.cook',
  reopen: 'orders.cook',
  cancel: 'orders.cancel',
  paid: 'bills.take-payment',
  refunded: 'bills.give-back',
};

/** What each change to the menu needs. */
export const EDIT_NEEDS: Readonly<Record<MenuEdit['type'], Permission>> = {
  'set-sold-out': 'menu.sold-out',
  'set-hidden': 'menu.edit',
  'set-special': 'menu.edit',
  'set-prices': 'menu.edit',
  'add-item': 'menu.edit',
  'update-item': 'menu.edit',
  'move-item': 'menu.edit',
  'remove-item': 'menu.edit',
  'add-category': 'menu.edit',
  'update-category': 'menu.edit',
  'move-category': 'menu.edit',
  'remove-category': 'menu.edit',
};
