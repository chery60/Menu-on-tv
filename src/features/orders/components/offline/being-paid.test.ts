// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement, type ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashSecret } from '@/features/screens/tokens';
import { catchUp } from '../../offline';
import { fakeLocks, keepSnapshot, newTab, payment, snapshot } from '../../offline/fixtures';
import type { OrderRow, OrdersToday } from '../../setup-contract';
import { LiveOrders } from '../studio/live-orders';
import { OfflineCounter } from './offline-counter';
import { OwnerBar } from './owner-bar';
import { SignOut } from './sign-out';

/** A payment that a live page of this browser sent and got no answer for yet: it has no slip (MT-115). */

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/app/sign-in/actions', () => ({ signOutAction: vi.fn() }));

/** We read the orders of `live` just before the payment, unless a test says otherwise. */
const READ_AT = '2026-12-30T06:30:00.000Z';
const row = (number: number, more: Partial<OrderRow> = {}): OrderRow =>
  ({ orderId: `o${number}`, number, source: 'counter', service: 'takeaway', table: null, tableId: null, pickupName: '', state: 'ready', awaitingPayment: false, paid: false, refundDue: false, test: false, reason: null, placedAt: READ_AT, totalPaise: 12_000, canReopen: false, dishes: [{ text: '1 × Cold coffee', note: '', unavailable: false }], ...more }) as OrderRow;
const atTable = { service: 'dine-in', table: 'Table 1', tableId: 't1', source: 'table' } as const;
const today = (open: readonly OrderRow[], done: readonly OrderRow[] = []): OrdersToday => ({ open, done, completedCount: done.length, completedPaise: 0, waiting: open.length });
const take = vi.fn();
const live = (orders: OrdersToday, readAt = READ_AT, payFor: string | null = null) => createElement(LiveOrders, { orders, now: Date.parse(readAt), timeZone: 'Asia/Kolkata', move: vi.fn(), moveToTable: vi.fn(), places: [], take, loadSlip: vi.fn(), canDiscount: true, can: { take: true, pay: true, cancel: true, cancelPaid: true, giveBack: true }, payFor });
const listed = (number: number, table: { id: string; name: string } | null = null) => ({ orderId: `o${number}`, secretHash: hashSecret(`o${number}`), number, service: table ? ('dine-in' as const) : ('takeaway' as const), table, placedAt: READ_AT, totalPaise: 12_000, awaitingPayment: false, lines: [] });

/** Another tab of this browser records a payment. `answer` ends it; until then nobody answers. */
async function otherTab(...numbers: readonly number[]) {
  const other = await newTab();
  let answer: (result: object) => void = () => undefined;
  const sale = payment('k', numbers.map((number) => ({ orderId: `o${number}` })));
  await act(async () => {
    void other.orKeep(() => new Promise<object>((resolve) => (answer = resolve)), sale);
    await vi.waitFor(() => expect(localStorage.getItem('menuontv.paying.k')).not.toBeNull());
  });
  return { answer: (result: object) => act(async () => answer(result)), close: fakeLocks, ...other };
}
const noRoomForSales = () => {
  const set = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (key.startsWith('menuontv.sale.')) throw new DOMException('full', 'QuotaExceededError');
    set.call(this, key, value);
  });
};
const offers = (): number => screen.queryAllByRole('button', { name: /Take payment/ }).length;
const inSheet = () => within(screen.getByRole('dialog', { hidden: true }));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  fakeLocks();
  keepSnapshot({ unpaid: [listed(12)] });
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T06:30:10.000Z') });
  // A device waits up to 4 seconds when the internet returns, and the next test would wait along.
  vi.spyOn(Math, 'random').mockReturnValue(0);
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('No internet')));
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('on live Orders', () => {
  it('isn’t offered from the moment it is sent, wherever its order is listed', async () => {
    render(live(today([row(12), row(13, atTable)], [row(14, { state: 'completed' })])));
    expect(offers()).toBe(3);
    await otherTab(12, 13, 14);
    expect(offers()).toBe(0);
    expect(screen.getAllByText('Being paid here').length).toBeGreaterThan(1);
    expect(screen.getByText(', being paid here')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change order 12' }));
    expect(inSheet().getByText('Ready, ₹120, being paid here')).toBeTruthy();
    expect(inSheet().getByText('It’s being paid on this device, so its dishes can’t change. For more food, take a new order.')).toBeTruthy();
  });

  it('names it beside the rest of its table, which is still to pay', async () => {
    await otherTab(12);
    render(live(today([row(12, atTable), row(13, atTable)])));
    expect(screen.getByRole('button', { name: /Table 1.*₹120/ }).textContent).toContain('Order 12 is being paid here.');
  });

  it('is offered again at once when we refuse it', async () => {
    render(live(today([row(12)])));
    const { answer } = await otherTab(12);
    expect(offers()).toBe(0);
    await answer({ status: 'error', message: 'No.' });
    expect(offers()).toBe(1);
  });

  it('isn’t offered once it is recorded, by orders we read before that', async () => {
    const { rerender } = render(live(today([row(12)])));
    const other = await otherTab(12);
    await other.answer({ status: 'ok' });
    expect(offers()).toBe(0);
    // This device takes newer orders along, and forgets it.
    keepSnapshot({ savedAt: '2026-12-30T06:30:20.000Z' });
    await act(() => other.forgetSent());
    expect(localStorage.getItem('menuontv.paying.k')).toBeNull();
    rerender(live(today([row(12)]), '2026-12-30T06:30:09.000Z'));
    expect(offers()).toBe(0);
    rerender(live(today([row(12)]), '2026-12-30T06:30:21.000Z'));
    expect(offers()).toBe(1);
  });

  it('keeps its own sheet to try again with when it got no answer and there is no room to save it', async () => {
    noRoomForSales();
    vi.stubGlobal('fetch', vi.fn(async () => new Response()));
    take.mockRejectedValue(new TypeError('Failed to fetch'));
    render(live(today([row(12)]), READ_AT, 'o12'));
    fireEvent.click(inSheet().getByRole('button', { name: 'UPI', hidden: true }));
    const record = () => inSheet().getByRole('button', { name: 'Record ₹120', hidden: true });
    fireEvent.click(record());
    await waitFor(() => expect(localStorage.getItem('menuontv.paying.' + take.mock.calls[0]?.[0].key)).not.toBeNull());
    await waitFor(() => expect(record()).toHaveProperty('disabled', false));
    expect(inSheet().queryByText(/being paid here/)).toBeNull();
    fireEvent.click(record());
    await waitFor(() => expect(take).toHaveBeenCalledTimes(2));
    expect(take.mock.calls[1][0].key).toBe(take.mock.calls[0][0].key);
  });
});

describe('on the page for a cut', () => {
  it('is listed, but not to pay, until we refuse it', async () => {
    keepSnapshot({ unpaid: [listed(12, { id: 't1', name: 'Table 1' }), listed(13, { id: 't1', name: 'Table 1' })] });
    render(createElement(OfflineCounter));
    const { answer } = await otherTab(12);
    const rows = screen.getAllByRole('listitem').filter(({ textContent }) => textContent?.startsWith('Table 1')).map(({ textContent }) => textContent?.replace(/\s+/g, ' '));
    expect(rows).toEqual(['Table 1 Order 13 ₹120 Take payment', 'Table 1 Order 12 ₹120 Being paid here']);
    expect(offers()).toBe(1);
    await answer({ status: 'error', message: 'No.' });
    expect(screen.getByRole('button', { name: /Orders 12, 13.*₹240 Take payment/ })).toBeTruthy();
  });

  it('isn’t to pay there once it is recorded either, until this device has newer orders', async () => {
    render(createElement(OfflineCounter));
    const other = await otherTab(12);
    await other.answer({ status: 'ok' });
    expect(offers()).toBe(0);
  });
});

describe('before signing out', () => {
  const sheet = (): HTMLElement | null => screen.queryByRole('dialog', { hidden: true });
  const signOutButton = () => createElement(SignOut as ComponentType<{ className: string }>, { className: '' }, 'Sign out');
  const signOut = (): boolean => fireEvent.submit(screen.getByRole('button', { name: 'Sign out' }));

  it('counts while nobody answered, for this restaurant or another, and not once it is recorded', async () => {
    render(signOutButton());
    const other = await otherTab(12);
    signOut();
    expect(sheet()?.textContent).toContain('1 sale on this device isn’t sent yet.');
    cleanup();
    keepSnapshot({ restaurantId: 'r2' });
    render(signOutButton());
    signOut();
    expect(sheet()?.textContent).toContain('1 sale on this device isn’t sent yet.');
    cleanup();
    keepSnapshot();
    await other.answer({ status: 'ok' });
    render(signOutButton());
    signOut();
    expect(sheet()).toBeNull();
  });
});

describe('when its page is gone and there is no room to keep it', () => {
  it('is said on every owner page and on the page for a cut, until there is room', async () => {
    const full = noRoomForSales();
    vi.stubGlobal('fetch', vi.fn(async () => new Response()));
    // The last test's look at the internet may still be going, and `catchUp` would join it.
    await catchUp();
    const { close } = await otherTab(12);
    close();
    render(createElement(OwnerBar, null, null));
    render(createElement(OfflineCounter));
    expect(screen.queryByText('1 sale needs a look.')).toBeNull();
    await act(() => catchUp());
    await screen.findByText('1 sale needs a look.');
    expect(screen.getByText('We don’t know if this payment reached us: ₹120 by cash for order 12.')).toBeTruthy();
    expect(screen.getByText(/Write it on paper now, and don’t ask the guest to pay again\./)).toBeTruthy();
    expect(offers()).toBe(0);
    full.mockRestore();
    await act(() => catchUp());
    await waitFor(() => expect(screen.queryByText(/We don’t know if this payment/)).toBeNull());
    expect(offers()).toBe(0);
  });
});

it('says nothing of a payment another restaurant is taking', async () => {
  const other = await otherTab(12);
  expect(other.readSales()).toMatchObject({ paying: [{ id: 'k' }], elsewhere: 0 });
  localStorage.setItem('menuontv.counter.snapshot', JSON.stringify({ etag: null, snapshot: snapshot({ restaurantId: 'r2' }) }));
  expect(other.readSales()).toMatchObject({ paying: [], elsewhere: 1 });
});
