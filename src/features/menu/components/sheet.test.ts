// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { Activity, createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Sheet } from './sheet';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  // jsdom has no modal dialogs. As in browsers, `close` is told afterwards.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    setTimeout(() => this.dispatchEvent(new Event('close')), 0);
  };
});
afterEach(cleanup);

const page = (mode: 'visible' | 'hidden', onClose: () => void): ReactElement => createElement(Activity, { mode }, createElement(Sheet, { title: 'Order 1', onClose, children: 'Dishes' }));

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
