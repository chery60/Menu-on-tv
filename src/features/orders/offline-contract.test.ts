import { describe, expect, it } from 'vitest';
import { offlineSaleSchema } from './offline-contract';
import { ORDER_LIMITS } from './schema';

const line = { itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', paise: 12_000, quantity: 2, note: '' };
const order = { kind: 'order', secret: 'a'.repeat(43), ref: 'KTP-2', at: '2026-12-29T07:30:00.000Z', service: 'takeaway', table: null, pickupName: 'Asha', lines: [line], totalPaise: 24_000, told: true };
const payment = { kind: 'payment', key: 'k', ref: 'KTP-3', at: order.at, orders: [{ orderId: 'o1' }, { secret: order.secret }], seenTotalPaise: 24_000, discount: null, payments: [{ method: 'cash', paise: 24_000 }], told: true };
const reads = (sale: object): boolean => offlineSaleSchema.safeParse(sale).success;

describe('a sale made without internet', () => {
  it('is read as it was made', () => {
    expect(offlineSaleSchema.parse(order)).toEqual(order);
    expect(offlineSaleSchema.parse(payment)).toEqual(payment);
  });

  it('may have more lines than a guest may send, as combos split them', () => {
    const lines = Array.from({ length: ORDER_LIMITS.lines * 2 }, () => ({ ...line, quantity: 1, deal: { id: 'p1', name: 'Morning combo', menuPaise: 14_000 } }));
    expect(reads({ ...order, lines, totalPaise: lines.length * 12_000 })).toBe(true);
  });

  it('is refused when it doesn’t add up, has no table to eat at, or isn’t in our shape', () => {
    for (const change of [{ totalPaise: 24_001 }, { lines: [] }, { service: 'dine-in' }, { table: { id: 't1', name: 'Table 1' } }, { ref: 'KT-2' }, { ref: 'ktp-2' }, { ref: 'KTP-0' }, { secret: 'short' }, { at: 'yesterday' }, { lines: [{ ...line, quantity: 0.5 }], totalPaise: 6_000 }, { lines: [{ ...line, quantity: ORDER_LIMITS.perDish + 1 }], totalPaise: 12_000 * (ORDER_LIMITS.perDish + 1) }, { lines: [{ ...line, note: 'x'.repeat(ORDER_LIMITS.note + 1) }] }, { lines: [{ ...line, paise: -1 }], totalPaise: -2 }, { told: undefined }]) expect(reads({ ...order, ...change }), JSON.stringify(change)).toBe(false);
    for (const change of [{ orders: [] }, { orders: [{}] }, { payments: [{ method: 'cheque', paise: 1 }] }, { key: '' }, { kind: 'refund' }]) expect(reads({ ...payment, ...change }), JSON.stringify(change)).toBe(false);
  });
});
