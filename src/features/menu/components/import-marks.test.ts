// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MenuResult } from '@/app/studio/menu/menu-result';
import { sampleMenu } from '../sample';
import type { Menu, MenuImport } from '../schema';
import { ImportSheet } from './import-sheet';

vi.mock('@/app/studio/menu/actions', () => ({ readMenuPhotoAction: vi.fn() }));

const NOW = new Date('2027-01-01T10:00:00.000Z');
const EMPTY: Menu = { categories: [], updatedAt: NOW.toISOString() };
const save = vi.fn<(groups: MenuImport) => Promise<MenuResult>>();

function preview(text: string, menu: Menu = EMPTY): void {
  render(createElement(ImportSheet, { menu, canReadPhotos: false, onImport: save, onClose: () => undefined }));
  fireEvent.change(screen.getByLabelText('Your menu'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Read the menu' }));
}

const line = (): string | null => screen.queryByText(/because nothing said otherwise/)?.textContent ?? null;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  save.mockResolvedValue({ ok: true, menu: null });
});
afterEach(cleanup);

it('says how many veg marks are a guess, and counts down as the owner changes them', async () => {
  preview('Starters\nKosha mangsho 320\nMasala dosa 90\nVeg burger 90\nFish fry 240');
  expect(line()).toMatch(/^We marked 2 dishes veg because nothing said otherwise\. Check them before you save\./);
  expect(screen.getAllByRole('button', { name: /our guess/i })).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Veg, our guess. Change Kosha mangsho to non-veg' }));
  expect(line()).toMatch(/^We marked 1 dish veg/);
  fireEvent.change(screen.getByLabelText('Name of the dish on line 3'), { target: { value: 'Mysore masala dosa' } });
  expect(line()).toMatch(/^We marked 1 dish veg/);
  fireEvent.click(screen.getByRole('button', { name: 'Add 4 dishes' }));
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0][0].items.map(({ name, diet }) => `${name}: ${diet}`)).toEqual(['Kosha mangsho: nonveg', 'Mysore masala dosa: veg', 'Veg burger: veg', 'Fish fry: nonveg']);
});

it('says nothing when every mark was written, or the dish has one on the menu', () => {
  preview('Starters\nVeg burger 90\nFish fry 240');
  expect(line()).toBeNull();
  cleanup();
  let next = 0;
  const menu = sampleMenu(NOW, () => `id-${(next += 1)}`);
  const known = menu.categories[0].items[0];
  // Saving a dish that's on the menu changes its price only, so its mark is the menu's and isn't changed here.
  preview(`${known.name} 45`, { ...menu, categories: [{ ...menu.categories[0], items: [{ ...known, diet: 'nonveg' }] }] });
  expect(line()).toBeNull();
  expect(screen.queryByRole('button', { name: /Change .* to/ })).toBeNull();
  expect(screen.getByRole('img', { name: 'Non-veg' })).toBeTruthy();
});
