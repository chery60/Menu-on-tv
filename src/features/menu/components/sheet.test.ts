// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { Activity, createElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closeSheet, Sheet } from './sheet';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  // jsdom has no modal dialogs. As in browsers, `close` is told afterwards.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (returnValue?: string) {
    if (!this.open) return;
    if (returnValue !== undefined) this.returnValue = returnValue;
    this.open = false;
    setTimeout(() => this.dispatchEvent(new Event('close')), 0);
  };
});
afterEach(cleanup);

/** Children as a prop: the types want them there, and the lint rule wants them out of a literal. */
const within = (children: ReactNode): { readonly children: ReactNode } => ({ children });
const page = (mode: 'visible' | 'hidden', onClose: () => void): ReactElement => createElement(Activity, { mode, ...within(createElement(Sheet, { title: 'Order 1', onClose, ...within('Dishes') })) });

it('lets go of the screen when its page is left, and is back when the page is', async () => {
  const onClose = vi.fn();
  const { rerender } = render(page('visible', onClose));
  const dialog = screen.getByRole<HTMLDialogElement>('dialog', { hidden: true });
  expect(dialog.open).toBe(true);
  rerender(page('hidden', onClose));
  await tick();
  expect(dialog.open).toBe(false);
  rerender(page('visible', onClose));
  await tick();
  expect(dialog.open).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
});

it('tells its page when someone closes it', async () => {
  const onClose = vi.fn();
  render(page('visible', onClose));
  screen.getByRole('button', { name: 'Close' }).click();
  await tick();
  expect(onClose).toHaveBeenCalledOnce();
});

it('stays open while something is being saved', async () => {
  const onClose = vi.fn();
  render(createElement(Sheet, { title: 'Order 1', onClose, held: true, ...within('Saving') }));
  expect(screen.getByRole('button', { name: 'Close' })).toHaveProperty('disabled', true);
  const escape = new Event('cancel', { cancelable: true });
  screen.getByRole('dialog').dispatchEvent(escape);
  expect(escape.defaultPrevented).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
});

it('comes back when a browser closes it anyway while something is being saved, but not when it is done', async () => {
  const onClose = vi.fn();
  render(createElement(Sheet, { title: 'Order 1', onClose, held: true, ...within('Saving') }));
  const dialog = screen.getByRole<HTMLDialogElement>('dialog');
  // A second Esc, or Back on a phone, can't be refused.
  dialog.close();
  await tick();
  expect(dialog.open).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
  closeSheet(dialog);
  await tick();
  expect(onClose).toHaveBeenCalledOnce();
});
