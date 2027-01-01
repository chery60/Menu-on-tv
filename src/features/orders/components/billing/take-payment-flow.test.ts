// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeLocks, keepSnapshot } from '../../offline/fixtures';
import { setInternet } from '../../offline/internet';
import type { PayRequest } from '../../settle';
import type { OrderRow } from '../../setup-contract';
import { LATE_TAP_MS } from '../studio/show-changes';
import { plainStyle } from '../plain-style';
import { TakePayment } from './take-payment';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

beforeEach(() => {
  vi.stubGlobal('getComputedStyle', plainStyle);
  localStorage.clear();
  fakeLocks();
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  window.scrollTo = () => undefined;
  // There is internet; only the payment's own answer gets lost.
  setInternet(true);
  vi.stubGlobal('fetch', vi.fn(async () => new Response()));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const row = (number: number): OrderRow => ({ orderId: `o${number}`, number, totalPaise: 10_000, dishes: [{ text: '1 × Masala dosa', note: '', unavailable: false }] }) as unknown as OrderRow;
const bill = { billId: 'b1', number: 7, totalPaise: 10_000 };
const tap = (name: string | RegExp): boolean => fireEvent.click(screen.getByRole('button', { name, hidden: true }));
const ready = (): Promise<void> => waitFor(() => expect(screen.getByRole('button', { name: 'Record ₹100', hidden: true })).toHaveProperty('disabled', false));
const show = (take: (request: PayRequest) => Promise<object>, orders = [row(1)]) =>
  render(createElement(TakePayment, { title: 'Payment', orders, slips: new Map(), canDiscount: true, take: take as never, loadSlip: vi.fn(), onClose: vi.fn(), onLeave: vi.fn() }));

it('sends the same payment again with the same key, and a different one with another', async () => {
  const take = vi.fn().mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ status: 'error', message: 'Order 1 is already paid.' });
  show(take);
  tap('Cash');
  tap('Record ₹100');
  await screen.findByText('We got no answer. Check the internet, then try again.');
  await ready();
  tap('Record ₹100');
  await waitFor(() => expect(take).toHaveBeenCalledTimes(2));
  await ready();
  tap('UPI');
  tap('Record ₹100');
  await screen.findByText('Order 1 is already paid.');
  const keys = take.mock.calls.map(([request]) => (request as PayRequest).key);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

const isMain = (name: string): boolean => screen.getByRole('button', { name, hidden: true }).className.includes('bg-chilli');

describe('after a refusal', () => {
  const REFUSAL = 'Table 4 has another order, 2. Check the new total, then take the payment.';
  const take = vi.fn();
  const refused = async (orders = [row(1)], message = REFUSAL) => {
    take.mockResolvedValue({ status: 'error', message });
    const props = { title: 'Payment', slips: new Map(), canDiscount: true, take: take as never, loadSlip: vi.fn(), onClose: vi.fn(), onLeave: vi.fn() };
    const { rerender } = render(createElement(TakePayment, { ...props, orders }));
    tap('Cash');
    fireEvent.change(screen.getByLabelText(/Cash they gave, to work out/), { target: { value: '500' } });
    tap(/^Record/);
    await screen.findByText(message);
    await screen.findByRole('button', { name: 'Show what changed', hidden: true });
    return (now: OrderRow[]): void => rerender(createElement(TakePayment, { ...props, orders: now }));
  };

  it('leaves the page alone until someone asks what changed, or closes it', async () => {
    await refused();
    expect(router.refresh).not.toHaveBeenCalled();
    tap('Show what changed');
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    expect(screen.getByLabelText(/Cash they gave, to work out/)).toHaveProperty('value', '500');
    tap('Close');
    fireEvent(screen.getByRole('dialog', { hidden: true }), new Event('close'));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(2));
  });

  it('puts what changed before the old amount, then says the new total instead of the refusal', async () => {
    const refresh = await refused();
    expect([isMain('Show what changed'), isMain('Record ₹100')]).toEqual([true, false]);
    screen.getByRole('button', { name: 'Show what changed', hidden: true }).focus();
    tap('Show what changed');
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    refresh([row(1), row(2)]);
    const news = await screen.findByText('Table 4 has another order, 2. This is the new total, ₹200. It was ₹100.');
    expect(news.closest('[role=status]')).toBeTruthy();
    expect(document.activeElement).toBe(news);
    expect(screen.queryByText(REFUSAL)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show what changed', hidden: true })).toBeNull();
    expect(isMain('Record ₹200')).toBe(true);
    // The total moves on with what staff change next, so it isn't news any more.
    fireEvent.click(screen.getByRole('checkbox', { name: /Order 2/, hidden: true }));
    expect(screen.queryByText(/This is the new total/)).toBeNull();
  });

  it('gives the keyboard to "Show what changed", and leaves it where someone is typing', async () => {
    await refused();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Show what changed', hidden: true })));
    expect(document.activeElement?.hasAttribute('tabindex')).toBe(false);
    screen.getByLabelText(/Cash they gave, to work out/).focus();
    tap('Record ₹100');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Show what changed', hidden: true })).toBeTruthy());
    expect(document.activeElement).toBe(screen.getByLabelText(/Cash they gave, to work out/));
  });

  it('takes no payment for half a second after the new total, by finger or key, while the rest works at once', async () => {
    const refresh = await refused([row(1), row(2)]);
    tap('Show what changed');
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    refresh([row(2)]);
    await screen.findByText(/This is the new total/);
    tap('Record ₹100');
    // Enter in a field, or on the button.
    fireEvent.submit(screen.getByRole('button', { name: 'Record ₹100', hidden: true }).closest('form')!);
    expect(take).toHaveBeenCalledOnce();
    // Nothing went out, so the news stays, and nothing looks off.
    expect(screen.getByText(/This is the new total/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Record ₹100', hidden: true })).toHaveProperty('disabled', false);
    tap('UPI');
    expect(screen.getByRole('button', { name: 'UPI', hidden: true }).getAttribute('aria-pressed')).toBe('true');
    await new Promise((done) => setTimeout(done, LATE_TAP_MS));
    tap('Record ₹100');
    await waitFor(() => expect(take).toHaveBeenCalledTimes(2));
  });

  it('says that the total is still the same, and why it was refused', async () => {
    await refused();
    tap('Show what changed');
    await screen.findByText('Table 4 has another order, 2. The total is still ₹100.');
    expect(isMain('Record ₹100')).toBe(true);
  });

  it.each([
    ['Order 1 is already paid. Open Bills to see how.', 'Order 1 is already paid. Open Bills to see how. This is the new total, ₹100. It was ₹200.'],
    ['The total is now ₹100. Check it, then tap again.', 'This is the new total, ₹100. It was ₹200.'],
  ])('keeps why it was refused, not what to check: %s', async (message, news) => {
    const refresh = await refused([row(1), row(2)], message);
    tap('Show what changed');
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    refresh([row(2)]);
    await screen.findByText(news);
  });

  it('says that it is getting it, and keeps the button when it can’t', async () => {
    await refused();
    let fail: (error: Error) => void = () => undefined;
    const answer = new Promise((_, reject) => (fail = reject));
    vi.stubGlobal('fetch', vi.fn(() => answer));
    tap('Show what changed');
    await screen.findByRole('button', { name: 'Getting what changed', hidden: true });
    expect(screen.getByText('Getting what changed.').closest('[role=status]')).toBeTruthy();
    fail(new TypeError('offline'));
    // It asks twice before it says so.
    await screen.findByText('We can’t get it now. Check the internet, then try again.', undefined, { timeout: 4_000 });
    expect(isMain('Show what changed')).toBe(true);
    expect(screen.getByText(REFUSAL)).toBeTruthy();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('doesn’t blame the internet when it’s our server that fails', async () => {
    await refused();
    keepSnapshot();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(null, { status: url.startsWith('/api/') ? 500 : 200 })));
    tap('Show what changed');
    await screen.findByText('MenuOnTV is down. Your internet is fine. Try again in a minute.', undefined, { timeout: 6_000 });
    expect(screen.queryByText(/Check the internet/)).toBeNull();
    expect(router.refresh).not.toHaveBeenCalled();
  }, 10_000);

  it('moves on to why when nothing is left to pay', async () => {
    const refresh = await refused();
    screen.getByRole('button', { name: 'Show what changed', hidden: true }).focus();
    tap('Show what changed');
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    refresh([]);
    await screen.findByText('Nothing is left to pay here.');
    await waitFor(() => expect(document.activeElement?.textContent).toBe(REFUSAL));
  });
});

it('lists what is paid as paid at once', async () => {
  show(vi.fn().mockResolvedValue({ status: 'ok', bill }));
  tap('Cash');
  tap('Record ₹100');
  await screen.findByText('Bill 7');
  expect(router.refresh).toHaveBeenCalledOnce();
});

it('still says why a payment was refused when nothing is left to pay', async () => {
  const take = vi.fn().mockResolvedValue({ status: 'error', message: 'Order 1 is already paid.' });
  const { rerender } = show(take);
  tap('Cash');
  tap('Record ₹100');
  await screen.findByText('Order 1 is already paid.');
  rerender(createElement(TakePayment, { title: 'Payment', orders: [], slips: new Map(), canDiscount: true, take: take as never, loadSlip: vi.fn(), onClose: vi.fn(), onLeave: vi.fn() }));
  expect(screen.getByText('Nothing is left to pay here.')).toBeTruthy();
  expect(screen.getByText('Order 1 is already paid.')).toBeTruthy();
});

it('can’t be closed while the payment is on its way, then moves on to Done', async () => {
  let answer: (state: object) => void = () => undefined;
  show(() => new Promise((resolve) => (answer = resolve)));
  tap('Cash');
  tap('Record ₹100');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Close', hidden: true })).toHaveProperty('disabled', true));
  answer({ status: 'ok', bill });
  const done = await screen.findByRole('button', { name: 'Done', hidden: true });
  await waitFor(() => expect(document.activeElement).toBe(done));
  expect(screen.getByText('Bill 7')).toBeTruthy();
});

it.each([false, true])('offers a new order after a payment only while ordering is on (off: %s)', async (isOff) => {
  render(createElement(TakePayment, { title: 'Payment', orders: [row(1)], slips: new Map(), canDiscount: true, take: vi.fn().mockResolvedValue({ status: 'ok', bill }), loadSlip: vi.fn(), onClose: vi.fn(), onLeave: vi.fn(), isOff }));
  tap('Cash');
  tap('Record ₹100');
  await screen.findByText('Bill 7');
  expect(screen.queryByRole('link', { name: 'New order', hidden: true }) === null).toBe(isOff);
});

it('offers no way off the page while the payment is on its way, and asks before the page is closed', async () => {
  const leaves = (): boolean => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  let answer: (state: object) => void = () => undefined;
  show(() => new Promise((resolve) => (answer = resolve)));
  expect(leaves()).toBe(false);
  tap('Cash');
  tap('Record ₹100');
  await screen.findByText('Recording. Keep this page open.');
  expect(screen.queryAllByRole('link', { hidden: true })).toEqual([]);
  expect(screen.getByRole('button', { name: 'UPI', hidden: true }).closest('[inert]')).toBeTruthy();
  expect(leaves()).toBe(true);
  answer({ status: 'error', message: 'No.' });
  await screen.findByText('Show or print the amount first');
  expect(screen.queryByText('Recording. Keep this page open.')).toBeNull();
  expect(leaves()).toBe(false);
});

it('is saved here when its answer is lost, says so with the change to give, and doesn’t ask for it again', async () => {
  keepSnapshot();
  const take = vi.fn().mockRejectedValue(new TypeError('lost'));
  show(take);
  tap('Cash');
  fireEvent.change(screen.getByLabelText(/Cash they gave, to work out/), { target: { value: '500' } });
  tap('Record ₹100');
  await screen.findByText(/^Paid, slip [A-Z]{3}-1\.$/);
  expect(screen.getByText('We got no answer, so it’s saved on this device and sent by itself. Don’t take it again.')).toBeTruthy();
  expect(screen.getByText('Give ₹400 change.')).toBeTruthy();
  expect(take).toHaveBeenCalledOnce();
  expect(Object.keys(localStorage).filter((key) => key.startsWith('menuontv.sale.'))).toHaveLength(1);
});

it('asks to try again when the server itself failed: nothing was recorded', async () => {
  keepSnapshot();
  show(vi.fn().mockRejectedValue(Object.assign(new Error('Broke'), { digest: '1' })));
  tap('Cash');
  tap('Record ₹100');
  await screen.findByText('We got no answer. Check the internet, then try again.');
  expect(Object.keys(localStorage).filter((key) => key.startsWith('menuontv.sale.'))).toEqual([]);
});

it('offers the amount to print only without a discount', () => {
  show(vi.fn());
  expect(screen.queryByText('Show or print the amount first')).toBeTruthy();
  tap('Give a discount');
  expect(screen.queryByText('Show or print the amount first')).toBeNull();
});

it('doesn’t record cash that is less than what is due, and never asks for the amount', () => {
  show(vi.fn());
  const record = () => screen.getByRole('button', { name: 'Record ₹100', hidden: true });
  const cash = () => screen.getByLabelText(/Cash they gave, to work out/);
  tap('Cash');
  expect(record()).toHaveProperty('disabled', false);
  fireEvent.change(cash(), { target: { value: '50' } });
  expect(record()).toHaveProperty('disabled', true);
  expect(screen.getByText('₹50 short. Pick “A mix” for the rest.')).toBeTruthy();
  fireEvent.change(cash(), { target: { value: '5o0' } });
  expect(record()).toHaveProperty('disabled', true);
  expect(screen.getByText('Check the amount they gave.')).toBeTruthy();
  fireEvent.change(cash(), { target: { value: '100' } });
  expect(record()).toHaveProperty('disabled', false);
  fireEvent.change(cash(), { target: { value: ' ' } });
  expect(record()).toHaveProperty('disabled', false);
  fireEvent.change(cash(), { target: { value: '50' } });
  tap('UPI');
  expect(record()).toHaveProperty('disabled', false);
});
