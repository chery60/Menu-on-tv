// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CounterMenu, CounterOrder as OpenOrder } from '../../counter-contract';
import { CounterOrder } from './counter-order';
import { saySaved, useSaved } from '../studio/saved-order';
import { addedLine } from './order-panel';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  window.scrollTo = () => undefined;
  sessionStorage.clear();
  // There is internet; only the order's own answer gets lost.
  vi.stubGlobal('fetch', vi.fn(async () => new Response()));
});
afterEach(cleanup);

const dish = (id: string, name: string, paise: number) => ({ id, name, nameHi: '', diet: 'veg', description: '', soldOut: false, prices: [{ size: '', paise }], badges: [] });
const menu = { categories: [{ id: 'all', name: 'All day', nameHi: '', dishes: [dish('dosa', 'Masala dosa', 12_000), dish('chai', 'Chai', 3_000)] }], deals: [], payFirst: false, tables: [], warning: null } as unknown as CounterMenu;
const open: OpenOrder = { orderId: 'o1', number: 4, service: 'takeaway', table: null, pickupName: '', lines: [{ id: 'o1:1', itemId: 'idli', name: 'Idli', size: '', quantity: 1, paise: 6_000, note: '', state: 'waiting', deal: undefined }] };
const sent = { orderId: 'o1', number: 4, totalPaise: 12_000, table: null };
const tap = (name: string | RegExp): boolean => fireEvent.click(screen.getAllByRole('button', { name })[0]);
/** The buttons are back once the answer is in. */
const lost = async (): Promise<void> => {
  await screen.findAllByText(/didn’t reach us/);
  await waitFor(() => expect(document.querySelector('[inert]')).toBeNull());
};
const show = (action: () => Promise<object>, order: OpenOrder | null = null) =>
  render(createElement(CounterOrder, { menu, order, actions: { placeCounterOrderAction: action, changeOrderAction: action } as never }));

it('says so when an earlier try went through without what was changed after it, even when taking payment next', async () => {
  const place = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ status: 'ok', sent: { ...sent, again: true } });
  show(place);
  tap(/Veg ?Masala dosa/);
  tap('Send to kitchen');
  await lost();
  tap(/Veg ?Chai/);
  tap('Send and take payment');
  await screen.findByText(/Your first try had gone through/);
  expect(router.push).not.toHaveBeenCalled();
});

it('takes the same order sent again as sent', async () => {
  const place = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ status: 'ok', sent: { ...sent, again: true } });
  show(place);
  tap(/Veg ?Masala dosa/);
  tap('Send to kitchen');
  await lost();
  tap('Send to kitchen');
  await screen.findByText(/is with the kitchen/);
  expect(screen.queryByText(/Your first try/)).toBeNull();
  expect(place.mock.calls[1]).toEqual(place.mock.calls[0]);
});

it('stays on an order whose earlier change went through instead', async () => {
  const change = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ status: 'ok', sent: { ...sent, again: true } });
  show(change, open);
  tap(/Veg ?Chai/);
  tap('Save the order');
  await lost();
  tap(/Veg ?Masala dosa/);
  tap('Save the order');
  await screen.findByText(/add what’s missing/);
  expect(router.push).not.toHaveBeenCalled();
  expect(router.refresh).toHaveBeenCalled();
});

it('lets go of a dish marked to take off once the kitchen has started it', async () => {
  const change = vi.fn().mockResolvedValue({ status: 'ok', sent: { ...sent, again: false } });
  const { rerender } = show(change, open);
  tap('Take off Idli');
  rerender(createElement(CounterOrder, { menu, order: { ...open, lines: [{ ...open.lines[0], state: 'cooking' }] }, actions: { placeCounterOrderAction: change, changeOrderAction: change } as never }));
  tap(/Veg ?Chai/);
  tap('Save the order');
  saySaved(null);
  const orders = renderHook(useSaved);
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/studio/orders'));
  expect(orders.result.current).toEqual({ number: 4, totalPaise: 12_000 });
  expect(change).toHaveBeenCalledWith(expect.objectContaining({ remove: [], seenTotalPaise: 9_000 }));
});

it('says nothing is missing when what came before was refused, not lost', async () => {
  const place = vi
    .fn()
    .mockResolvedValueOnce({ status: 'error', message: 'Chai has sold out.' })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ status: 'ok', sent: { ...sent, again: true } });
  show(place);
  tap(/Veg ?Chai/);
  tap('Send to kitchen');
  await screen.findAllByText('Chai has sold out.');
  await waitFor(() => expect(document.querySelector('[inert]')).toBeNull());
  tap(/Veg ?Masala dosa/);
  tap('Send to kitchen');
  await lost();
  tap('Send to kitchen');
  await screen.findByText(/is with the kitchen/);
  expect(screen.queryByText(/Your first try/)).toBeNull();
});

it('knows which dish was just added, so it can be brought into view', () => {
  const line = (itemId: string, quantity = 1, note = '') => ({ itemId, name: itemId, size: '', quantity, note });
  expect(addedLine([], [line('dosa')])).toBe(0);
  expect(addedLine([line('dosa'), line('chai')], [line('dosa'), line('chai'), line('idli')])).toBe(2);
  expect(addedLine([line('dosa'), line('chai')], [line('dosa', 2), line('chai')])).toBe(0);
  expect(addedLine([line('dosa'), line('chai', 2)], [line('dosa'), line('chai')])).toBe(-1);
  expect(addedLine([line('dosa')], [])).toBe(-1);
});

const dishes = () => screen.queryAllByRole('button', { name: /^(Remove|One less) / });

it('clears a one-dish order at once, and asks before clearing a longer one', () => {
  show(vi.fn());
  expect(screen.queryByRole('button', { name: 'Clear this order' })).toBeNull();
  tap(/Veg ?Chai/);
  tap('Clear this order');
  expect(dishes()).toHaveLength(0);
  tap(/Veg ?Chai/);
  tap(/Veg ?Masala dosa/);
  tap('Clear this order');
  expect(screen.getByText('Take all 2 dishes off?')).toBeTruthy();
  tap('Keep them');
  expect(dishes()).toHaveLength(2);
  tap('Clear this order');
  tap('Clear it');
  expect(dishes()).toHaveLength(0);
});

it('asks first when the kitchen may already have it, then starts the next guest’s order afresh', async () => {
  const place = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ status: 'ok', sent: { ...sent, again: false } });
  show(place);
  tap(/Veg ?Chai/);
  tap('Send to kitchen');
  await lost();
  tap('Clear this order');
  expect(screen.getByText(/The kitchen may already have this order/)).toBeTruthy();
  tap('Clear it');
  tap(/Veg ?Chai/);
  expect(screen.queryByText(/didn’t reach us/)).toBeNull();
  tap('Send to kitchen');
  await screen.findByText(/is with the kitchen/);
  expect(place.mock.calls[1][0].secret).not.toBe(place.mock.calls[0][0].secret);
});

it('offers no clearing on an order the kitchen has', () => {
  show(vi.fn(), open);
  tap(/Veg ?Chai/);
  expect(screen.queryByRole('button', { name: 'Clear this order' })).toBeNull();
});
