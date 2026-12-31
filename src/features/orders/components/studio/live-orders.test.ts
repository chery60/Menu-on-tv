// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { OrderRow, OrdersToday } from '../../setup-contract';
import { LiveOrders } from './live-orders';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const NOW = '2026-12-29T07:00:00.000Z';
const row = (number: number, more: Partial<OrderRow> = {}): OrderRow => ({
  orderId: `o${number}`,
  number,
  source: 'counter',
  service: 'takeaway',
  table: null,
  tableId: null,
  pickupName: '',
  state: 'ready',
  awaitingPayment: false,
  paid: false,
  refundDue: false,
  test: false,
  reason: null,
  placedAt: NOW,
  totalPaise: 4_500,
  canReopen: false,
  dishes: [{ text: '1 × Filter coffee', note: '', unavailable: false }],
  ...more,
});
const atTable = { service: 'dine-in', table: 'Table 4', tableId: 't4', source: 'table' } as const;
const today = (open: readonly OrderRow[], done: readonly OrderRow[] = []): OrdersToday => ({ open, done, completedCount: done.length, completedPaise: 0, waiting: open.length });
const move = vi.fn(async () => ({ status: 'ok' as const }));
const view = (orders: OrdersToday) => createElement(LiveOrders, { orders, now: Date.parse(NOW), move, take: vi.fn(), loadSlip: vi.fn(), canDiscount: true, payFor: null });

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it('puts refunds and food to hand over above the tables to pay, and the rest below', () => {
  render(view(today([row(1, { ...atTable, state: 'preparing' }), row(2), row(3, { awaitingPayment: true, state: 'placed' }), row(4, { paid: true, refundDue: true })])));
  expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent?.replace(/ \d+$/, ''))).toEqual(['Refund to give', 'Ready to hand over', 'Tables to pay', 'Waiting for payment', 'In the kitchen']);
});
