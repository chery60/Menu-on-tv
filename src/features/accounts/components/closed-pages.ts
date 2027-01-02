import { PERMISSIONS, type Permission } from '../permissions';

/** A page not everyone can open, as its title names it, and what it asks (MT-118). `closed-pages.test.ts` holds each line against the page itself. */
export interface ClosedPage {
  readonly name: string;
  readonly needs: Permission;
}

/** The longest address first: what is under one page isn't that page. */
const PAGES: readonly (readonly [string, ClosedPage])[] = [
  ['/studio/orders/setup', { name: 'Orders setup', needs: 'orders.set-up' }],
  ['/studio/orders/print', { name: 'QR cards', needs: 'orders.set-up' }],
  ['/studio/orders/past', { name: 'Past orders', needs: 'sales.see' }],
  ['/studio/orders/new', { name: 'New order', needs: 'orders.take' }],
  ['/studio/bills/shifts', { name: 'Shifts', needs: 'shifts.run' }],
  ['/studio/bills', { name: 'Bills', needs: 'bills.see' }],
  ['/studio/sales', { name: 'Sales', needs: 'sales.see' }],
  ['/studio/tvs/plays', { name: 'what the TVs played', needs: 'tvs.plays' }],
  ['/studio/tvs', { name: 'TVs', needs: 'tvs.see' }],
  ['/studio/menu', { name: 'the menu', needs: 'menu.edit' }],
  ['/studio/promos', { name: 'Promos', needs: 'promos.see' }],
];

/** The page at this address, or null for one everyone can open. */
export function closedPage(path: string): ClosedPage | null {
  const [address] = path.split(/[?#]/);
  return PAGES.find(([start]) => address === start || address.startsWith(`${start}/`))?.[1] ?? null;
}

export const openedBy = (needs: Permission): 'owner' | 'manager' | 'counter' => {
  const roles = PERMISSIONS[needs] as readonly string[];
  return roles.includes('cashier') ? 'counter' : roles.includes('manager') ? 'manager' : 'owner';
};
