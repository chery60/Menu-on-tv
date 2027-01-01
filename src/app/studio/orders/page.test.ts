import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { CallNumber } from '@/features/pickup/components/call-number';
import { LiveOrders } from '@/features/orders/components/studio/live-orders';
import OrdersPage from './page';

const state = vi.hoisted(() => ({ mode: 'on', role: 'owner', open: [] as object[], done: [] as object[] }));
const UNPAID = { orderId: 'o12', totalPaise: 4000, paid: false };
vi.mock('server-only', () => ({}));
// Only handed on here, never called.
vi.mock('./actions', () => Object.fromEntries(['billSlip', 'cancelWaiting', 'moveOrder', 'moveToTable', 'pairDevice', 'sendTestOrder', 'setOrderingMode', 'takePayment', 'turnOnOrdering', 'useThisDevice'].map((name) => [`${name}Action`, vi.fn()])));
vi.mock('../pickup/actions', () => ({ callNumberAction: vi.fn(), collectNumberAction: vi.fn() }));
vi.mock('@/lib/origin', () => ({ requestOrigin: async () => 'https://example.test' }));
vi.mock('@/features/accounts/session', () => ({ requireRestaurant: async () => ({ restaurant: { id: 'r1', outlets: [{ timeZone: 'Asia/Kolkata' }] }, role: state.role }) }));
vi.mock('@/features/screens/repository', () => ({ getScreensRepository: () => ({ listScreens: async () => [{ readyNumbers: true, links: [{ lastSeenAt: new Date().toISOString() }] }] }) }));
vi.mock('@/features/pickup/desk', () => ({ loadPickupDesk: async () => ({ screens: [], showing: [{ number: 12, readyAt: 0, orderId: 'o12' }] }) }));
vi.mock('@/features/orders/studio', () => ({
  loadOrderingSetup: async () => ({ mode: state.mode, tables: [], devices: [], reception: { paused: false }, hasMenu: true }),
  loadOrdersToday: async () => ({ open: state.open, done: state.done }),
}));

/** The first element of `type` in a tree the server has not drawn yet. */
function find(node: ReactNode, type: unknown): ReactElement<Record<string, unknown>> | undefined {
  if (Array.isArray(node)) return node.map((child) => find(child, type)).find(Boolean);
  if (!isValidElement<Record<string, unknown>>(node)) return undefined;
  return node.type === type ? node : Object.values(node.props).map((value) => find(value as ReactNode, type)).find(Boolean);
}

async function page(mode: string, role = 'owner', orders: { open?: object[]; done?: object[] } = { open: [UNPAID, { orderId: 'o13', totalPaise: 9000, paid: true }] }) {
  Object.assign(state, { mode, role, open: [], done: [], ...orders });
  const props = { params: Promise.resolve({}), searchParams: Promise.resolve({}) };
  const named = (node: ReactNode): ReactElement | undefined =>
    Array.isArray(node) ? node.map(named).find(Boolean) : !isValidElement<{ children?: ReactNode }>(node) ? undefined : typeof node.type === 'function' && node.type.name === 'OrdersContent' ? node : named(node.props.children);
  const content = named(OrdersPage(props))!;
  const drawn = await (content.type as (props: unknown) => Promise<ReactNode>)(content.props);
  return { call: find(drawn, CallNumber)!.props, hasOrders: find(drawn, LiveOrders) !== undefined };
}

it.each(['on', 'off'])('tells Call a number what a ready order still owes, with ordering %s', async (mode) => {
  expect((await page(mode)).call.owed).toEqual({ o12: 4000 });
});

it('makes it the page’s one action only for staff with ordering off: an owner has Turn on ordering', async () => {
  expect((await page('off', 'staff', {})).call.isMain).toBe(true);
  expect((await page('off', 'owner', {})).call.isMain).toBe(false);
  expect((await page('on', 'staff', {})).call.isMain).toBe(false);
  expect((await page('off', 'staff')).call.isMain).toBe(false);
});

it('keeps today’s orders with ordering off, finished ones too: Undo and the bill would go with the last one', async () => {
  const served = { ...UNPAID, paid: true, state: 'completed' };
  for (const role of ['owner', 'staff']) {
    expect((await page('off', role)).hasOrders).toBe(true);
    expect((await page('off', role, { done: [served] })).hasOrders).toBe(true);
    expect((await page('off', role, {})).hasOrders).toBe(false);
  }
});
