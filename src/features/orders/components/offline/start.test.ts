// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeptSale } from '../../offline';
import { SNAPSHOT_KEY } from '../../offline/forget';
import { fakeLocks, keepSnapshot, order, payment, secret } from '../../offline/fixtures';
import { rememberNoted } from '../../offline/sales';
import { OfflineCounter } from './offline-counter';
import { OwnerBar } from './owner-bar';

type Sale = ReturnType<typeof order> | ReturnType<typeof payment>;
const keep = (sale: Sale, ref: string, state: KeptSale['state'] = { kind: 'waiting' }): void => {
  const id = sale.kind === 'order' ? sale.secret : sale.key;
  localStorage.setItem(`menuontv.sale.${id}`, JSON.stringify({ restaurantId: 'r1', sale: { ...sale, ref }, tried: false, takenBy: 'owner', state }));
};
const refused = { kind: 'look', message: 'No.', refusal: null } as const;
const sent = (untold: number[] = []) => ({ kind: 'sent', number: 47, untold, sentAt: '2026-12-31T07:00:00.000Z' }) as const;
const heading = (name: string | RegExp): HTMLElement => screen.getByRole('heading', { name });
const tap = (name: string): void => {
  const button = screen.getAllByRole('button', { name })[0];
  button.focus();
  fireEvent.click(button);
};
/** A device that has no room left for a sale. */
const full = () => {
  const set = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (key.startsWith('menuontv.sale.')) throw new DOMException('full', 'QuotaExceededError');
    set.call(this, key, value);
  });
};
/** Only that question gets an answer, so the page doesn't take the internet to be back. */
const mayBeSortedOut = () =>
  vi.stubGlobal('fetch', async (_url: string, { method }: RequestInit = {}) => {
    if (method === 'DELETE') return Response.json({ success: true, data: null });
    throw new TypeError('No internet');
  });
const open = (hash = '') => {
  window.location.hash = hash;
  render(createElement(OfflineCounter));
};
/** What another tab does to this device's storage. */
const elsewhere = (change: () => void): void =>
  act(() => {
    change();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
  });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  fakeLocks();
  keepSnapshot();
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('No internet')));
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('says on a refused order what was taken for it', () => {
  keep(order('a'), 'KTP-2', refused);
  keep(payment('p1', [{ secret: secret('a') }]), 'KTP-3');
  open();
  expect(screen.getByText('Already taken for it: ₹120 by cash, slip KTP-3. It waits here too, so don’t take it again.')).toBeTruthy();
});

it('says on a sale it can’t read what was taken for it', () => {
  localStorage.setItem(`menuontv.sale.${secret('a')}`, '{"restaurantId":"r1","sale":{"ref":"KTP-2"}}');
  keep(payment('p1', [{ secret: secret('a') }]), 'KTP-3');
  open();
  expect(screen.getByText(/^Already taken for it: ₹120 by cash, slip KTP-3\./)).toBeTruthy();
});

describe('a payment and its order that was refused', () => {
  const orderFirst = { kind: 'look', message: 'The order this payment is for hasn’t been sent yet. Send the order first.', refusal: { kind: 'order-first' } } as const;
  const GONE = 'Its order was sorted out here, so this payment can’t be recorded by itself.';
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => new Response())));

  it('says before the order is sorted out that a payment waits for it, also for one it can’t read', () => {
    keep(order('a'), 'KTP-2', refused);
    localStorage.setItem(`menuontv.sale.${secret('b')}`, '{"restaurantId":"r1","sale":{"ref":"KTP-4"}}');
    keep(payment('p1', [{ secret: secret('a') }]), 'KTP-3');
    keep(payment('p2', [{ secret: secret('b') }]), 'KTP-5');
    open();
    tap('It’s sorted out');
    expect(screen.getByText('Order KTP-2 won’t be in your orders, and it goes from this device. A payment of ₹120, slip KTP-3, waits for it and can’t be recorded without it.')).toBeTruthy();
    tap('It’s sorted out');
    fireEvent.click(screen.getAllByRole('button', { name: 'It’s sorted out' }).at(-1) as HTMLElement);
    expect(screen.getByText(/^This sale won’t be .* A payment of ₹120, slip KTP-5, waits for it and can’t be recorded without it\.$/)).toBeTruthy();
  });

  it('offers no other try once the order is gone, and says what to do with the money', async () => {
    keep(payment('p1', [{ secret: secret('a') }]), 'KTP-3', orderFirst);
    open();
    expect(await screen.findByText(GONE)).toBeTruthy();
    expect(screen.getByText('To count this money, tell the kitchen the food is already made, then enter the order in Orders and record the payment there. Don’t ask the guest to pay again. If they didn’t get the food, give the money back.')).toBeTruthy();
    expect(screen.queryByText(/Try again|Send the order first/)).toBeNull();
    expect(screen.getByRole('button', { name: 'It’s sorted out' })).toBeTruthy();
  });

  it('leaves it to an owner when staff see it', async () => {
    keepSnapshot({ isOwner: false });
    keep(payment('p1', [{ secret: secret('a') }]), 'KTP-3', orderFirst);
    open();
    expect(await screen.findByText(GONE)).toBeTruthy();
    expect(screen.getByText('Ask an owner or a manager to sort this out.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Try again|sorted out/ })).toBeNull();
  });

  it('can be tried again while the order is still here, sent or not', async () => {
    keep(order('a'), 'KTP-2', sent());
    keep(payment('p1', [{ secret: secret('a') }]), 'KTP-3', orderFirst);
    open();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByText(GONE)).toBeNull();
  });

  it('says when only one of its orders is gone', async () => {
    keep(payment('p1', [{ secret: secret('a') }, { orderId: 'o12' }]), 'KTP-3', orderFirst);
    open();
    expect(await screen.findByText('One of its orders was sorted out here, so this payment can’t be recorded by itself.')).toBeTruthy();
    expect(screen.getByText(/^To count this money, tell the kitchen the food is already made, then enter that order in Orders and record the payment for all of them there\./)).toBeTruthy();
  });
});

describe('what became of the sale that was just kept', () => {
  it('is called sent only once it is', async () => {
    keep(order('a'), 'KTP-2', sent());
    open('#kept=KTP-2');
    expect(heading('Order KTP-2 is now order 47.')).toBeTruthy();
    elsewhere(() => localStorage.removeItem(`menuontv.sale.${secret('a')}`));
    expect(heading('Order KTP-2 is now order 47.')).toBeTruthy();
    expect(screen.getByText('It’s in Orders and Bills now.')).toBeTruthy();
  });

  it('isn’t guessed when it is gone from here', () => {
    keep(order('a'), 'KTP-2');
    open('#kept=KTP-2');
    elsewhere(() => localStorage.removeItem(`menuontv.sale.${secret('a')}`));
    expect(heading('We can’t find KTP-2 here now.')).toBeTruthy();
    expect(screen.getByText('Look in Orders and Bills to see if it was sent.')).toBeTruthy();
    expect(screen.queryByText(/is sent|in Orders and Bills now/)).toBeNull();
  });

  it('asks to sign in when another tab signed out: the sale is still here', () => {
    keep(order('a'), 'KTP-2');
    open('#kept=KTP-2');
    elsewhere(() => localStorage.removeItem(SNAPSHOT_KEY));
    expect(heading('We can’t find KTP-2 here now.')).toBeTruthy();
    expect(screen.getByText('Nobody is signed in. If it isn’t sent yet, it stays on this device until you sign in again.')).toBeTruthy();
    // Without the menu it can't take one.
    expect(screen.queryByRole('button', { name: 'New order' })).toBeNull();
  });
});

describe('someone who doesn’t use a pointer', () => {
  const said = (text: string) => waitFor(() => expect(screen.getAllByRole('status').map(({ textContent }) => textContent)).toContain(text));

  it('goes on at the list’s heading when a card in it is dealt with, and at the page’s when the list went too', async () => {
    keep(order('a'), 'KTP-2');
    keep(order('b'), 'KTP-3');
    open();
    tap('I’ve told the kitchen');
    await waitFor(() => expect(document.activeElement).toBe(heading(/^Tell the kitchen/)));
    await said('The kitchen has KTP-2.');
    tap('I’ve told the kitchen');
    await waitFor(() => expect(document.activeElement).toBe(heading('Sell without internet.')));
    await said('The kitchen has KTP-3.');
  });

  it('is told that a refused sale is sorted out', async () => {
    mayBeSortedOut();
    keep(payment('p1', [{ orderId: 'o1' }]), 'KTP-2', refused);
    keep(payment('p2', [{ orderId: 'o2' }]), 'KTP-3', refused);
    open();
    tap('It’s sorted out');
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/won’t be in the takings/));
    fireEvent.click(screen.getAllByRole('button', { name: 'It’s sorted out' })[0]);
    await waitFor(() => expect(document.activeElement).toBe(heading(/^Needs a look/)));
    await said('KTP-2 is sorted out.');
  });

  it('isn’t told a made-up reference, or that a payment without room was saved here', async () => {
    mayBeSortedOut();
    keep(payment('p1', [{ orderId: 'o1' }]), 'QRT-4829104', refused);
    open();
    expect(screen.queryByText(/QRT-|Saved here/)).toBeNull();
    tap('It’s sorted out');
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/won’t be in the takings/));
    tap('It’s sorted out');
    await said('The payment is sorted out.');
  });

  it('stays with what was just kept once the kitchen was told', async () => {
    keep(order('a'), 'KTP-2');
    open('#kept=KTP-2');
    tap('I’ve told the kitchen');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Order KTP-2 is saved.' })));
    await said('The kitchen has KTP-2.');
  });

  const cancel = async (): Promise<void> => {
    tap('Cancel the order');
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/^Cancel KTP-2\?/));
    tap('Cancel the order');
  };

  it('stays with an order cancelled in “Saved here”, also when the kitchen had it', async () => {
    keep(order('a', { told: true }), 'KTP-2');
    open();
    await cancel();
    await waitFor(() => expect(document.activeElement?.tagName).toBe('LI'));
    expect(document.activeElement?.textContent).toMatch(/^KTP-2, .*Cancelled/);
  });

  it.each([true, false])('stays with what was just kept when it is cancelled, kitchen told: %s', async (told) => {
    keep(order('a', { told }), 'KTP-2');
    open('#kept=KTP-2');
    await cancel();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Order KTP-2 is cancelled.' })));
  });

  it('goes on at the page’s heading when the only order to tell the kitchen about is cancelled', async () => {
    keep(order('a'), 'KTP-2');
    open();
    await cancel();
    await waitFor(() => expect(document.activeElement).toBe(heading('Sell without internet.')));
    await said('KTP-2 is cancelled.');
  });

  it('starts at the new view’s heading, there and back', async () => {
    open();
    tap('New order');
    await waitFor(() => expect(document.activeElement).toBe(heading('New order.')));
    tap('Back');
    await waitFor(() => expect(document.activeElement).toBe(heading('Sell without internet.')));
  });

  it('isn’t moved when a sale goes by itself', () => {
    keep(order('a'), 'KTP-2');
    keep(order('b'), 'KTP-3');
    open();
    elsewhere(() => keep(order('a'), 'KTP-2', sent()));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('a device with no room left', () => {
  const NOT_SAVED = 'This device couldn’t save that. Try again.';

  it('says that “Try again” didn’t work', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response()));
    keep(payment('p1', [{ orderId: 'o1' }]), 'KTP-2', refused);
    full();
    open();
    await screen.findByRole('button', { name: 'Try again' });
    tap('Try again');
    await screen.findByText(NOT_SAVED);
  });

  it('says that a payment without room goes again', async () => {
    const { ref, ...noted } = { ...payment('p1', [{ orderId: 'o1' }]), ref: 'QRT-4829104' };
    localStorage.setItem('menuontv.paying.p1', JSON.stringify({ restaurantId: 'r1', takenBy: 'owner', sale: noted }));
    rememberNoted({ id: 'p1', restaurantId: 'r1', tried: true, sale: { ...noted, ref }, state: { kind: 'look', message: 'No.', refusal: null } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response()));
    open();
    await screen.findByRole('button', { name: 'Try again' });
    tap('Try again');
    await screen.findByText('The payment will be sent again.');
  });

  it('says that “They did” didn’t work, here and on the bar of every owner page', async () => {
    keep(order('a'), 'KTP-2', sent([47]));
    full();
    open();
    tap('They did');
    await screen.findByText(NOT_SAVED);
    cleanup();
    vi.stubGlobal('fetch', vi.fn(async () => new Response()));
    render(createElement(OwnerBar, { children: null } as never));
    tap('They did');
    await screen.findByText(NOT_SAVED);
  });
});
