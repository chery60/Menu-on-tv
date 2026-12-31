// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { menuAt, readDraft } from '../../offline';
import { fakeLocks, keepSnapshot, OUR_NOON, snapshot } from '../../offline/fixtures';
import { OrderHere } from './order-here';

const save = (): HTMLElement => screen.getAllByRole('button', { name: 'Save the order' })[0];
const keptSales = (): number => Object.keys(localStorage).filter((key) => key.startsWith('menuontv.sale.')).length;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  fakeLocks();
  keepSnapshot();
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
  render(createElement(OrderHere, { menu: menuAt(snapshot(), new Date(OUR_NOON)), wasSent: false }));
  fireEvent.click(screen.getByRole('button', { name: /Cold coffee/ }));
  const set = Storage.prototype.setItem;
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (key.startsWith('menuontv.sale.')) throw new DOMException('full', 'QuotaExceededError');
    set.call(this, key, value);
  });
  await waitFor(() => expect((save() as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(save());
  await screen.findByText(/This order isn’t saved\./);
  expect(keptSales()).toBe(0);
  expect(readDraft()?.cart).toMatchObject([{ quantity: 1 }]);
  expect(screen.getAllByRole('button', { name: 'Clear this order' })).toHaveLength(1);
  full.mockRestore();
  fireEvent.click(save());
  await waitFor(() => expect(keptSales()).toBe(1));
  expect(readDraft()?.cart ?? []).toEqual([]);
});
