// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, test, vi } from 'vitest';
import type { GuestOrder } from '../../contract';
import { order } from './fixtures';
import { orderWords, payLine } from './order-copy';
import { StatusPage } from './status-page';

const live = vi.hoisted(() => ({ order: null as unknown }));
vi.mock('./use-live-order', () => ({ useLiveOrder: () => ({ order: live.order, broughtBack: false, gone: false, reconnecting: false, show: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const upi = { id: 'chaipoint@okhdfcbank', amount: '340.00', link: 'upi://pay?pa=chaipoint%40okhdfcbank&am=340.00' };
const show = (changes: Partial<GuestOrder>): void => {
  live.order = order({ totalPaise: 34_000, ...changes });
  render(createElement(StatusPage, { secret: 's'.repeat(43) }));
};
const pay = (): HTMLElement | null => screen.queryByRole('link', { name: 'Pay ₹340 by UPI' });
const isMain = (name: string): boolean => screen.getByRole('button', { name }).className === 'od-primary';

test.each<[string, Partial<GuestOrder>]>([
  ['being made', { state: 'preparing', upi }],
  ['ready', { state: 'ready', upi }],
  ['served and not paid', { state: 'completed', service: 'dine-in', table: 'Table 4', upi }],
])('an order that is %s shows the link, the ID and the amount on its slip', (_, changes) => {
  show(changes);
  expect(pay()?.getAttribute('href')).toBe(upi.link);
  expect(pay()?.closest('.od-slip')).toBeTruthy();
  expect([...document.querySelectorAll('.od-upi-text')].map((element) => element.textContent)).toEqual([upi.id, '340.00']);
  // The slip can be a long way down.
  const way = screen.getByRole('link', { name: 'See how to pay ₹340' }).getAttribute('href');
  expect(document.querySelector(way ?? '')?.contains(pay())).toBe(true);
  expect(screen.getByText('Paid? Show the staff. They’ll mark it here.')).toBeTruthy();
});

it('comes under the headline when it is paid for first', () => {
  show({ awaitingPayment: true, upi });
  expect(screen.getByRole('heading', { name: 'Pay ₹340 now.' })).toBeTruthy();
  expect(screen.getAllByRole('link', { name: 'Pay ₹340 by UPI' })).toHaveLength(1);
  expect(pay()?.closest('.od-status-top')).toBeTruthy();
  expect(screen.queryByRole('link', { name: /See how to pay/ })).toBeNull();
});

it('is the page’s one main button', () => {
  show({ state: 'preparing', upi });
  expect(isMain('Turn on sound')).toBe(false);
  cleanup();
  show({ state: 'preparing' });
  expect(isMain('Turn on sound')).toBe(true);
});

it('leaves the page as it is without a UPI ID', () => {
  show({ state: 'preparing' });
  expect(pay()).toBeNull();
  expect(screen.queryByRole('link', { name: /See how to pay/ })).toBeNull();
  expect(screen.queryByText(/UPI/)).toBeNull();
  expect(screen.getByText('Pay at the counter.')).toBeTruthy();
});

it('says nothing about being paid after the link is tapped', () => {
  show({ state: 'preparing', upi });
  const before = document.body.textContent;
  pay()?.addEventListener('click', (event) => event.preventDefault());
  fireEvent.click(pay()!);
  expect(document.body.textContent).toBe(before);
});

it('copies the ID, and only the number of the amount', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  show({ state: 'preparing', upi });
  fireEvent.click(screen.getByRole('button', { name: 'Copy the UPI ID' }));
  await screen.findByText('UPI ID copied.');
  fireEvent.click(screen.getByRole('button', { name: 'Copy the amount' }));
  await screen.findByText('Amount copied.');
  expect(writeText.mock.calls).toEqual([[upi.id], ['340.00']]);
});

it('says what to do when the phone doesn’t let it copy', async () => {
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: undefined }));
  show({ state: 'preparing', upi });
  fireEvent.click(screen.getByRole('button', { name: 'Copy the UPI ID' }));
  await screen.findByText('Your phone didn’t let us copy it. Press and hold it instead.');
  expect(screen.queryByText('Copied')).toBeNull();
});

it('says that it can be paid here, beside where it always could', () => {
  expect(payLine(order({ upi }))).toBe('Pay here, or at the counter.');
  expect(payLine(order({ service: 'dine-in', table: 'Table 4', upi }))).toBe('Pay here, or pay the staff when you’re ready.');
  expect(orderWords(order({ awaitingPayment: true, totalPaise: 34_000, upi })).title).toBe('Pay now: order 42');
});
