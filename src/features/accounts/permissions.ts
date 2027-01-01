import type { MenuEdit } from '@/features/menu/schema';
import type { OfflineSale } from '@/features/orders/offline-contract';
import type { KitchenMove } from '@/features/orders/schema';
import type { Role } from './roles';

/**
 * Who may do what in the owner app (MT-118, ADR-017): one name for each thing a job can differ in. Every action, page
 * and route asks for its name, and what has no line here is refused. `src/app/permissions.test.ts` finds the app's
 * actions, pages and routes itself, so a new one fails there until it says what it asks.
 */

/** Who asks: someone by what they are at the restaurant, or a rep inside one of their drafts (MT-35). */
export type Who = Role | 'rep';

// Written out, never "all roles": a new role gets nothing until a line gives it something.
const OWNER: readonly Role[] = ['owner'];
const MANAGERS: readonly Role[] = ['owner', 'manager'];
/** Runs the counter with the past in view. Staff is for those who had it before the jobs came, and keeps what it had. */
const MANAGERS_AND_STAFF: readonly Role[] = ['owner', 'manager', 'staff'];
const COUNTER: readonly Role[] = ['owner', 'manager', 'cashier', 'staff'];
const KITCHEN_TOO: readonly Role[] = ['owner', 'manager', 'cashier', 'kitchen', 'staff'];

/** What a rep shows an owner: the menu, promos and TVs. Nothing that takes orders, money or people. */
const withRep = (roles: readonly Role[]): readonly Who[] => [...roles, 'rep'];

export const PERMISSIONS = {
  /** Orders and Today. Everyone has it, since a page someone may not open sends them to Orders. */
  'orders.see': KITCHEN_TOO,
  /** Start, done, undo, ran out, collected, and back to Ready. */
  'orders.cook': KITCHEN_TOO,
  /** Pause and resume ordering, or one table. */
  'orders.pause': KITCHEN_TOO,
  'orders.call-number': KITCHEN_TOO,
  /** Take an order, change one nobody has paid for, and move orders to another table. */
  'orders.take': COUNTER,
  /** One order, or all that wait at a table. One that is paid also needs the next line. */
  'orders.cancel': COUNTER,
  'orders.cancel-paid': MANAGERS_AND_STAFF,
  /** Turn ordering on or off, and everything set up once: tables, links, displays, bill details, the UPI ID. */
  'orders.set-up': OWNER,

  /** Take a payment, see the amount to pay and print a slip. */
  'bills.take-payment': COUNTER,
  /** Always. The others may while the owner's switch for it is on. */
  'bills.discount': MANAGERS,
  'bills.give-back': MANAGERS_AND_STAFF,
  /** Today's bills. A bill of another day, and what a day came to, need the next two. */
  'bills.see': COUNTER,
  'bills.past': MANAGERS_AND_STAFF,
  /** What a day came to: on Today, on Bills and by "Finished today". */
  'bills.totals': MANAGERS_AND_STAFF,
  /** Who took the money, gave a discount or money back, cancelled, or took a dish off: on a bill and on an order. */
  'bills.who': MANAGERS,
  /** Start a shift, put cash in, take it out, count and end. And what one's own shift came to. */
  'shifts.run': COUNTER,
  /** Every shift, with who gave what. */
  'shifts.see-all': MANAGERS,
  /** Sales, its file, and past orders. */
  'sales.see': OWNER,

  'menu.sold-out': withRep(KITCHEN_TOO),
  /** Everything else on the menu: dishes, prices, the special, photos and adding a menu. */
  'menu.edit': withRep(MANAGERS_AND_STAFF),
  'promos.see': withRep(MANAGERS_AND_STAFF),
  'promos.change': withRep(OWNER),
  /** What's left; what was bought, wasted and counted. */
  'stock.record': KITCHEN_TOO,
  /** Ingredients, recipes, prices and costs. */
  'stock.set-up': OWNER,

  /** A device's copy for selling without internet, and sending what it sold. */
  'offline.sell': COUNTER,
  /** A sale under "Needs a look". */
  'offline.sort-out': MANAGERS,

  'tvs.see': withRep(MANAGERS_AND_STAFF),
  'tvs.change': withRep(OWNER),
  /** A TV's own link, to open on it. Not for a rep: it would still open the restaurant after the handover. They connect TVs by code. */
  'tvs.link': OWNER,
  /** What the TVs played, and its file (MT-31). */
  'tvs.plays': OWNER,
  'restaurant.see': KITCHEN_TOO,
  /** One's own PIN for the shared counter, from one's own sign-in. */
  'counter.own-pin': KITCHEN_TOO,
  /** Its details, calories on TVs, and people. */
  'restaurant.change': OWNER,
} as const satisfies Readonly<Record<string, readonly Who[]>>;

export type Permission = keyof typeof PERMISSIONS;

export const may = (who: Who, permission: Permission): boolean => Object.hasOwn(PERMISSIONS, permission) && (PERMISSIONS[permission] as readonly Who[]).includes(who);

/** Who to ask, for someone it refuses. */
export function refusalOf(permission: Permission, who?: Who): string {
  if (who === 'rep') return 'You can’t do that in a demo. The owner sets it up once it’s theirs.';
  return PERMISSIONS[permission].some((role) => role !== 'owner' && role !== 'rep') ? 'You can’t do that with your job. Ask an owner or a manager.' : 'Only an owner can do that. Ask the restaurant’s owner.';
}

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

/** What each kind of sale made without internet needs, beside `offline.sell`. */
export const SALE_NEEDS: Readonly<Record<OfflineSale['kind'], Permission>> = { order: 'orders.take', payment: 'bills.take-payment' };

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
