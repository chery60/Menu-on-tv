import type { Menu, MenuItemData } from '@/features/menu/schema';
import { NO_DETAILS } from './bill';
import { applyMove } from './lifecycle';
import type { Order, OrderLine, OrderMove } from './schema';
import { newOrdering, type Device, type Ordering } from './settings';
import { giveBack, settle } from './settle';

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

/** An order after staff took its whole amount in cash, as a bill leaves it. */
export function payFor(paid: Order, amountPaise: number, now: Date): Order {
  const request = { key: 'pay', orderIds: [paid.id], leftOutIds: [], seenTotalPaise: amountPaise, discount: null, payments: [{ method: 'cash' as const, paise: amountPaise }] };
  return settle(request, [paid], { billId: 'b1', restaurantId: paid.restaurantId, restaurant: { ...NO_DETAILS, name: 'Chai Point' }, businessDay: paid.businessDay, now }).orders[0];
}

export const refundFor = (owing: Order, amountPaise: number, now: Date): Order => giveBack(owing, { key: 'back', method: 'cash', amountPaise }, { refundId: 'p2', businessDay: owing.businessDay, now }).order;

/** Any tap, as the server handles it: money through a bill, the rest through the order's own rules. */
export type AnyMove = OrderMove | { readonly type: 'paid'; readonly orderId: string; readonly amountPaise: number } | { readonly type: 'refunded'; readonly orderId: string; readonly amountPaise: number };
export function play(current: Order, move: AnyMove, now: Date): Order {
  if (move.type === 'paid') return payFor(current, move.amountPaise, now);
  if (move.type === 'refunded') return refundFor(current, move.amountPaise, now);
  return applyMove(current, move, now);
}
