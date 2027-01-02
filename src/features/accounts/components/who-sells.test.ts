// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WhoSells } from './who-sells';

const kept = vi.hoisted(() => ({ online: false as boolean | null, personId: undefined as string | undefined, people: [{ id: 'm', name: 'Meera', job: 'owner' }, { id: 'r', name: 'Ravi', job: 'cashier' }] }));
const PEOPLE = [...kept.people];
const pickByName = vi.hoisted(() => vi.fn());
const client = vi.hoisted(() => ({ enter: vi.fn(async () => ({ status: 'in' })), leave: vi.fn(async () => undefined), noteTap: vi.fn(), pickOwn: vi.fn() }));
vi.mock('@/features/counter/client', () => client);
vi.mock('@/features/orders/offline', async (original) => ({
  ...(await original<typeof import('@/features/orders/offline')>()),
  pickByName,
  useInternet: () => kept.online,
  useSnapshot: () => ({ name: 'Chai Point', personId: kept.personId, counter: { id: 'c', people: kept.people } }),
}));

const show = async (change: Partial<typeof kept>) => {
  Object.assign(kept, change);
  const view = render(createElement(WhoSells));
  await act(async () => undefined);
  return view;
};

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  window.location.hash = '#order';
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('takes a name alone in a cut, and shows who it is', async () => {
  const { rerender } = await show({ online: false, personId: undefined });
  fireEvent.click(screen.getByRole('button', { name: /^Ravi/ }));
  expect(pickByName).toHaveBeenCalledWith('r');
  kept.personId = 'r';
  rerender(createElement(WhoSells));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: /Switch/ })).toBeTruthy();
});

it('asks for a PIN once the internet is back, over the order that is open', async () => {
  const { rerender } = await show({ online: true, personId: undefined });
  fireEvent.click(screen.getByRole('button', { name: /^Ravi/ }));
  expect(pickByName).not.toHaveBeenCalled();
  for (const digit of ['3', '5', '8', '1']) fireEvent.click(screen.getByText(digit, { selector: 'button' }));
  await act(async () => undefined);
  expect(client.enter).toHaveBeenCalledWith('r', '3581');
  kept.personId = 'r';
  rerender(createElement(WhoSells));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('is nothing on a device that isn’t a shared counter', async () => {
  const { container } = await show({ people: [] });
  expect(container.innerHTML).toBe('');
});

describe('once the internet is back and nothing is open', () => {
  const NAMES = '/studio/counter?next=/studio/orders';
  const left = vi.fn();
  const answering = (status: number) => {
    const asked = vi.fn(async () => new Response(null, { status }));
    vi.stubGlobal('fetch', asked);
    return asked;
  };
  beforeEach(() => {
    window.location.hash = '';
    vi.stubGlobal('location', { hash: '', search: '', assign: left });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the names from our server', async () => {
    const asked = answering(200);
    await show({ online: true, personId: undefined, people: PEOPLE });
    await vi.waitFor(() => expect(left).toHaveBeenCalledExactlyOnceWith(NAMES));
    expect(asked).toHaveBeenCalledWith(NAMES, expect.anything());
  });

  it('asks for the PIN here when the page with the names is broken: the worker would bring them back, round and round', async () => {
    const asked = answering(500);
    const { rerender } = await show({ online: true, personId: undefined, people: PEOPLE });
    fireEvent.click(await screen.findByRole('button', { name: /^Ravi/ }));
    for (const digit of ['3', '5', '8', '1']) fireEvent.click(screen.getByText(digit, { selector: 'button' }));
    await act(async () => undefined);
    expect(client.enter).toHaveBeenCalledWith('r', '3581');
    rerender(createElement(WhoSells));
    await act(async () => undefined);
    expect(asked).toHaveBeenCalledOnce();
    expect(left).not.toHaveBeenCalled();
  });
});
