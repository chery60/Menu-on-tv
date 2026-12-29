import type { Menu, MenuItemData } from '@/features/menu/schema';
import type { Order, OrderLine } from './schema';
import { newOrdering, type Device, type Ordering } from './settings';

/** Orders, menus and settings for the ordering tests. 1:00 pm in Bengaluru on 29 December 2026. */

export const NOW = new Date('2026-12-29T07:30:00.000Z');
export const later = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);

export function line(change: Partial<OrderLine> = {}): OrderLine {
  return { id: 'o1:1', itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', paise: 12_000, quantity: 1, note: '', state: 'waiting', startedAt: null, doneAt: null, ...change };
}

export function order(change: Partial<Order> = {}): Order {
  const lines = change.lines ?? [line()];
  const placedAt = change.placedAt ?? NOW.toISOString();
  return {
    id: 'o1',
    restaurantId: 'r1',
    source: 'table',
    sourceId: 't1',
    service: 'dine-in',
    table: { id: 't1', name: 'Table 1' },
    businessDay: '2026-12-29',
    number: 1,
    pickupName: '',
    lines,
    totalPaise: lines.reduce((sum, entry) => sum + entry.paise * entry.quantity, 0),
    state: 'placed',
    reason: null,
    payFirst: false,
    paidAt: null,
    refundedAt: null,
    test: false,
    placedAt,
    queuedAt: placedAt,
    readyAt: null,
    endedAt: null,
    updatedAt: placedAt,
    ...change,
  };
}

export function dish(id: string, change: Partial<MenuItemData> = {}): MenuItemData {
  return { id, name: id, nameHi: '', description: '', prices: [{ label: '', paise: 10_000 }], diet: 'veg', badges: [], kcal: null, serving: '', allergens: [], photo: null, emoji: '', soldOutOn: null, hidden: false, ...change };
}

export const menuOf = (...categories: Menu['categories']): Menu => ({ updatedAt: NOW.toISOString(), categories });

export function mintIds() {
  let next = 0;
  return { id: () => `id-${(next += 1)}`, link: () => `link-${String((next += 1)).padStart(20, '0')}` };
}

export const display = (id: string, stationIds: string[] | null = null): Device => ({ id, kind: 'kitchen', name: id, stationIds, tokenHash: 'a'.repeat(64), createdAt: NOW.toISOString() });

/** Kitchen (everything else), Grill (tandoor) and Drinks (drinks), switched on. */
export function kitchenOf(change: Partial<Ordering> = {}): Ordering {
  return {
    ...newOrdering(mintIds()),
    mode: 'on',
    stations: [
      { id: 'kitchen', name: 'Kitchen', categoryIds: [] },
      { id: 'grill', name: 'Grill', categoryIds: ['tandoor'] },
      { id: 'drinks', name: 'Drinks', categoryIds: ['drinks'] },
    ],
    ...change,
  };
}
