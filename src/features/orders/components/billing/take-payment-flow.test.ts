// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeLocks, keepSnapshot } from '../../offline/fixtures';
import type { PayRequest } from '../../settle';
import type { OrderRow } from '../../setup-contract';
import { TakePayment } from './take-payment';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

beforeEach(() => {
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
  vi.stubGlobal('fetch', vi.fn(async () => new Response()));
});
afterEach(cleanup);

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
  await screen.findByText(/didn’t reach us/);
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

it('leaves the page alone after a refusal until someone asks what changed, or closes it', async () => {
  show(vi.fn().mockResolvedValue({ status: 'error', message: 'Table 4 has another order, 2.' }));
  tap('Cash');
  fireEvent.change(screen.getByLabelText(/Cash they gave, to work out/), { target: { value: '500' } });
  tap('Record ₹100');
  await screen.findByText('Table 4 has another order, 2.');
  expect(router.refresh).not.toHaveBeenCalled();
  tap('Show what changed');
  await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  expect(screen.getByLabelText(/Cash they gave, to work out/)).toHaveProperty('value', '500');
  tap('Close');
  fireEvent(screen.getByRole('dialog', { hidden: true }), new Event('close'));
  await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(2));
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
  await screen.findByText(/didn’t reach us/);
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
