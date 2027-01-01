// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { redirect } from 'next/navigation';
import { createElement } from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { NewDemo } from './new-demo';

/** Starting a demo (MT-35): one name, one tap, and the sheet is gone when the rep comes back. */

const start = vi.hoisted(() => vi.fn());
vi.mock('@/app/studio/demos/actions', () => ({ startDemoAction: start }));
vi.mock('@/app/studio/menu/actions', () => ({ readMenuPhotoAction: vi.fn() }));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement, value?: string) {
    this.returnValue = value ?? '';
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
beforeEach(() => void start.mockReset());
afterEach(cleanup);

/** What an action that worked does: it sends the browser on. */
const sendsOn = async (): Promise<never> => redirect('/studio/menu');
const openSheet = (canReadPhotos = false): void => {
  render(createElement(NewDemo, { canReadPhotos }));
  fireEvent.click(screen.getByRole('button', { name: 'New demo' }));
};
const nameIt = (value: string): void => void fireEvent.change(screen.getByLabelText('The shop’s name'), { target: { value } });
const press = (name: string | RegExp): Promise<void> => act(async () => void fireEvent.click(screen.getByRole('button', { name })));

it('starts the sample from a name and one tap, and closes behind it', async () => {
  start.mockImplementationOnce(sendsOn);
  openSheet();
  nameIt('Sharma Sweets');
  await press('Start demo');
  expect(start).toHaveBeenCalledWith({ name: 'Sharma Sweets', menu: 'sample' });
  expect(document.querySelector('dialog')).toBeNull();
});

it('offers the photo first, only where photos can be read', async () => {
  openSheet();
  expect(screen.queryByText('Photograph their menu')).toBeNull();
  cleanup();
  start.mockImplementationOnce(sendsOn);
  openSheet(true);
  nameIt('Sharma Sweets');
  await press('Start with a photo');
  expect(start).toHaveBeenCalledWith({ name: 'Sharma Sweets', menu: null });
});

it('stays open with the name in it when it is refused or nobody answers', async () => {
  openSheet();
  nameIt('Sharma Sweets');
  start.mockResolvedValueOnce({ status: 'error', message: 'You have 20 open demos. Hand one over or delete one first.' });
  await press('Start demo');
  expect(screen.getByRole('alert').textContent).toContain('20 open demos');
  start.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await press('Start demo');
  expect(screen.getByRole('alert').textContent).toContain('We got no answer');
  expect(screen.getByLabelText<HTMLInputElement>('The shop’s name').value).toBe('Sharma Sweets');
});

it('makes nothing until the pasted dishes are checked, then starts with them', async () => {
  openSheet();
  nameIt('Sharma Sweets');
  fireEvent.click(screen.getByLabelText(/Paste their menu/));
  await press('Next, paste the menu');
  expect(start).not.toHaveBeenCalled();
  fireEvent.change(document.querySelector('textarea')!, { target: { value: 'Sweets\nJalebi 60\nRabri 90' } });
  await act(async () => void fireEvent.submit(document.querySelector('textarea')!.form!));
  start.mockImplementationOnce(sendsOn);
  await press(/Add 2 dishes/);
  expect(start.mock.calls[0][0]).toMatchObject({ name: 'Sharma Sweets', menu: [{ category: 'Sweets', items: [{ name: 'Jalebi' }, { name: 'Rabri' }] }] });
  expect(document.querySelector('dialog')).toBeNull();
});
