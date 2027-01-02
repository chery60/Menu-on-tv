import { describe, expect, it } from 'vitest';
import type { OrderRow } from '../../setup-contract';
import { groupOrders, isOwed, rightNow, stateText, unpaidTabs } from './order-groups';

const row = (number: number, more: Partial<OrderRow> = {}): OrderRow => ({
  orderId: `o${number}`,
  number,
  source: 'table',
  service: 'dine-in',
  table: 'Table 4',
  tableId: 't4',
  pickupName: '',
  state: 'placed',
  awaitingPayment: false,
  paid: false,
  refundDue: false,
  test: false,
  reason: null,
  placedAt: '2026-12-29T07:00:00.000Z',
  totalPaise: 24_000,
  canReopen: false,
  dishes: [{ text: '1 × Masala dosa', note: '', unavailable: false }],
  ...more,
});

describe('the counter’s list', () => {
  it('puts what the counter must act on first, and shows each order once', () => {
    const groups = groupOrders({
      open: [row(1, { state: 'preparing' }), row(2, { awaitingPayment: true }), row(3, { state: 'ready' }), row(4, { state: 'ready', paid: true, refundDue: true })],
      done: [row(5, { state: 'cancelled', paid: true, refundDue: true }), row(6, { state: 'completed' })],
    });
    expect(groups.map((group) => [group.id, group.orders.map((order) => order.number)])).toEqual([
      ['refund', [4, 5]],
      ['ready', [3]],
      ['unpaid', [2]],
      ['kitchen', [1]],
    ]);
  });

  it('counts for Today what needs someone now, a table once however many rounds it had', () => {
    const open = [row(1, { state: 'preparing' }), row(2, { state: 'ready' }), row(3, { tableId: null, table: null, service: 'takeaway', totalPaise: 5_000 }), row(4, { test: true })];
    const done = [row(5, { state: 'cancelled', paid: true, refundDue: true }), row(6, { state: 'completed', paid: true })];
    expect(rightNow({ open, done })).toEqual({ kitchen: 3, ready: 1, toPay: 2, toPayPaise: 53_000, refunds: 1 });
    expect(rightNow({ open: [], done: [] })).toEqual({ kitchen: 0, ready: 0, toPay: 0, toPayPaise: 0, refunds: 0 });
  });

  it('knows a served order is still owed, but never a test or a cancelled one', () => {
    expect(isOwed(row(1, { state: 'completed' }))).toBe(true);
    expect(isOwed(row(1, { state: 'completed', paid: true }))).toBe(false);
    expect(isOwed(row(1, { state: 'completed', test: true }))).toBe(false);
    expect(isOwed(row(1, { state: 'cancelled' }))).toBe(false);
  });

  it('says how an order ended in the counter’s words', () => {
    expect(stateText(row(1, { state: 'completed', service: 'takeaway' }))).toBe('Collected');
    expect(stateText(row(1, { state: 'completed' }))).toBe('Served');
    expect(stateText(row(1, { awaitingPayment: true }))).toBe('Waiting for payment');
  });
});

it('puts a table’s unpaid rounds together, the served one too, and takeaway orders on their own', () => {
  const open = [row(3), row(4, { table: null, tableId: null, service: 'takeaway' }), row(5, { paid: true }), row(6, { test: true })];
  const done = [row(1, { state: 'completed' }), row(2, { state: 'cancelled' })];
  expect(unpaidTabs({ open, done }).map((tab) => [tab.title, tab.orders.map((order) => order.number).sort()])).toEqual([['Table 4', [1, 3]], ['Order 4', [4]]]);
});
