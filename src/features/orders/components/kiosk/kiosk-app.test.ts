// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dish, menu } from '../guest/fixtures';
import { KioskApp } from './kiosk-app';

const dosa = dish({ id: 'dosa', name: 'Dosa', prices: [{ size: 'Half', paise: 8_000 }, { size: 'Full', paise: 14_000 }] });
const samosa = dish({ id: 'samosa', name: 'Samosa', prices: [{ size: '', paise: 3_000 }] });
const ended = menu([dosa, samosa], { source: 'kiosk', services: ['takeaway'] });
const onOffer: typeof ended = { ...ended, deals: [{ id: 'h', name: 'Half hour', dishes: [{ itemId: 'dosa', size: 'Half' }], dealPaise: 6_000, until: '12:30 pm' }] };
const sent = vi.fn<(order: unknown) => void>();
let served = onOffer;

beforeEach(() => {
  served = onOffer;
  vi.stubGlobal('IntersectionObserver', class { observe = vi.fn(); disconnect = vi.fn(); });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.stubGlobal('fetch', async (_url: string, { body }: RequestInit) => {
    if (body) sent(JSON.parse(String(body)));
    return Response.json({ success: true, data: body ? { number: 42 } : served, error: null });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const press = (name: string | RegExp): void => void fireEvent.click(screen.getAllByRole('button', { name })[0]);
const lineOf = (selector: string): string => document.querySelector(`${selector} .od-slip-line`)?.textContent?.trim() ?? '';

it('names the size and asks the menu price on both slips once a deal on that size has ended', async () => {
  render(createElement(KioskApp, { token: 'k' }));
  await screen.findByRole('button', { name: 'Start your order' });
  expect(lineOf('.ok-print')).toMatch(/^DosaHalf₹60 ?instead of ₹80/);
  press('Start your order');
  press('Add Dosa');
  press(/^Add to order/);
  expect(lineOf('.ok-side')).toMatch(/^DosaHalf₹60Half hour, instead of ₹80/);

  // The deal ends while the guest is choosing.
  served = ended;
  fireEvent(document, new Event('visibilitychange'));
  await screen.findAllByRole('alert');
  press('Add Samosa');
  expect(screen.getAllByRole('alert')[0].textContent).toBe('Prices changed while you were choosing. Check the new total, then order.');
  expect(lineOf('.ok-side')).toMatch(/^DosaHalf₹80(?!.*(instead|₹60))/);
  press('Place order for ₹110');
  await screen.findByText('Remember your number. Pay ₹110 at the counter when you collect it.');
  expect(sent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ seenTotalPaise: 11_000, lines: [expect.objectContaining({ itemId: 'dosa', size: 'Half', quantity: 1 }), expect.objectContaining({ itemId: 'samosa' })] }));

  // The next guest's first slip.
  press('Done');
  expect(lineOf('.ok-print')).toBe('DosaHalf₹80');
});
