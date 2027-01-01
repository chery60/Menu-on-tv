import type { Permission } from './permissions';
import type { Role } from './roles';

/** For tests: the PRD's table (MT-118), written out from the PRD and not from the code: O owner, M manager, C cashier, K kitchen, S staff. */
export const PRD_TABLE: Readonly<Record<Permission, string>> = {
  'orders.see': 'O M C K S',
  'orders.cook': 'O M C K S',
  'orders.pause': 'O M C K S',
  'orders.call-number': 'O M C K S',
  'orders.take': 'O M C S',
  'orders.cancel': 'O M C S',
  'orders.cancel-paid': 'O M S',
  'orders.set-up': 'O',
  'bills.take-payment': 'O M C S',
  'bills.discount': 'O M',
  'bills.give-back': 'O M S',
  'bills.see': 'O M C S',
  'bills.past': 'O M S',
  'bills.totals': 'O M S',
  'bills.who': 'O M',
  'shifts.run': 'O M C S',
  'shifts.see-all': 'O M',
  'sales.see': 'O',
  'menu.sold-out': 'O M C K S',
  'menu.edit': 'O M S',
  'promos.see': 'O M S',
  'promos.change': 'O',
  'stock.record': 'O M C K S',
  'stock.set-up': 'O',
  'offline.sell': 'O M C S',
  'offline.sort-out': 'O M',
  'tvs.see': 'O M S',
  'tvs.change': 'O',
  'tvs.link': 'O',
  'tvs.plays': 'O',
  'restaurant.see': 'O M C K S',
  'counter.own-pin': 'O M C K S',
  'restaurant.change': 'O',
};
export const LETTERS: Readonly<Record<Role, string>> = { owner: 'O', manager: 'M', cashier: 'C', kitchen: 'K', staff: 'S' };

export const EVERY_ROLE = Object.keys(LETTERS) as readonly Role[];
export const byPrd = (role: Role, permission: Permission): boolean => PRD_TABLE[permission].split(' ').includes(LETTERS[role]);
