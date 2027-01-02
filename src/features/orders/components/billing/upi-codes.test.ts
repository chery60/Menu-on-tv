// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AmountToPay } from '../../billing-contract';
import type { TabHere } from '../../offline';
import { fakeLocks, keepSnapshot } from '../../offline/fixtures';
import type { OrderRow } from '../../setup-contract';
import { UPI_LOCKED } from '../../upi';
import { plainStyle } from '../plain-style';
import { PayHere } from '../offline/pay-here';
import { Receipt } from './receipt';
import { TakePayment } from './take-payment';
import { UpiSettings } from './upi-settings';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));
// Its squares are tested on their own. Here a code is what it says.
vi.mock('@/lib/qr-path', () => ({ qrPath: (text: string) => ({ size: 1, path: text }) }));

let sees: (isIntersecting: boolean) => void = () => undefined;
const bring = vi.fn();
beforeEach(() => {
  vi.stubGlobal('getComputedStyle', plainStyle);
  bring.mockClear();
  HTMLElement.prototype.scrollIntoView = bring;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(tell: (entries: readonly { readonly isIntersecting: boolean }[]) => void) {
        sees = (isIntersecting) => act(() => tell([{ isIntersecting }]));
      }
      observe = () => undefined;
      disconnect = () => undefined;
    },
  );
  localStorage.clear();
  fakeLocks();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.stubGlobal('fetch', vi.fn(async () => new Response()));
});
afterEach(cleanup);

const upi = { id: 'chaipoint@okhdfcbank', name: 'Chai Point' };
const WAITS = 'The QR code shows when the amount is right.';
/** What the code on the page says, or null when there is none. */
const code = (): Record<string, string> | null => {
  const link = document.querySelector('svg[role=img] path')?.getAttribute('d');
  return link ? Object.fromEntries(new URLSearchParams(link.split('?')[1])) : null;
};
const tap = (name: string | RegExp): boolean => fireEvent.click(screen.getByRole('button', { name, hidden: true }));
const type = (name: string | RegExp, value: string): boolean => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const row = (number: number, totalPaise: number, table: string | null = null) => ({ orderId: `o${number}`, number, table, placedAt: `2027-01-01T0${number % 10}:00:00.000Z`, totalPaise, dishes: [] }) as unknown as OrderRow;

const sheet = (orders: readonly OrderRow[], more: object = {}) =>
  render(createElement(TakePayment, { title: 'Payment', orders, slips: new Map(), canDiscount: true, payTo: { upi, timeZone: 'Asia/Kolkata' }, take: vi.fn(), loadSlip: vi.fn(), onClose: vi.fn(), onLeave: vi.fn(), ...more }));

it('shows a code for exactly what is due once UPI is picked, and none for cash or card', () => {
  sheet([row(42, 34_000)]);
  expect(code()).toBeNull();
  tap('UPI');
  expect(code()).toMatchObject({ pa: upi.id, pn: upi.name, am: '340.00', cu: 'INR', mode: '01', tn: 'Order 42' });
  expect(screen.getByRole('img', { name: 'QR code to pay ₹340 by UPI', hidden: true })).toBeTruthy();
  tap('Card');
  expect(code()).toBeNull();
  expect(screen.queryByText(WAITS)).toBeNull();
});

it('follows a discount, and shows no code while the discount isn’t finished', () => {
  sheet([row(42, 34_000)]);
  tap('UPI');
  tap('Give a discount');
  expect(code()).toBeNull();
  expect(screen.getByText(WAITS)).toBeTruthy();
  type('Percent off', '10');
  // Record is off until there is a reason, and the total isn't discounted yet.
  expect(code()).toBeNull();
  type('What it’s for', 'Regular guest');
  expect(code()).toMatchObject({ am: '306.00' });
  type('Percent off', '100');
  expect(code()).toBeNull();
  expect(screen.queryByText(WAITS)).toBeNull();
});

it('is for the UPI part of a mix, and only once the mix adds up', () => {
  sheet([row(42, 30_600)]);
  tap('A mix');
  type('Cash', '100');
  expect(screen.queryByText(WAITS)).toBeNull();
  for (const typed of ['2', '20', '207']) {
    type('UPI', typed);
    expect(code()).toBeNull();
    expect(screen.getByText(WAITS)).toBeTruthy();
  }
  type('UPI', '206');
  expect(code()).toMatchObject({ am: '206.00' });
  expect(screen.getByText('Scan to pay ₹206 by UPI')).toBeTruthy();
});

it('is one code for a table’s orders, and leaves out one that isn’t ticked', () => {
  sheet([row(41, 10_000, 'Table 4'), row(42, 24_000, 'Table 4')]);
  tap('UPI');
  expect(code()).toMatchObject({ am: '340.00', tn: 'Table 4, orders 41, 42' });
  fireEvent.click(screen.getByRole('checkbox', { name: /Order 41/, hidden: true }));
  expect(code()).toMatchObject({ am: '240.00', tn: 'Order 42' });
  fireEvent.click(screen.getByRole('checkbox', { name: /Order 42/, hidden: true }));
  expect(code()).toBeNull();
});

it('comes into view when UPI is picked, and never while someone types', () => {
  sheet([row(42, 34_000)]);
  tap('UPI');
  expect(bring).toHaveBeenCalled();
  tap('A mix');
  bring.mockClear();
  type('Cash', '100');
  type('UPI', '240');
  expect(code()).toMatchObject({ am: '240.00' });
  expect(bring).not.toHaveBeenCalled();
  // It makes the foot taller: the field being typed in stays clear of it.
  screen.getByLabelText('UPI').focus();
  sees(false);
  expect(bring.mock.contexts).toEqual([screen.getByLabelText('UPI')]);
  bring.mockClear();
  tap('Show the QR code');
  expect(bring).toHaveBeenCalledOnce();
  sees(true);
  expect(screen.queryByRole('button', { name: 'Show the QR code', hidden: true })).toBeNull();
});

it('isn’t recorded by Enter in a field, which shows the code and moves on to Record', () => {
  const take = vi.fn();
  sheet([row(42, 34_000)], { take });
  tap('A mix');
  type('Cash', '100');
  type('UPI', '240');
  expect(fireEvent.keyDown(screen.getByLabelText('UPI'), { key: 'Enter' })).toBe(false);
  expect(bring).toHaveBeenCalled();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Record ₹340', hidden: true }));
  expect(take).not.toHaveBeenCalled();
  tap('Cash');
  expect(fireEvent.keyDown(screen.getByLabelText(/Cash they gave/, { selector: 'input' }), { key: 'Enter' })).toBe(true);
});

it('goes when the amount was refused as out of date', async () => {
  sheet([row(42, 34_000)], { take: vi.fn().mockResolvedValue({ status: 'error', message: 'The total is now ₹300. Check it, then tap again.' }) });
  tap('UPI');
  tap('Record ₹340');
  await screen.findByRole('button', { name: 'Show what changed', hidden: true });
  expect(code()).toBeNull();
  // Why it went is where it was.
  expect(screen.getAllByText('The total is now ₹300. Check it, then tap again.')).toHaveLength(1);
  expect(screen.queryByText(WAITS)).toBeNull();
});

it('is not there without a UPI ID, and nothing takes its place', () => {
  sheet([row(42, 34_000)], { payTo: null });
  tap('UPI');
  expect(code()).toBeNull();
  expect(screen.queryByText(WAITS)).toBeNull();
  expect(screen.queryByText(/sound box/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Record ₹340', hidden: true })).toHaveProperty('disabled', false);
});

it('is made on the device without internet, with the order’s own reference', () => {
  const tab = { id: 'KTP-1', title: 'Order KTP-1', totalPaise: 34_000, orders: [{ ...row(1, 34_000), number: null, ref: 'KTP-1', lines: [] }] } as unknown as TabHere;
  keepSnapshot({ upi });
  render(createElement(PayHere, { tab }));
  tap('UPI');
  expect(code()).toMatchObject({ am: '340.00', tr: 'KTP-1', tn: 'Order KTP-1' });
});

it('shows none from a copy without a UPI ID', () => {
  keepSnapshot();
  render(createElement(PayHere, { tab: { id: 'o1', title: 'Order 1', totalPaise: 100, orders: [row(1, 100)] } as unknown as TabHere }));
  tap('UPI');
  expect(code()).toBeNull();
});

it('is drawn under its words on the amount to pay', () => {
  const amount: AmountToPay = { restaurant: { name: 'Chai Point', address: '', phone: '', footer: '' }, table: null, orderNumbers: [42], lines: [], totalPaise: 34_000, at: '2027-01-01T07:00:00.000Z', timeZone: 'Asia/Kolkata' };
  const { rerender } = render(createElement(Receipt, { ...amount, number: null, payLink: 'upi://pay?am=340.00' }));
  expect(screen.getByText('Scan to pay ₹340 by UPI').nextElementSibling?.tagName.toLowerCase()).toBe('svg');
  expect(code()).toEqual({ am: '340.00' });
  rerender(createElement(Receipt, { ...amount, number: null }));
  expect(code()).toBeNull();
});

const setup = (more: object = {}) => {
  const save = vi.fn().mockResolvedValue({ status: 'ok', message: 'Saved.' });
  const props = { upi: null, restaurantName: 'Chai Point', canSet: true, save, ...more };
  const { rerender } = render(createElement(UpiSettings, props));
  return { save, now: (changes: object) => rerender(createElement(UpiSettings, { ...props, ...changes })) };
};

it('saves the ID with the restaurant’s name filled in, then shows a code to check with no amount', async () => {
  const { save, now } = setup();
  expect(screen.getByLabelText('Name guests see')).toHaveProperty('value', 'Chai Point');
  expect(code()).toBeNull();
  type('UPI ID', upi.id);
  expect(code()).toBeNull();
  tap('Save');
  await waitFor(() => expect(save).toHaveBeenCalledWith(upi));
  now({ upi });
  expect(code()).toEqual({ pa: upi.id, pn: upi.name, mode: '01' });
  expect(bring).toHaveBeenCalledOnce();
  // What is typed next isn't what guests get yet.
  type('UPI ID', 'other@upi');
  expect(code()).toMatchObject({ pa: upi.id });
});

it('asks before removing it, says it is gone and empties the form', async () => {
  const { save, now } = setup({ upi: { id: upi.id, name: 'Old name' }, save: undefined });
  now({ upi: { id: upi.id, name: 'Old name' }, save });
  save.mockResolvedValue({ status: 'ok', message: 'Removed. Guests pay at the counter.' });
  tap('Remove the UPI ID');
  expect(save).not.toHaveBeenCalled();
  tap('Remove it');
  await waitFor(() => expect(save).toHaveBeenCalledWith(null));
  now({ upi: null, save });
  await screen.findByText('Removed. Guests pay at the counter.');
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Pay by UPI.' })));
  expect(screen.getByLabelText('UPI ID')).toHaveProperty('value', '');
  expect(screen.getByLabelText('Name guests see')).toHaveProperty('value', 'Chai Point');
  expect(code()).toBeNull();
});

it('says why it can’t be set yet instead of the fields, and still lets a saved one be removed', () => {
  const { now } = setup({ canSet: false });
  expect(screen.getByText(UPI_LOCKED)).toBeTruthy();
  expect(screen.queryByLabelText('UPI ID')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  now({ canSet: false, upi });
  expect(screen.getByText(UPI_LOCKED)).toBeTruthy();
  expect(screen.queryByLabelText('UPI ID')).toBeNull();
  expect(screen.getByRole('button', { name: 'Remove the UPI ID' })).toBeTruthy();
});
