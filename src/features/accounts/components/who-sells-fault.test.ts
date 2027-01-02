// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeLocks, keepSnapshot } from '@/features/orders/offline/fixtures';

const goTo = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/features/orders/components/offline/carry-on', async (original) => ({ ...(await original<typeof import('@/features/orders/components/offline/carry-on')>()), goTo }));

/** Our server answers everything with a fault, while the internet works (MT-118): the counter goes on as in a cut. */

const FAULT = { status: 500, body: { success: false, error: 'Something went wrong. Try again.' } };
const NOBODY = { status: 401, body: { success: false, error: 'Nobody is in here.', code: 'nobody-in' } };
let isDown: boolean;
let visits: number;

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
  visits = 0;
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/order-sw.js') return new Response('');
    if (url.endsWith('/visit')) visits += 1;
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

it('asks for a PIN as always after one fault alone, and sends nobody to the page for selling', async () => {
  const { checkInternet, isOurFault, setInternet } = await import('@/features/orders/offline/internet');
  const { CounterLock } = await import('./counter-lock');
  setInternet(true);
  const ravi = { userId: 'r', name: 'Ravi', job: 'cashier', hasPin: true } as const;
  const actions = { leave: vi.fn(async () => undefined), enter: vi.fn(), pickOwn: vi.fn(), pickByName: vi.fn(), tapped: vi.fn() };
  render(createElement(CounterLock, { restaurant: 'Chai Point', people: [ravi], here: ravi, actions }));
  const looking = checkInternet();
  // The first answer is a fault. It is asked again in a moment, and works then.
  await vi.waitFor(() => expect(visits).toBe(1));
  isDown = false;
  fireEvent.click(screen.getByRole('button', { name: /^Switch person/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Ravi/ }));
  expect(screen.getByText('7', { selector: 'button' })).toBeTruthy();
  await act(() => looking);
  expect(isOurFault()).toBe(false);
  expect(screen.getByText('7', { selector: 'button' })).toBeTruthy();
  expect([goTo.mock.calls.length, actions.pickByName.mock.calls.length]).toEqual([0, 0]);
}, 20_000);
