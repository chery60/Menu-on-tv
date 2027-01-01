// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OwnPin } from './own-pin';

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(cleanup);

it('says why a PIN was refused and stays open, then says the new one works', async () => {
  const pick = vi.fn().mockResolvedValueOnce({ status: 'error', message: '1234 is too easy to guess.' }).mockResolvedValueOnce({ status: 'ok' });
  render(createElement(OwnPin, { pick }));
  const type = async (pin: string): Promise<void> => {
    for (const digit of pin + pin) fireEvent.keyDown(document.activeElement!, { key: digit });
    await act(async () => undefined);
  };
  fireEvent.click(screen.getByRole('button', { name: 'Pick a new PIN' }));
  await type('1234');
  expect(screen.getByText('1234 is too easy to guess.')).toBeTruthy();
  await type('4072');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('Your new PIN works now. The old one doesn’t.')).toBeTruthy();
});
