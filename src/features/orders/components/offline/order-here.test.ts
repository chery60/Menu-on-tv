// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { menuAt, readDraft, saveDraft, sendDraft } from '../../offline';
import { fakeLocks, keepSnapshot, OUR_NOON, snapshot } from '../../offline/fixtures';
import { plainStyle } from '../plain-style';
import { OrderHere } from './order-here';

const save = (): HTMLElement => screen.getAllByRole('button', { name: 'Save the order' })[0];
const canSave = (): Promise<void> => waitFor(() => expect((save() as HTMLButtonElement).disabled).toBe(false));
const keptSales = (): number => Object.keys(localStorage).filter((key) => key.startsWith('menuontv.sale.')).length;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  fakeLocks();
  keepSnapshot();
  vi.stubGlobal('getComputedStyle', plainStyle);
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('No internet')));
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the basket and says the order isn’t saved when this device can’t keep it, then saves the same one once it can', async () => {
  render(createElement(OrderHere, { menu: menuAt(snapshot(), new Date(OUR_NOON)) }));
  fireEvent.click(screen.getByRole('button', { name: /Cold coffee/ }));
  const set = Storage.prototype.setItem;
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (key.startsWith('menuontv.sale.')) throw new DOMException('full', 'QuotaExceededError');
    set.call(this, key, value);
  });
  await canSave();
  fireEvent.click(save());
  await screen.findByText(/This order isn’t saved\./);
  expect(keptSales()).toBe(0);
  expect(readDraft()?.cart).toMatchObject([{ quantity: 1 }]);
  expect(screen.getAllByRole('button', { name: 'Clear this order' })).toHaveLength(1);
  full.mockRestore();
  // It says so just before the button is back.
  await canSave();
  fireEvent.click(save());
  await waitFor(() => expect(keptSales()).toBe(1));
  expect(readDraft()?.cart ?? []).toEqual([]);
});

describe('an order that was sent before the cut and got no answer', () => {
  const draft = { cart: [{ itemId: 'coffee', name: 'Cold coffee', size: '', quantity: 2, note: 'No ice' }], service: 'dine-in' as const, tableId: 't2', pickupName: '', secret: 'a'.repeat(43) };
  const come = async (): Promise<void> => {
    saveDraft(draft);
    await sendDraft(draft, () => Promise.reject(new TypeError('lost'))).catch(() => undefined);
  };

  it('can’t be changed here, and is kept as it was sent', async () => {
    await come();
    render(createElement(OrderHere, { menu: menuAt(snapshot(), new Date(OUR_NOON)) }));
    await screen.findByText('2 × Cold coffee');
    expect(screen.getByText('Table 2')).toBeTruthy();
    expect(screen.getByText('Note: No ice')).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /^(Remove|One less|One more) / })).toHaveLength(0);
    fireEvent.click(save());
    await waitFor(() => expect(keptSales()).toBe(1));
    const [key] = Object.keys(localStorage).filter((name) => name.startsWith('menuontv.sale.'));
    expect(JSON.parse(localStorage.getItem(key) ?? '')).toMatchObject({ tried: true, sale: { secret: draft.secret, table: { id: 't2' }, lines: [{ itemId: 'coffee', quantity: 2 }] } });
  });

  it('waits for the internet when a dish in it can’t be sold from this device, and stays there', async () => {
    await come();
    const menu = menuAt(snapshot(), new Date(OUR_NOON));
    render(createElement(OrderHere, { menu: { ...menu, categories: menu.categories.filter(({ id }) => id !== 'chai') } }));
    await screen.findAllByText(/has to wait for the internet/);
    expect(screen.queryAllByRole('button', { name: /^Save/ })).toHaveLength(0);
    expect(readDraft()).toMatchObject({ maybeSent: true, secret: draft.secret });
  });
});
