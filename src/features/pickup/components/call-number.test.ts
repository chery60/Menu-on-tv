// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { plainStyle } from '@/features/orders/components/plain-style';
import { CallNumber } from './call-number';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const NOW = Date.parse('2027-01-01T08:00:00.000Z');
const ok = { status: 'ok' } as const;
const actions = { callNumberAction: vi.fn(async () => ok), collectNumberAction: vi.fn(async () => ok), moveOrderAction: vi.fn(async () => ok) };
const typed57 = { number: 57, readyAt: NOW - 3 * 60_000, orderId: null };
const order12 = { number: 12, readyAt: NOW - 10_000, orderId: 'o12' };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.stubGlobal('getComputedStyle', plainStyle);
  vi.stubGlobal('fetch', vi.fn(async () => new Response()));
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(cleanup);

const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const tap = (name: string | RegExp): Promise<void> => act(async () => void fireEvent.click(button(name)));
const number = (): string => (screen.getByLabelText('Number') as HTMLInputElement).value;
const props = (showing: readonly { number: number; readyAt: number; orderId: string | null }[] = []) => ({ showing, owed: { o12: 34_000 }, now: NOW, hasTv: true, canTurnOn: false, isTvOn: true, actions });
async function open(showing?: Parameters<typeof props>[0]) {
  const { rerender } = render(createElement(CallNumber, props(showing)));
  await tap('Call a number');
  return (next: Parameters<typeof props>[0]): void => rerender(createElement(CallNumber, props(next)));
}

it('takes digits only, four at most, from its own keys and from a keyboard', async () => {
  await open();
  await tap('0');
  expect(number()).toBe('');
  for (const digit of ['5', '0', '7', '1', '9']) await tap(digit);
  expect(number()).toBe('5071');
  await tap('Delete the last digit');
  expect(number()).toBe('507');
  fireEvent.change(screen.getByLabelText('Number'), { target: { value: 'Asha 98200 12345' } });
  expect(number()).toBe('9820');
});

it('shows a number on the TV, says so, and is ready for the next', async () => {
  await open();
  expect(button('Show on TV')).toHaveProperty('disabled', true);
  await tap('5');
  await tap('7');
  await tap('Show on TV');
  expect(actions.callNumberAction).toHaveBeenCalledWith(57);
  expect(screen.getByText('57 shows on the TV in a few seconds.')).toBeTruthy();
  expect(number()).toBe('');
});

it('says so when no TV that shows numbers is on, and promises nothing', async () => {
  const { rerender } = render(createElement(CallNumber, { ...props(), isTvOn: false }));
  await tap('Call a number');
  expect(screen.getByText('No TV with ready numbers is on right now. Turn it on, or call the number out.')).toBeTruthy();
  await tap('7');
  await tap('Show on TV');
  expect(screen.getByText('7 shows if the TV comes on within 15 minutes.')).toBeTruthy();
  expect(screen.queryByText(/in a few seconds|On the TV now/)).toBeNull();
  rerender(createElement(CallNumber, props()));
  expect(screen.getByText('7 shows on the TV in a few seconds.')).toBeTruthy();
  expect(screen.queryByText(/No TV with|if the TV comes on/)).toBeNull();
});

it('stays open with what was typed when ready numbers are turned off meanwhile, says so, and has no button after', async () => {
  const { rerender } = render(createElement(CallNumber, props()));
  await tap('Call a number');
  await tap('5');
  rerender(createElement(CallNumber, { ...props(), hasTv: false, isTvOn: false }));
  expect(screen.getByText('Ready numbers were turned off for the TV. Call the number out, or ask an owner to turn them on.')).toBeTruthy();
  rerender(createElement(CallNumber, { ...props(), hasTv: false, canTurnOn: true, isTvOn: false }));
  expect(screen.getByText('Ready numbers were turned off for the TV. Call the number out, or turn them on again under TVs.')).toBeTruthy();
  expect(screen.queryByText(/ask an owner/)).toBeNull();
  expect(number()).toBe('5');
  expect(button('Show on TV')).toHaveProperty('disabled', true);
  expect(screen.queryByText(/Waiting for the TV/)).toBeNull();
  const sheet = screen.getByRole('dialog');
  await tap('Close');
  // jsdom has no dialogs, so the browser's own event is sent by hand.
  fireEvent(sheet, new Event('close'));
  expect(screen.queryByRole('button', { name: 'Call a number' })).toBeNull();
});

it('keeps the number and says why when there is no internet', async () => {
  actions.callNumberAction.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await open();
  await tap('8');
  await tap('Show on TV');
  expect(screen.getByRole('alert').textContent).toBe('The TV can’t get this until the internet is back.');
  expect(number()).toBe('8');
});

it('lists what is up, takes a typed number and an order down each in its own way, and brings one back', async () => {
  const show = await open([order12, typed57]);
  const rows = within(screen.getByRole('list')).getAllByRole('listitem').map((row) => row.textContent);
  expect(rows).toEqual(['12Order, just now, ₹340 not paidCollected', '57Called 3 min agoCollected']);
  await tap('Collected, 57');
  expect(actions.collectNumberAction).toHaveBeenCalledWith(57);
  await tap('Collected, 12');
  expect(actions.moveOrderAction).toHaveBeenCalledWith({ type: 'complete', orderId: 'o12' });
  show([]);
  expect(screen.getByText(/12 is off the TV/).textContent).toBe('12 is off the TV.₹340 not paid.');
  await tap('Undo');
  expect(actions.moveOrderAction).toHaveBeenLastCalledWith({ type: 'reopen', orderId: 'o12' });
});
