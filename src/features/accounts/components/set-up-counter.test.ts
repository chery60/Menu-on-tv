// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, type ComponentProps } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SetUpCounter } from './set-up-counter';

const makeCounter = vi.hoisted(() => vi.fn(async (): Promise<string | null> => 'Not now.'));
vi.mock('@/features/counter/client', () => ({ makeCounter }));

const ok = async () => ({ status: 'ok' as const });
const props: ComponentProps<typeof SetUpCounter> = {
  people: [{ userId: 'm', name: 'Meera', job: 'owner', hasPin: true }, { userId: 'r', name: 'Ravi', job: 'cashier', hasPin: false }],
  you: 'm',
  counters: [],
  timeZone: 'Asia/Kolkata',
  now: '2027-01-02T06:00:00Z',
  actions: { changePersonAction: vi.fn(ok), pickMyPinAction: vi.fn(ok), stopCounterAction: vi.fn(ok) },
};
const show = (change: Partial<typeof props> = {}) => render(createElement(SetUpCounter, { ...props, ...change }));
const tap = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name }));
  await act(async () => undefined);
};

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('asks an owner without a name for it first, then for a PIN, and only then makes the counter', async () => {
  const { rerender } = show({ people: [] });
  await tap('Use this device as the counter');
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Meera' } });
  await tap('Save my name');
  expect(Object.fromEntries((vi.mocked(props.actions.changePersonAction).mock.calls[0][1]).entries())).toEqual({ id: 'm', name: 'Meera' });
  rerender(createElement(SetUpCounter, { ...props, people: [{ ...props.people[0], hasPin: false }] }));
  expect(screen.getByRole('dialog', { name: 'First, your own PIN' })).toBeTruthy();
  // The sheet gives the keyboard to the pad, not to its title.
  for (const digit of ['4', '0', '7', '2']) fireEvent.keyDown(document.activeElement!, { key: digit });
  for (const digit of ['4', '0', '7', '2']) fireEvent.click(screen.getByText(digit, { selector: 'button' }));
  await act(async () => undefined);
  expect(props.actions.pickMyPinAction).toHaveBeenCalledWith('4072');
  expect(screen.getByText('This signs you out here.')).toBeTruthy();
});

it('says why a device can’t be the counter', async () => {
  show();
  await tap('Use this device as the counter');
  expect(screen.getByText('Ravi, cashier').nextSibling?.textContent).toBe('No PIN yet');
  await tap('Make this the counter');
  expect(screen.getByText('Not now.')).toBeTruthy();
});

it('tells counters apart by their times, and says what a stop leaves before it stops one', async () => {
  show({
    counters: [
      { counterId: 'c1', createdAt: '2027-01-01T04:00:00Z', usedAt: '2027-01-02T05:10:00Z' },
      { counterId: 'c2', createdAt: '2027-01-02T05:30:00Z', usedAt: null, trouble: '20 wrong PINs at 11:20 am. Locked until 11:35 am.' },
    ],
  });
  expect(screen.getByText('Last used at 10:40 am')).toBeTruthy();
  expect(screen.getByText(/^Set up at 9:30 am on 1 Jan/)).toBeTruthy();
  expect(screen.getByText(/^20 wrong PINs/)).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'Stop this counter' })[0]);
  expect(screen.getByText(/Sales it hasn’t sent yet stay on it/)).toBeTruthy();
  expect(props.actions.stopCounterAction).not.toHaveBeenCalled();
  await tap('Yes, stop it');
  expect(props.actions.stopCounterAction).toHaveBeenCalledWith('c1');
});
