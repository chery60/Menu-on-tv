// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NameTag, PinAnswer } from '@/features/counter/contract';
import { WhoHere } from './who-here';

const people: readonly NameTag[] = [
  { userId: 'a', name: 'Ravi', job: 'cashier', hasPin: true },
  { userId: 'b', name: 'Deepak', job: 'kitchen', hasPin: false },
];
const show = (answer: () => Promise<PinAnswer>, onPickOwn = vi.fn(async (): Promise<string | null> => null)) => {
  const onPin = vi.fn(answer);
  render(createElement(WhoHere, { restaurant: 'Masala Mornings', people, orderKept: false, onPin, onPickOwn }));
  return onPin;
};
const tap = (name: string | RegExp): void => void fireEvent.click(screen.getByRole('button', { name }));
/** A digit by its text: looking through every role for each is slow. */
const press = (digit: string): void => void fireEvent.click(screen.getByText(digit, { selector: 'button' }));

afterEach(cleanup);

describe('Who’s here?', () => {
  it('sends the PIN with the fourth digit, and never shows a digit that was typed', async () => {
    const onPin = show(async () => ({ status: 'wrong', oneLeft: false }));
    tap(/^Ravi/);
    ['4', '0', '7'].forEach(press);
    expect(onPin).not.toHaveBeenCalled();
    expect(screen.getByText('3 of 4 digits.')).toBeTruthy();
    tap('2');
    expect(onPin).toHaveBeenCalledExactlyOnceWith('a', '4072');
    expect(await screen.findByText('That PIN didn’t work. Try again.')).toBeTruthy();
  });

  it('takes a real keyboard', async () => {
    const onPin = show(async () => ({ status: 'in' }));
    tap(/^Ravi/);
    const pad = screen.getByRole('group', { name: 'Ravi’s PIN' });
    ['1', '9', 'Backspace', '2', '3', '5'].forEach((key) => fireEvent.keyDown(pad, { key }));
    await waitFor(() => expect(onPin).toHaveBeenCalledExactlyOnceWith('a', '1235'));
  });

  it('takes the pad away while a PIN is locked, and says until when', async () => {
    show(async () => ({ status: 'locked', until: '4:15 pm' }));
    tap(/^Ravi/);
    ['1', '1', '2', '2'].forEach(press);
    expect(await screen.findByText('Locked until 4:15 pm.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '1' })).toBeNull();
  });

  it('says so when there was no answer, and lets someone without a PIN not in', async () => {
    show(() => Promise.reject(new Error('offline')));
    expect(screen.getByRole('button', { name: /^Deepak/ }).hasAttribute('disabled')).toBe(true);
    tap(/^Ravi/);
    ['1', '1', '2', '2'].forEach(press);
    expect(await screen.findByText('We got no answer. Check the internet, then try again.')).toBeTruthy();
  });

  it('asks someone with a first PIN for their own, twice, and says why one is refused', async () => {
    const onPickOwn = vi.fn(async (): Promise<string | null> => '1234 is too easy to guess.');
    show(async () => ({ status: 'pick-own' }), onPickOwn);
    tap(/^Ravi/);
    ['4', '0', '7', '2'].forEach(press);
    expect(await screen.findByText(/^Pick four digits/)).toBeTruthy();
    ['1', '2', '3', '4'].forEach(press);
    expect(screen.getByText('Type it once more.')).toBeTruthy();
    ['1', '2', '3', '5'].forEach(press);
    expect(screen.getByText('Those two weren’t the same. Pick one again.')).toBeTruthy();
    expect(onPickOwn).not.toHaveBeenCalled();
    ['1', '2', '3', '4', '1', '2', '3', '4'].forEach(press);
    expect(await screen.findByText('1234 is too easy to guess.')).toBeTruthy();
    expect(onPickOwn).toHaveBeenCalledExactlyOnceWith('a', '1234');
  });
});
