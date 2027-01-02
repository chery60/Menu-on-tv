// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { CounterMenu, CounterOrder as OpenOrder } from '../../counter-contract';
import { forgetSnapshot, readDraft } from '../../offline';
import { keepSnapshot } from '../../offline/fixtures';
import { priceCart, type Cart } from '../guest/cart';
import { plainStyle } from '../plain-style';
import { LATE_TAP_MS } from '../studio/show-changes';
import { CounterOrder } from './counter-order';
import { saySaved, useSaved } from '../studio/saved-order';
import { addedLine } from './order-panel';
import { usePriceNews } from './price-news';
import { sayTyped } from './typed-before';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('getComputedStyle', plainStyle);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  window.scrollTo = () => undefined;
  sessionStorage.clear();
  localStorage.clear();
  sayTyped(null);
  // There is internet; only the order's own answer gets lost.
  vi.stubGlobal('fetch', vi.fn(async () => new Response()));
});
afterEach(cleanup);

const dish = (id: string, name: string, paise: number) => ({ id, name, nameHi: '', diet: 'veg', description: '', soldOut: false, prices: [{ size: '', paise }], badges: [] });
const menu = { categories: [{ id: 'all', name: 'All day', nameHi: '', dishes: [dish('dosa', 'Masala dosa', 12_000), dish('chai', 'Chai', 3_000)] }], deals: [], payFirst: false, tables: [], warning: null } as unknown as CounterMenu;
const LOADED = '2026-12-29T07:00:00.000Z';
const open: OpenOrder = { orderId: 'o1', number: 4, service: 'takeaway', table: null, pickupName: '', lines: [{ id: 'o1:1', itemId: 'idli', name: 'Idli', size: '', quantity: 1, paise: 6_000, note: '', state: 'waiting', deal: undefined }] };
const sent = { orderId: 'o1', number: 4, totalPaise: 12_000, table: null };
const tap = (name: string | RegExp): boolean => fireEvent.click(screen.getAllByRole('button', { name })[0]);
const LOCKED = 'This order may already be with the kitchen. Send it again first, then change it in Orders.';
const lost = async (): Promise<void> => {
  await screen.findAllByText(LOCKED);
  await answered();
};
const show = (action: () => Promise<object>, order: OpenOrder | null = null) =>
  render(createElement(CounterOrder, { menu, asOf: LOADED, order, actions: { placeCounterOrderAction: action, changeOrderAction: action } as never }));

const SIGNED_OUT = { status: 'error', message: 'You’ve been signed out. Sign in again, then try again.' };
const buttons = (name: string | RegExp): readonly HTMLElement[] => screen.queryAllByRole('button', { name });
/** The buttons are back once the answer is in. */
const answered = (): Promise<void> => waitFor(() => expect(document.querySelector('[aria-label="This order"] .animate-spin')).toBeNull());

describe('a price that changes while an order is being taken', () => {
  const happy = { ...menu, deals: [{ id: 'h', name: 'Chai time', dishes: [{ itemId: 'chai', size: '' }], dealPaise: 2_000, until: '6 pm' }] } as CounterMenu;
  const page = (served: CounterMenu, action: () => Promise<object>, order: OpenOrder | null = null) => createElement(CounterOrder, { menu: served, asOf: LOADED, order, actions: { placeCounterOrderAction: action, changeOrderAction: action } as never });
  const ended = 'The price changed. 1 × Chai went from ₹20 to ₹30.';

  it('is told in one line until the order is sent, which takes one tap at the new total', async () => {
    const place = vi.fn().mockResolvedValue({ status: 'ok', sent });
    const { rerender } = render(page(happy, place));
    tap(/Veg ?Chai/);
    expect(screen.queryByText(/price changed/i)).toBeNull();
    rerender(page(menu, place));
    expect(screen.getByText(ended).closest('[role="status"]')).toBeTruthy();
    // More dishes don't hide it, or count as if they had been ordered before: on a phone the order isn't in view while they are tapped.
    tap(/Veg ?Masala dosa/);
    tap(/Veg ?Chai/);
    expect(screen.getByText(ended)).toBeTruthy();
    tap('Send to kitchen');
    await screen.findByText(/is with the kitchen/);
    expect(place).toHaveBeenCalledTimes(1);
    expect(place).toHaveBeenCalledWith(expect.objectContaining({ seenTotalPaise: 18_000 }));
    expect(screen.queryByText(ended)).toBeNull();
    // The next order starts at today's prices.
    tap(/Veg ?Chai/);
    expect(screen.queryByText(/price changed/i)).toBeNull();
  });

  it('is told when a dish is tapped as the new prices come in', () => {
    const news = renderHook(({ cart, served }: { cart: Cart; served: CounterMenu }) => {
      const priced = priceCart(cart, served);
      return usePriceNews(served, cart, priced, priced.totalPaise);
    }, { initialProps: { cart: [] as Cart, served: happy } });
    const line = (itemId: string, name: string) => ({ itemId, name, size: '', quantity: 1, note: '' });
    const chai = [line('chai', 'Chai')];
    news.rerender({ cart: chai, served: happy });
    news.rerender({ cart: [...chai, line('dosa', 'Masala dosa')], served: menu });
    expect(news.result.current).toBe(ended);
  });

  it('leaves a dish that sold out to its own line', () => {
    const { rerender } = render(page(menu, vi.fn()));
    tap(/Veg ?Chai/);
    tap(/Veg ?Masala dosa/);
    rerender(page({ ...menu, categories: [{ ...menu.categories[0], dishes: [{ ...menu.categories[0].dishes[0], soldOut: true }, menu.categories[0].dishes[1]] }] }, vi.fn()));
    expect(screen.getByText('Sold out. Remove it to send the order.')).toBeTruthy();
    expect(screen.queryByText(/prices? changed/i)).toBeNull();
  });

  it('names the total when several dishes changed, or what the order already had counts too', () => {
    const dearer = { ...menu, categories: [{ ...menu.categories[0], dishes: [dish('dosa', 'Masala dosa', 13_000), dish('chai', 'Chai', 3_000)] }] } as unknown as CounterMenu;
    const { rerender } = render(page(happy, vi.fn(), open));
    tap(/Veg ?Chai/);
    tap(/Veg ?Masala dosa/);
    rerender(page(dearer, vi.fn(), open));
    expect(screen.getByText('Prices changed. The total went from ₹200 to ₹220.')).toBeTruthy();
    // Down counts too: staff may have told the guest.
    rerender(page(happy, vi.fn(), open));
    expect(screen.getByText('Prices changed. The total went from ₹220 to ₹200.')).toBeTruthy();
  });
});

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
    await lost();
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
    rerender(createElement(CounterOrder, { menu: soldOut, asOf: LOADED, order: null, actions: { placeCounterOrderAction: place, changeOrderAction: place } as never }));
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
  rerender(createElement(CounterOrder, { menu, asOf: LOADED, order: { ...open, lines: [{ ...open.lines[0], state: 'cooking' }] }, actions: { placeCounterOrderAction: change, changeOrderAction: change } as never }));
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

describe('while something is typed, whatever the line does', () => {
  /** Staff were on another tab and come back: the page looks for what is new. */
  const comeBack = async (): Promise<void> => {
    document.dispatchEvent(new Event('visibilitychange'));
    await act(async () => void (await new Promise((done) => setTimeout(done, 20))));
  };
  const REFUSED = { status: 'error', message: 'This order or its prices just changed. Check the new total, then send it again.', notPlaced: true };

  it('asks for the page again only while nothing is', async () => {
    show(vi.fn());
    await comeBack();
    expect(router.refresh).toHaveBeenCalledOnce();
    tap(/Veg ?Chai/);
    await comeBack();
    expect(router.refresh).toHaveBeenCalledOnce();
    tap('Remove Chai');
    fireEvent.change(screen.getAllByRole('textbox', { name: /Guest’s name/ })[0], { target: { value: 'Asha' } });
    await comeBack();
    expect(router.refresh).toHaveBeenCalledOnce();
    fireEvent.change(screen.getAllByRole('textbox', { name: /Guest’s name/ })[0], { target: { value: '' } });
    await comeBack();
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it('holds still for a dish marked to take off too', async () => {
    show(vi.fn(), open);
    tap('Take off Idli');
    await comeBack();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('holds still while it shows what was typed for an order we have', async () => {
    show(vi.fn().mockResolvedValue({ status: 'error', message: 'Order 4 was already sent with other dishes.', exists: { orderId: 'o1', number: 4 } }));
    tap(/Veg ?Chai/);
    tap('Send to kitchen');
    await screen.findByRole('link', { name: 'Open order 4' });
    await answered();
    await comeBack();
    expect(router.refresh).not.toHaveBeenCalled();
    tap('Nothing is missing');
    await comeBack();
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it('shows what changed after a refused change only when someone asks for it', async () => {
    show(vi.fn().mockResolvedValue(REFUSED), open);
    tap(/Veg ?Chai/);
    tap('Save the order');
    await screen.findByText(/Check the new total/);
    await answered();
    expect(router.refresh).not.toHaveBeenCalled();
    tap('Show what changed');
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    expect(dishes()).toHaveLength(1);
  });

  it('lets go of a dish marked to take off that the kitchen has started, and goes on as if it never was', async () => {
    const change = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ status: 'ok', sent: { ...sent, again: true } });
    const { rerender } = show(change, open);
    tap('Take off Idli');
    rerender(createElement(CounterOrder, { menu, asOf: LOADED, order: { ...open, lines: [{ ...open.lines[0], state: 'cooking' }] }, actions: { placeCounterOrderAction: change, changeOrderAction: change } as never }));
    await comeBack();
    expect(router.refresh).toHaveBeenCalledOnce();
    tap(/Veg ?Chai/);
    tap('Save the order');
    await screen.findAllByText(/This change may already be saved/);
    await answered();
    tap('Save again');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/studio/orders'));
    expect(change.mock.calls.map(([asked]) => asked.remove)).toEqual([[], []]);
  });

  it('shows what changed for a new order too, as a device may have no menu of its own', async () => {
    show(vi.fn().mockResolvedValue(REFUSED));
    tap(/Veg ?Chai/);
    tap('Send to kitchen');
    await screen.findByText(/Check the new total/);
    await answered();
    tap('Show what changed');
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    expect(dishes()).toHaveLength(1);
  });

  const isMain = (name: string): boolean => buttons(name)[0].className.includes('bg-chilli');
  const priced = (paise: number): CounterMenu => ({ ...menu, categories: [{ ...menu.categories[0], dishes: [dish('chai', 'Chai', paise)] }] }) as unknown as CounterMenu;
  const page = (action: () => Promise<object>, order: OpenOrder | null, now = menu) => createElement(CounterOrder, { menu: now, asOf: LOADED, order, actions: { placeCounterOrderAction: action, changeOrderAction: action } as never });

  it.each([
    ['a new order', null, 'Send to kitchen', '₹40. It was ₹30.'],
    ['a change', open, 'Save the order', '₹100. It was ₹90.'],
  ])('puts what changed before %s that was refused, then says the new total', async (_, order, send, totals) => {
    const action = vi.fn().mockResolvedValue(REFUSED);
    const { rerender } = show(action, order);
    tap(/Veg ?Chai/);
    tap(send);
    await screen.findByRole('button', { name: 'Show what changed' });
    expect([isMain('Show what changed'), isMain(send)]).toEqual([true, false]);
    screen.getByRole('button', { name: 'Show what changed' }).focus();
    tap('Show what changed');
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    rerender(page(action, order, priced(4_000)));
    const news = await screen.findByText(`This order or its prices just changed. This is the new total, ${totals}`);
    await waitFor(() => expect(document.activeElement).toBe(news));
    expect(screen.queryByText(/Check the new total/)).toBeNull();
    expect(buttons('Show what changed')).toHaveLength(0);
    expect(isMain(send)).toBe(true);
    tap('One more Chai');
    expect(screen.queryByText(/This is the new total/)).toBeNull();
  });

  it('still says why a dish it took off is back', async () => {
    const STARTED = 'The kitchen has already started Idli, so it stays on the order.';
    const action = vi.fn().mockResolvedValue({ status: 'error', message: STARTED });
    const { rerender } = show(action, open);
    tap(/Veg ?Chai/);
    tap('Take off Idli');
    tap('Save the order');
    await screen.findByRole('button', { name: 'Show what changed' });
    tap('Show what changed');
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    rerender(page(action, { ...open, lines: [{ ...open.lines[0], state: 'cooking' }] }));
    await screen.findByText(`${STARTED} This is the new total, ₹90. It was ₹30.`);
  });

  it('says so by itself for a new order once this device has the newer menu', async () => {
    keepSnapshot({ savedAt: '2026-12-29T06:00:00.000Z' });
    show(vi.fn().mockResolvedValue({ status: 'error', message: 'Masala dosa has sold out.', notPlaced: true }));
    tap(/Veg ?Masala dosa/);
    tap('Send to kitchen');
    await screen.findByRole('button', { name: 'Show what changed' });
    act(() => {
      keepSnapshot({ savedAt: '2026-12-29T07:05:00.000Z' });
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    // The menu on the device has no dosa: the dish says so, and why it was refused stays true.
    await waitFor(() => expect(buttons('Show what changed')).toHaveLength(0));
    expect(screen.getByText('Masala dosa has sold out.')).toBeTruthy();
    expect(screen.queryByText(/new total/)).toBeNull();
  });

  it('gives the keyboard to "Show what changed" after a refusal', async () => {
    show(vi.fn().mockResolvedValue(REFUSED), open);
    tap(/Veg ?Chai/);
    tap('Save the order');
    await screen.findByRole('button', { name: 'Show what changed' });
    // It gets there just after it is on the page.
    await waitFor(() => expect(document.activeElement).toBe(buttons('Show what changed')[0]));
  });

  /** The page's clock stands still until a check moves it: on a busy Mac the half second was over before the first tap. */
  const holdClock = (): ((ms: number) => void) => {
    // A whole number, or 500 more less the start can come to 499.99.
    const now = Math.ceil(performance.now());
    const clock = vi.spyOn(performance, 'now').mockReturnValue(now);
    onTestFinished(() => clock.mockRestore());
    return (ms) => void clock.mockReturnValue(now + ms);
  };

  /** Tapped just before half a second is over it does nothing, and then it works the first time. */
  const waitsFor = async (name: string, action: () => Promise<object>, passed: (ms: number) => void): Promise<void> => {
    passed(LATE_TAP_MS - 1);
    tap(name);
    expect(action).toHaveBeenCalledOnce();
    passed(LATE_TAP_MS);
    tap(name);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
  };

  it.each([
    ['Send to kitchen', false],
    ['Send and take payment', false],
    // Then there is no news, and the button moves up all the same.
    ['Send to kitchen', true],
  ])('takes no late tap on "%s" when the newer menu comes by itself, one more dish added: %s', async (name, isMore) => {
    // The menu on the device has a happy hour from 4 to 6 pm, and then the new total is another one.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(LOADED) });
    onTestFinished(() => void vi.useRealTimers());
    keepSnapshot({ savedAt: '2026-12-29T06:00:00.000Z' });
    const action = vi.fn().mockResolvedValue(REFUSED);
    const older = { ...menu, categories: [{ ...menu.categories[0], dishes: [dish('coffee', 'Cold coffee', 11_000)] }] } as unknown as CounterMenu;
    render(page(action, null, older));
    tap(/Veg ?Cold coffee/);
    tap('Send to kitchen');
    await screen.findByRole('button', { name: 'Show what changed' });
    if (isMore) tap('One more Cold coffee');
    const passed = holdClock();
    act(() => {
      keepSnapshot({ savedAt: '2026-12-29T07:05:00.000Z' });
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    await waitFor(() => expect(buttons('Show what changed')).toHaveLength(0));
    expect(screen.queryAllByText(/This is the new total, ₹120/)).toHaveLength(isMore ? 0 : 1);
    await waitsFor(name, action, passed);
  });

  it('takes no late tap on "Save the order" after a refused change', async () => {
    const action = vi.fn().mockResolvedValue(REFUSED);
    const { rerender } = show(action, open);
    tap(/Veg ?Chai/);
    tap('Save the order');
    await screen.findByRole('button', { name: 'Show what changed' });
    const passed = holdClock();
    tap('Show what changed');
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    rerender(page(action, open, priced(4_000)));
    await screen.findByText(/This is the new total/);
    await waitsFor('Save the order', action, passed);
  });

  it('gets prices and sold out from this device when it has them newer than the page', async () => {
    show(vi.fn());
    tap(/Veg ?Masala dosa/);
    act(() => {
      keepSnapshot({ savedAt: '2026-12-29T07:05:00.000Z' });
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    // The menu on the device has no dosa.
    await screen.findByText('Not on the menu right now. Remove it to send the order.');
    act(() => {
      keepSnapshot({ savedAt: '2026-12-29T06:00:00.000Z' });
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(screen.queryByText(/Not on the menu right now/)).toBeNull();
  });
});

describe('a change to an order, after a reload', () => {
  const ok = { status: 'ok', sent: { ...sent, again: false } };
  const isOff = (): boolean => screen.queryAllByRole('button', { name: 'Keep Idli' }).length > 0;
  const soon = (): Promise<void> => act(async () => void (await new Promise((done) => setTimeout(done, 20))));

  it('is still there, on that order only', async () => {
    const before = show(vi.fn(), open);
    tap(/Veg ?Chai/);
    tap('Take off Idli');
    before.unmount();
    expect(readDraft()).toBeNull();
    for (const order of [null, { ...open, orderId: 'o9' }]) {
      const other = show(vi.fn(), order);
      await soon();
      expect([dishes().length, isOff()]).toEqual([0, false]);
      tap(/Veg ?Masala dosa/);
      other.unmount();
    }
    show(vi.fn(), open);
    await screen.findByRole('button', { name: 'Remove Chai' });
    expect([dishes().length, isOff()]).toEqual([1, true]);
  });

  it('is gone once it is saved, taken back by hand, or this browser is signed out', async () => {
    const save = vi.fn().mockResolvedValue(ok);
    const ways = [
      async () => {
        tap('Save the order');
        await waitFor(() => expect(router.push).toHaveBeenCalled());
      },
      async () => {
        tap('Remove Chai');
        tap('Keep Idli');
      },
      async () => forgetSnapshot(),
    ];
    for (const way of ways) {
      const before = show(save, open);
      tap(/Veg ?Chai/);
      tap('Take off Idli');
      await way();
      before.unmount();
      const after = show(save, open);
      await soon();
      expect([dishes().length, isOff(), sessionStorage.length]).toEqual([0, false, 0]);
      after.unmount();
    }
  });

  it('goes again as it was when its answer was lost, though the order has the dishes by now', async () => {
    const change = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ status: 'ok', sent: { ...sent, again: true } });
    const before = show(change, open);
    tap(/Veg ?Chai/);
    tap('Take off Idli');
    tap('Save the order');
    await screen.findAllByText(/This change may already be saved/);
    await answered();
    before.unmount();
    show(change, { ...open, lines: [{ ...open.lines[0], id: 'o1:2', itemId: 'chai', name: 'Chai', paise: 3_000 }] });
    await screen.findAllByText(/This change may already be saved/);
    // It would count the same dishes twice.
    expect(screen.queryByText('Total')).toBeNull();
    tap('Save again');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/studio/orders'));
    const [first, again] = change.mock.calls.map(([asked]) => asked);
    expect([again.key, again.add, again.remove]).toEqual([first.key, first.add, first.remove]);
  });

  it('still says what wasn’t saved when an earlier try had gone through', async () => {
    const change = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(SIGNED_OUT).mockResolvedValue({ status: 'ok', sent: { ...sent, again: true } });
    const before = show(change, open);
    tap(/Veg ?Chai/);
    tap('Save the order');
    await screen.findAllByText(/This change may already be saved/);
    await answered();
    tap('Save again');
    await screen.findByText(/You’ve been signed out/);
    await answered();
    before.unmount();
    show(change, open);
    await screen.findByRole('button', { name: 'Remove Chai' });
    tap(/Veg ?Masala dosa/);
    tap('Save the order');
    await screen.findByText(/add what’s missing/);
    expect(router.push).not.toHaveBeenCalled();
  });
});
