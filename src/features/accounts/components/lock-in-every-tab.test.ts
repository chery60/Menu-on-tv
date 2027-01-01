// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NameTag, PinAnswer } from '@/features/counter/contract';
import { fakeLocks, keepSnapshot, newTab, OUR_NOON, snapshot } from '@/features/orders/offline/fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

/** A lock holds in this whole browser (MT-118): in a cut our server can't hear of it, so a new tab, or the app opened again, would be open as the last person. */

const KEY = 'menuontv.counter.locked';
const ASHA = { id: 'asha', name: 'Asha', job: 'manager' as const, canSortOut: true };
const RAVI = { id: 'ravi', name: 'Ravi', job: 'cashier' as const, canSortOut: false };
const AT_COUNTER = { isOwner: false, canDiscount: true, canSortOut: true, personId: 'asha', counter: { id: 'c1', people: [ASHA, RAVI] } };
const tags: readonly NameTag[] = [ASHA, RAVI].map(({ id, name, job }) => ({ userId: id, name, job, hasPin: true }));

let answer: () => Response | Promise<Response>;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(OUR_NOON) });
  localStorage.clear();
  sessionStorage.clear();
  fakeLocks();
  window.location.hash = '#order';
  answer = () => Promise.reject(new TypeError('Failed to fetch'));
  vi.stubGlobal('fetch', async () => answer());
  // Each lock stays above any other dialog in its page. Here all tabs are in one page, so two would take turns for ever.
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  keepSnapshot(AT_COUNTER);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Screen = ReturnType<typeof within>;
const isLocked = (tab: Screen): boolean => tab.queryByRole('dialog', { name: 'Who’s here?' }) !== null;
const tap = (tab: Screen, name: RegExp): void => void fireEvent.click(tab.getByRole('button', { name }));

/** The page for selling in a tab of its own: its own memory, the same storage. A closed tab's `sessionStorage` is gone. */
async function openSelling(): Promise<Screen> {
  vi.resetModules();
  sessionStorage.clear();
  const { WhoSells } = await import('./who-sells');
  const { container } = render(createElement(WhoSells), { container: document.body.appendChild(document.createElement('div')) });
  await act(async () => undefined);
  return within(container);
}
/** A browser tells the other tabs, not the one that wrote. */
const tellOthers = (newValue: string | null): void => act(() => void window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue })));

describe('after Switch in a cut', () => {
  it('a new tab is locked, and so is the app when it is closed and opened again', async () => {
    const first = await openSelling();
    expect(isLocked(first)).toBe(false);
    tap(first, /Switch/);
    expect(isLocked(await openSelling())).toBe(true);
    cleanup();
    expect(isLocked(await openSelling())).toBe(true);
  });

  it('a tab that was open already locks as well, and a page that Back brings from before', async () => {
    const second = await openSelling();
    tellOthers('1');
    expect(isLocked(second)).toBe(true);
    // The note going only says that someone is in over there.
    tellOthers(null);
    expect(isLocked(second)).toBe(true);
    cleanup();

    const kept = await openSelling();
    expect(isLocked(kept)).toBe(false);
    localStorage.setItem(KEY, '1');
    act(() => void window.dispatchEvent(new Event('pageshow')));
    expect(isLocked(kept)).toBe(true);
  });

  it('whoever picked a name isn’t locked out by a reload, in any tab', async () => {
    const first = await openSelling();
    tap(first, /Switch/);
    tap(first, /^Ravi/);
    expect(isLocked(first)).toBe(false);
    expect(document.cookie).toContain('mt_counter_locked=1');
    const again = await openSelling();
    expect(isLocked(again)).toBe(false);
    expect(again.getByRole('button', { name: /Switch/ }).textContent).toContain('Ravi');
  });
});

it('a PIN in one tab isn’t undone by another that was locked with it', async () => {
  const openPage = async () => {
    vi.resetModules();
    const { setInternet } = await import('@/features/orders/offline/internet');
    const { CounterLock } = await import('./counter-lock');
    setInternet(false);
    const actions = { leave: vi.fn(async () => undefined), enter: vi.fn(async (): Promise<PinAnswer> => ({ status: 'in' })), pickOwn: vi.fn(), pickByName: vi.fn(), tapped: vi.fn() };
    const { container } = render(createElement(CounterLock, { restaurant: 'Chai Point', people: tags, here: tags[0], actions }), { container: document.body.appendChild(document.createElement('div')) });
    return { tab: within(container), actions, setInternet: (on: boolean) => act(async () => setInternet(on)) };
  };
  const [first, second, third] = [await openPage(), await openPage(), await openPage()];
  tap(first.tab, /^Switch person/);
  tellOthers('1');
  // Locked by hand there too, but it finds out last that the internet is back.
  act(() => void fireEvent.click(third.tab.getByRole('button', { name: /^Switch person/, hidden: true })));
  expect([first, second, third].map(({ tab }) => isLocked(tab))).toEqual([true, true, true]);

  await first.setInternet(true);
  await second.setInternet(true);
  tap(first.tab, /^Asha/);
  for (const digit of ['3', '5', '8', '1']) fireEvent.click(first.tab.getByText(digit, { selector: 'button' }));
  await act(async () => undefined);
  await third.setInternet(true);

  expect([first, second, third].map(({ actions }) => actions.leave.mock.calls.length)).toEqual([1, 0, 0]);
  expect([first, second, third].map(({ tab }) => isLocked(tab))).toEqual([false, true, true]);
  // And a reload of the first one is open.
  expect(localStorage.getItem(KEY)).toBeNull();
});

describe('the note of the lock', () => {
  const reply = (status: number, body: object): (() => Response) => () => new Response(JSON.stringify(body), { status, headers: { 'x-server-time': OUR_NOON } });

  it.each([
    ['an owner stopped the counter', reply(401, { success: false, error: 'You’ve been signed out.' }), null],
    ['someone signs in here as on any device', reply(200, { success: true, data: snapshot({ counter: undefined }) }), null],
    ['nobody is in at the counter', reply(401, { success: false, error: 'Nobody is in here.', code: 'nobody-in' }), '1'],
    ['the counter’s menu is read again', reply(200, { success: true, data: snapshot(AT_COUNTER) }), '1'],
  ])('when %s', async (_what, answers, left) => {
    localStorage.setItem(KEY, '1');
    answer = answers;
    await (await newTab()).refreshSnapshot();
    expect(localStorage.getItem(KEY)).toBe(left);
  });

  it('goes when this browser is signed out', async () => {
    localStorage.setItem(KEY, '1');
    (await newTab()).forgetSnapshot();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('locks nothing on a phone or a laptop that isn’t a counter', async () => {
    localStorage.setItem(KEY, '1');
    keepSnapshot();
    expect(isLocked(await openSelling())).toBe(false);
  });
});
