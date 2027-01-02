import { describe, expect, it } from 'vitest';
import { billSchema, discountPaise, NO_DETAILS, shareOut, takingsOf } from './bill';
import { refundPaise } from './lifecycle';
import type { Order } from './schema';
import { billLines, payRequestSchema, settle, type PayRequest, type Settlement } from './settle';
import { later, line, NOW, order, play } from './test-fixtures';

const dosa = order();
const chai = order({ id: 'o2', number: 2, lines: [line({ id: 'o2:1', name: 'Chai', paise: 3_000, quantity: 2, note: 'no sugar' })], pickupName: 'Asha' });
const table = [dosa, chai];
const ask = (change: Partial<PayRequest> = {}): PayRequest => ({ key: 'k', orderIds: ['o1', 'o2'], leftOutIds: [], seenTotalPaise: 18_000, discount: null, payments: [{ method: 'cash', paise: 18_000 }], ...change });
const pay = (request: PayRequest, held: readonly Order[] = table): Settlement => settle(request, held, { billId: 'b1', restaurantId: 'r1', restaurant: { ...NO_DETAILS, name: 'Chai Point' }, businessDay: '2026-12-29', now: later(30) });

describe('one bill for a table', () => {
  it('adds up its rounds, a served one too, and pays them together', () => {
    const served = { ...dosa, state: 'completed' as const, endedAt: later(20).toISOString() };
    const { bill, payments, orders } = pay(ask({ payments: [{ method: 'cash', paise: 8_000 }, { method: 'upi', paise: 10_000 }] }), [served, chai]);
    expect(bill).toMatchObject({ table: 'Table 1', orderNumbers: [1, 2], subtotalPaise: 18_000, discount: null, totalPaise: 18_000 });
    expect(bill.lines.reduce((sum, entry) => sum + entry.paise * entry.quantity, 0)).toBe(18_000);
    expect(payments.map(({ method, paise }) => [method, paise])).toEqual([['cash', 8_000], ['upi', 10_000]]);
    expect(orders.map((entry) => [entry.paidAt, entry.payment?.paidPaise])).toEqual([[later(30).toISOString(), 12_000], [later(30).toISOString(), 6_000]]);
  });

  it('puts the same dish at the same price on one line, leaves out what ran out, and keeps no name or note', () => {
    const more = order({ id: 'o3', number: 3, lines: [line({ id: 'o3:1' }), line({ id: 'o3:2', name: 'Vada', state: 'unavailable' }), line({ id: 'o3:3', paise: 9_800, deal: { id: 'c', name: 'Combo', menuPaise: 12_000 } })], totalPaise: 21_800 });
    const { bill } = pay(ask({ orderIds: ['o1', 'o2', 'o3'], seenTotalPaise: 39_800, payments: [{ method: 'card', paise: 39_800 }] }), [...table, more]);
    expect(bill.lines.map((entry) => [entry.name, entry.quantity, entry.paise])).toEqual([['Masala dosa', 2, 12_000], ['Chai', 2, 3_000], ['Masala dosa', 1, 9_800]]);
    expect(JSON.stringify(bill)).not.toMatch(/sugar|Asha/);
  });

  it('takes nothing when anything differs from what staff saw', () => {
    expect(() => pay(ask({ seenTotalPaise: 17_000 }))).toThrow('The total is now ₹180');
    expect(() => pay(ask({ payments: [{ method: 'cash', paise: 9_000 }, { method: 'upi', paise: 8_000 }] }))).toThrow('come to ₹170, and the total is ₹180');
    expect(() => pay(ask({ orderIds: ['o1'], seenTotalPaise: 12_000, payments: [{ method: 'cash', paise: 12_000 }] }))).toThrow('has another order, 2');
    expect(pay(ask({ orderIds: ['o1'], leftOutIds: ['o2'], seenTotalPaise: 12_000, payments: [{ method: 'cash', paise: 12_000 }] })).orders).toHaveLength(1);
    expect(() => pay(ask({ orderIds: ['o1', 'gone'] }))).toThrow();
    expect(() => pay(ask(), [{ ...dosa, paidAt: NOW.toISOString() }, chai])).toThrow('Order 1 is already paid');
    expect(() => pay(ask(), [{ ...dosa, state: 'cancelled' }, chai])).toThrow('cancelled');
    expect(() => pay(ask(), [{ ...dosa, test: true }, chai])).toThrow('test order');
    expect(() => pay(ask(), [dosa, { ...chai, table: { id: 't2', name: 'Table 2' } }])).toThrow('at one table');
  });
});

describe('what a bill keeps for the sales report', () => {
  const chaiAt = (id: string, change: Partial<Order['lines'][number]>) => line({ id, name: 'Chai', paise: 3_000, ...change });
  const hot = order({ lines: [chaiAt('o1:1', { itemId: 'chai', categoryId: 'hot', categoryName: 'Hot drinks' }), chaiAt('o1:2', { itemId: 'chai', categoryId: 'hot', categoryName: 'Hot drinks', note: 'no sugar' })] });
  const cold = order({ id: 'o2', number: 2, source: 'counter', sourceId: 'counter', lines: [chaiAt('o2:1', { itemId: 'iced', categoryId: 'cold', categoryName: 'Cold drinks' }), line({ id: 'o2:2' })] });
  const orders = [hot, cold];
  const { bill } = pay(ask({ seenTotalPaise: 21_000, discount: { kind: 'amount', value: 2_100, reason: 'Regular' }, payments: [{ method: 'cash', paise: 18_900 }] }), orders);

  it('which dish and category each line was, with two dishes of one name kept apart', () => {
    expect(bill.lines.map((entry) => [entry.itemId, entry.categoryId, entry.categoryName, entry.quantity])).toEqual([['chai', 'hot', 'Hot drinks', 2], ['iced', 'cold', 'Cold drinks', 1], ['dosa', 'mains', undefined, 1]]);
  });

  it('where each order came from, and what was paid for it', () => {
    expect(bill.orders).toEqual([{ number: 1, source: 'table', placedAt: hot.placedAt, paidPaise: 5_400 }, { number: 2, source: 'counter', placedAt: cold.placedAt, paidPaise: 13_500 }]);
  });

  it('and the guest reads the same dishes as before it kept any of that', () => {
    expect(billLines(bill.lines)).toEqual([{ name: 'Chai', size: '', quantity: 3, paise: 3_000 }, { name: 'Masala dosa', size: '', quantity: 1, paise: 12_000 }]);
    expect(billLines(bill.lines)).toEqual(billLines(orders.flatMap((entry) => entry.lines)));
  });

  it('while a bill from before then still opens', () => {
    const old = { id: 'b0', restaurantId: 'r1', number: 1, businessDay: '2026-12-29', createdAt: NOW.toISOString(), restaurant: { ...NO_DETAILS, name: 'Chai Point' }, table: null, orderNumbers: [1], lines: [{ name: 'Chai', size: '', quantity: 1, paise: 3_000 }], subtotalPaise: 3_000, discount: null, totalPaise: 3_000 };
    expect(billSchema.parse(old)).toEqual(old);
  });
});

describe('a discount', () => {
  it('comes to whole rupees, is never more than the bill, and can cover all of it', () => {
    expect(discountPaise({ kind: 'percent', value: 10, reason: 'x' }, 12_500)).toBe(1_300);
    expect(discountPaise({ kind: 'percent', value: 10, reason: 'x' }, 12_550)).toBe(1_255);
    expect(discountPaise({ kind: 'amount', value: 50_000, reason: 'x' }, 12_500)).toBe(12_500);
    const free = pay(ask({ discount: { kind: 'percent', value: 100, reason: 'Staff meal' }, payments: [] }));
    expect([free.bill.totalPaise, free.payments]).toEqual([0, []]);
    expect(refundPaise(play(free.orders[0], { type: 'cancel', orderId: 'o1', reason: 'x' }, later(31)))).toBe(0);
  });

  it('is shared out to the paise, so a refund is what the guest really paid', () => {
    expect(shareOut(100, [1, 1, 1])).toEqual([33, 34, 33]);
    expect(shareOut(0, [0, 0])).toEqual([0, 0]);
    const two = order({ lines: [line(), line({ id: 'o1:2', itemId: 'chai', name: 'Chai', paise: 3_000 })], totalPaise: 15_000 });
    const [paid] = pay(ask({ orderIds: ['o1'], seenTotalPaise: 15_000, discount: { kind: 'percent', value: 10, reason: 'Regular' }, payments: [{ method: 'upi', paise: 13_500 }] }), [two]).orders;
    const dropped = play(paid, { type: 'unavailable', lineId: 'o1:1' }, later(31));
    expect(refundPaise(dropped)).toBe(10_800);
    const back = play(dropped, { type: 'refunded', orderId: 'o1', amountPaise: 10_800 }, later(32));
    expect(refundPaise(play(back, { type: 'cancel', orderId: 'o1', reason: 'x' }, later(33)))).toBe(2_700);
  });
});

it('adds the day up by how the money moved', () => {
  expect(takingsOf([{ kind: 'payment', method: 'cash', paise: 500 }, { kind: 'payment', method: 'upi', paise: 300 }, { kind: 'refund', method: 'cash', paise: 100 }])).toEqual({ byMethod: { cash: 400, upi: 300, card: 0 }, takenPaise: 800, refundedPaise: 100, keptPaise: 700 });
});

it('refuses a payment that makes no sense before looking at the orders', () => {
  for (const bad of [{ orderIds: [] }, { payments: [{ method: 'cheque', paise: 1 }] }, { payments: [{ method: 'cash', paise: -5 }] }, { payments: [{ method: 'cash', paise: 1.5 }] }, { discount: { kind: 'percent', value: 101, reason: 'x' } }, { discount: { kind: 'amount', value: 100, reason: ' ' } }]) expect(payRequestSchema.safeParse({ ...ask(), ...bad }).success).toBe(false);
});
