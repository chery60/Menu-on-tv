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

const line = (): string | null => screen.queryByText(/We guessed veg or non-veg/)?.textContent ?? null;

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

it('says how many marks are a guess, and counts down as the owner changes them', async () => {
  preview('Starters\nShami kebab 320\nHouse special 90\nVeg burger 90\nFish fry 240');
  expect(line()).toBe('We guessed veg or non-veg for 2 dishes, shown in a dashed box. Check each one, and tap it if it’s wrong.');
  expect(screen.getAllByRole('button', { name: /our guess/i })).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Non-veg, our guess. Change Shami kebab to veg' }));
  expect(line()).toBe('We guessed veg or non-veg for 1 dish, shown in a dashed box. Check it, and tap it if it’s wrong.');
  fireEvent.change(screen.getByLabelText('Name of the dish on line 3'), { target: { value: 'House special thali' } });
  expect(line()).toMatch(/1 dish,/);
  fireEvent.click(screen.getByRole('button', { name: 'Add 4 dishes' }));
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0][0].items.map(({ name, diet }) => `${name}: ${diet}`)).toEqual(['Shami kebab: veg', 'House special thali: veg', 'Veg burger: veg', 'Fish fry: nonveg']);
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

it('keeps the guesses in sight above the save button, shows them one by one, and never stops a save', async () => {
  const shown = vi.fn();
  HTMLElement.prototype.scrollIntoView = shown;
  const next = (): HTMLElement | null => screen.queryByRole('button', { name: /to check/ });
  preview('Starters\nHouse special 90\nVeg burger 90\nMains\nShami kebab 320\nFish fry 240');
  expect(next()?.textContent).toBe('2 veg marks to check Show next');
  fireEvent.click(next()!);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Veg, our guess. Change House special to non-veg' }));
  expect(next()?.textContent).toBe('1 veg mark to check Show next');
  // The guess was right, so nothing is tapped: it stays a guess, and the line still moves on.
  fireEvent.click(next()!);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Non-veg, our guess. Change Shami kebab to veg' }));
  expect(shown).toHaveBeenCalledTimes(2);
  expect(next()).toBeNull();
  expect(screen.getAllByRole('button', { name: /our guess/i })).toHaveLength(2);

  cleanup();
  save.mockClear();
  preview('Starters\nHouse special 90');
  expect(next()).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Add 1 dish' }));
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
});

it('puts the cursor in the price when only the price is missing, and in the name for anything else', () => {
  save.mockClear();
  const add = (): void => void fireEvent.click(screen.getByRole('button', { name: /^Add/ }));
  preview('Samosa 20\nChicken 65');
  add();
  expect(document.activeElement).toBe(screen.getByLabelText('₹Price of Chicken 65 in rupees'));
  // The second size's price was cleared: the cursor goes to that one.
  cleanup();
  preview('Samosa half 20 full 35');
  fireEvent.change(screen.getByLabelText('₹Price of Full of Samosa in rupees'), { target: { value: '' } });
  add();
  expect(document.activeElement).toBe(screen.getByLabelText('₹Price of Full of Samosa in rupees'));
  cleanup();
  preview('Roti 12 butter roti 15');
  add();
  expect(document.activeElement).toBe(screen.getByLabelText('Name of the dish on line 1'));
  expect(save).not.toHaveBeenCalled();
});
