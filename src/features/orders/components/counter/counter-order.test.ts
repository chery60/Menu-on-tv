// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CounterMenu, CounterOrder as OpenOrder } from '../../counter-contract';
import { readDraft } from '../../offline';
import { CounterOrder } from './counter-order';
import { saySaved, useSaved } from '../studio/saved-order';
import { addedLine } from './order-panel';
import { sayTyped } from './typed-before';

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
  sayTyped(null);
  // There is internet; only the order's own answer gets lost.
  vi.stubGlobal('fetch', vi.fn(async () => new Response()));
});
afterEach(cleanup);

const dish = (id: string, name: string, paise: number) => ({ id, name, nameHi: '', diet: 'veg', description: '', soldOut: false, prices: [{ size: '', paise }], badges: [] });
const menu = { categories: [{ id: 'all', name: 'All day', nameHi: '', dishes: [dish('dosa', 'Masala dosa', 12_000), dish('chai', 'Chai', 3_000)] }], deals: [], payFirst: false, tables: [], warning: null } as unknown as CounterMenu;
const open: OpenOrder = { orderId: 'o1', number: 4, service: 'takeaway', table: null, pickupName: '', lines: [{ id: 'o1:1', itemId: 'idli', name: 'Idli', size: '', quantity: 1, paise: 6_000, note: '', state: 'waiting', deal: undefined }] };
const sent = { orderId: 'o1', number: 4, totalPaise: 12_000, table: null };
const tap = (name: string | RegExp): boolean => fireEvent.click(screen.getAllByRole('button', { name })[0]);
const LOCKED = 'This order may already be with the kitchen. Send it again first, then change it in Orders.';
const lost = async (): Promise<void> => {
  await screen.findAllByText(LOCKED);
  await answered();
};
const show = (action: () => Promise<object>, order: OpenOrder | null = null) =>
  render(createElement(CounterOrder, { menu, order, actions: { placeCounterOrderAction: action, changeOrderAction: action } as never }));

const SIGNED_OUT = { status: 'error', message: 'You’ve been signed out. Sign in again, then try again.' };
const buttons = (name: string | RegExp): readonly HTMLElement[] => screen.queryAllByRole('button', { name });
/** The buttons are back once the answer is in. */
const answered = (): Promise<void> => waitFor(() => expect(document.querySelector('[aria-label="This order"] .animate-spin')).toBeNull());

describe('a new order that may have been sent', () => {
  const again = { status: 'ok', sent: { ...sent, again: true } };

  it('can’t be changed, says why, and goes again exactly as it was, straight on to its payment', async () => {
    const place = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(again);
    show(place);
    tap(/Veg ?Masala dosa/);
    tap('Send to kitchen');
    await lost();
    expect(buttons(/^(Remove|One less|One more) |Add a note|Send to kitchen/)).toHaveLength(0);
    expect(screen.queryByRole('textbox', { name: /Guest’s name/ })).toBeNull();
    // The dishes to pick from are there, but don't take a tap. In a browser `inert` sees to that, here the page does.
    tap(/Veg ?Chai/);
    expect(screen.getByText('1 × Masala dosa')).toBeTruthy();
    expect(screen.queryByText('1 × Chai')).toBeNull();
    tap('Send again and take payment');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/studio/orders?pay=o1'));
    expect(place.mock.calls[1]).toEqual(place.mock.calls[0]);
  });

  it('stays locked after a reload, and asks before even one dish is cleared', async () => {
    const place = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(again);
    const before = show(place);
    tap(/Veg ?Masala dosa/);
    tap('Send to kitchen');
    await lost();
    before.unmount();
    show(place);
    await screen.findByText('1 × Masala dosa');
    tap('Clear this order');
    expect(screen.getByText(/The kitchen may already have this order/)).toBeTruthy();
    tap('Send again');
    await screen.findByText(/is with the kitchen/);
    expect(place.mock.calls[1]).toEqual(place.mock.calls[0]);
    // Done with: the next one is another order.
    tap(/Veg ?Chai/);
    expect(buttons('Send to kitchen')).toHaveLength(1);
  });

  it('is locked by an answer that doesn’t say whether we have it, and unlocked by one that says we don’t', async () => {
    const place = vi.fn().mockResolvedValueOnce(SIGNED_OUT).mockResolvedValueOnce({ status: 'error', message: 'Chai has sold out.', notPlaced: true });
    show(place);
    tap(/Veg ?Chai/);
    tap('Send to kitchen');
    await screen.findByText(/You’ve been signed out/);
    await screen.findAllByText(LOCKED);
    tap('Send again');
    await screen.findByText('Chai has sold out.');
    await answered();
    expect(screen.queryAllByText(LOCKED)).toHaveLength(0);
    tap('Remove Chai');
    expect(readDraft()).toBeNull();
  });

  it('can go again when a dish in it has sold out since, without a total that isn’t its own', async () => {
    const place = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(again);
    const { rerender } = show(place);
    tap(/Veg ?Chai/);
    tap('Send to kitchen');
    await lost();
    const soldOut = { ...menu, categories: menu.categories.map((category) => ({ ...category, dishes: category.dishes.map((entry) => ({ ...entry, soldOut: true })) })) };
    rerender(createElement(CounterOrder, { menu: soldOut, order: null, actions: { placeCounterOrderAction: place, changeOrderAction: place } as never }));
    expect(screen.getByText('Sold out now.')).toBeTruthy();
    expect(screen.queryByText('₹0')).toBeNull();
    tap('Send again');
    await screen.findByText(/is with the kitchen/);
    expect(place).toHaveBeenCalledTimes(2);
  });

  it('that we have with other dishes is never sent again: what was typed stays in view, also on the page of the order we have', async () => {
    const place = vi.fn().mockResolvedValue({ status: 'error', message: 'Order 4 was already sent with other dishes. Change it in Orders.', exists: { orderId: 'o1', number: 4 } });
    const before = show(place);
    tap(/Veg ?Masala dosa/);
    tap('Send to kitchen');
    await screen.findByText(/already sent with other dishes/);
    await answered();
    expect(screen.getByRole('link', { name: 'Open order 4' }).getAttribute('href')).toBe('/studio/orders/new?order=o1');
    expect(readDraft()).toBeNull();
    expect(dishes()).toHaveLength(0);
    // The next guest's order doesn't take it away.
    tap(/Veg ?Chai/);
    expect(screen.getByText('1 × Masala dosa')).toBeTruthy();
    before.unmount();
    const other = show(vi.fn(), { ...open, orderId: 'o9' });
    expect(screen.queryByText('1 × Masala dosa')).toBeNull();
    other.unmount();
    show(vi.fn(), open);
    expect(screen.getByText('1 × Masala dosa')).toBeTruthy();
    tap('Nothing is missing');
    expect(screen.queryByText('1 × Masala dosa')).toBeNull();
  });
});

it('locks a change to an order until it is answered, then goes back to Orders', async () => {
  const change = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ status: 'ok', sent: { ...sent, again: true } });
  show(change, open);
  tap(/Veg ?Chai/);
  tap('Save the order');
  await screen.findAllByText(/This change may already be saved/);
  await answered();
  tap(/Veg ?Masala dosa/);
  expect(buttons(/^Take off /)).toHaveLength(0);
  tap('Save again');
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/studio/orders'));
  expect(change.mock.calls[1]).toEqual(change.mock.calls[0]);
});

it('stays on an order whose earlier change went through after all, when more was changed once we answered', async () => {
  const change = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(SIGNED_OUT).mockResolvedValue({ status: 'ok', sent: { ...sent, again: true } });
  show(change, open);
  tap(/Veg ?Chai/);
  tap('Save the order');
  await screen.findAllByText(/This change may already be saved/);
  await answered();
  tap('Save again');
  await screen.findByText(/You’ve been signed out/);
  await answered();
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

it('knows which dish was just added, so it can be brought into view', () => {
  const line = (itemId: string, quantity = 1, note = '') => ({ itemId, name: itemId, size: '', quantity, note });
  expect(addedLine([], [line('dosa')])).toBe(0);
  expect(addedLine([line('dosa'), line('chai')], [line('dosa'), line('chai'), line('idli')])).toBe(2);
  expect(addedLine([line('dosa'), line('chai')], [line('dosa', 2), line('chai')])).toBe(0);
  expect(addedLine([line('dosa'), line('chai', 2)], [line('dosa'), line('chai')])).toBe(-1);
  expect(addedLine([line('dosa')], [])).toBe(-1);
});

const dishes = (): readonly HTMLElement[] => screen.queryAllByRole('button', { name: /^(Remove|One less) / });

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
  expect(screen.queryByText(/didn’t get an answer/)).toBeNull();
  tap('Send to kitchen');
  await screen.findByText(/is with the kitchen/);
  expect(place.mock.calls[1][0].secret).not.toBe(place.mock.calls[0][0].secret);
});

it('offers no clearing on an order the kitchen has', () => {
  show(vi.fn(), open);
  tap(/Veg ?Chai/);
  expect(screen.queryByRole('button', { name: 'Clear this order' })).toBeNull();
});
