// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeLocks, keepSnapshot } from '@/features/orders/offline/fixtures';

/** Our server answers everything with a fault, while the internet works (MT-118): the counter goes on as in a cut. */

const FAULT = { status: 500, body: { success: false, error: 'Something went wrong. Try again.' } };
const NOBODY = { status: 401, body: { success: false, error: 'Nobody is in here.', code: 'nobody-in' } };
let isDown: boolean;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.useFakeTimers({ toFake: ['performance'] });
  localStorage.clear();
  sessionStorage.clear();
  fakeLocks();
  window.location.hash = '#order';
  isDown = true;
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/order-sw.js') return new Response('');
    const { status, body } = isDown ? FAULT : url.endsWith('/visit') ? { status: 200, body: { success: true, data: null } } : NOBODY;
    return new Response(JSON.stringify(body), { status });
  });
  keepSnapshot({ isOwner: false, canDiscount: false, canSortOut: false, personId: undefined, counter: { id: 'c1', people: [{ id: 'm', name: 'Meera', job: 'manager', canSortOut: true }, { id: 'r', name: 'Ravi', job: 'cashier', canSortOut: false }] } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('takes a name alone once our server can’t check a PIN, and asks for a PIN again once it can', async () => {
  const { catchUp, setInternet } = { ...(await import('@/features/orders/offline')), ...(await import('@/features/orders/offline/internet')) };
  const { WhoSells } = await import('./who-sells');
  setInternet(true);
  render(createElement(WhoSells));
  fireEvent.click(screen.getByRole('button', { name: /^Ravi/ }));
  for (const digit of ['3', '5', '8', '1']) fireEvent.click(screen.getByText(digit, { selector: 'button' }));
  await screen.findByText(/so no PIN/, undefined, { timeout: 8_000 });
  fireEvent.click(screen.getByRole('button', { name: /^Ravi/ }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: /Switch/ })).toBeTruthy();
  // It looks again while it is still down: nobody is sent back to a PIN.
  await act(catchUp);
  expect(screen.queryByRole('dialog')).toBeNull();
  isDown = false;
  // Not at the first answer: it has to work for a minute.
  await act(catchUp);
  expect(screen.queryByRole('dialog')).toBeNull();
  vi.advanceTimersByTime(60_000);
  await act(catchUp);
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(screen.queryByText(/so no PIN/)).toBeNull();
}, 20_000);
