import type { GuestDish, GuestMenu, GuestOrder, GuestOrderLine } from '../../contract';

/** Sample replies for this folder's tests. */

export const dish = (changes: Partial<GuestDish> & Pick<GuestDish, 'id' | 'name'>): GuestDish => ({
  nameHi: '',
  description: '',
  prices: [{ size: '', paise: 8000 }],
  diet: 'veg',
  badges: [],
  photo: null,
  emoji: '🍽️',
  soldOut: false,
  kcal: null,
  serving: '',
  allergens: [],
  ...changes,
});

export const menu = (dishes: readonly GuestDish[], changes: Partial<GuestMenu> = {}): GuestMenu => ({
  restaurant: 'Masala Mornings',
  source: 'reception',
  table: null,
  tables: [],
  services: ['takeaway', 'dine-in'],
  ordering: { open: true },
  payFirst: false,
  specialId: null,
  fssai: false,
  categories: [{ id: 'c1', name: 'Dosas', nameHi: '', dishes }],
  deals: [],
  businessDay: '2026-12-29',
  ...changes,
});

export const orderLine = (changes: Partial<GuestOrderLine> = {}): GuestOrderLine => ({ name: 'Masala dosa', nameHi: '', size: '', quantity: 1, paise: 8000, note: '', state: 'waiting', ...changes });

export const order = (changes: Partial<GuestOrder> = {}): GuestOrder => ({
  version: '1',
  restaurant: 'Masala Mornings',
  number: 42,
  service: 'takeaway',
  table: null,
  pickupName: '',
  state: 'placed',
  awaitingPayment: false,
  paid: false,
  refundDue: false,
  reason: null,
  lines: [orderLine()],
  totalPaise: 8000,
  ahead: 0,
  canCancel: true,
  placedAt: '2026-12-29T07:00:00.000Z',
  readyAt: null,
  pushKey: null,
  ...changes,
});
