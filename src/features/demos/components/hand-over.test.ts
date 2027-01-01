// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { HandOver } from './hand-over';

/** Giving a demo to its owner (MT-35): said before, done once, and nothing left of it on the rep's phone. */

const actions = vi.hoisted(() => ({ handOver: vi.fn(), disconnect: vi.fn(), push: vi.fn() }));
vi.mock('@/app/studio/demos/actions', () => ({ handOverAction: actions.handOver }));
vi.mock('@/app/studio/actions', () => ({ disconnectTvAction: actions.disconnect }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: actions.push, refresh: () => undefined }) }));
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
beforeEach(() => Object.values(actions).forEach((action) => action.mockReset()));
afterEach(cleanup);

const tv = (name: string) => ({ screenId: 'screen', linkId: name, screen: 'Counter TV', tv: name, status: { online: true, text: 'Online' } });
const props = { draftId: 'draft', name: 'Sharma Sweets', signIn: 'menuontv.com/sign-in', tvs: [tv('TV 1'), tv('TV 2')] };
const typeOwner = (value: string): void => void fireEvent.change(screen.getByLabelText('Owner’s mobile number or email'), { target: { value } });
const send = (): Promise<void> => act(async () => void fireEvent.submit(document.querySelector('#hand-over')!));
const openSheet = () => {
  const view = render(createElement(HandOver, props));
  fireEvent.click(screen.getByRole('button', { name: 'Hand over' }));
  return view;
};

it('says who gets the shop once the number is whole, and not before', () => {
  openSheet();
  typeOwner('98765');
  expect(document.body.textContent).not.toContain('goes to');
  typeOwner('9876543210');
  expect(document.body.textContent).toContain('Sharma Sweets goes to 98765 43210. You won’t see it again.');
});

it('keeps the number and says why when it is refused', async () => {
  openSheet();
  typeOwner('owner@example.com');
  actions.handOver.mockResolvedValueOnce({ status: 'error', message: 'That one is already used for MenuOnTV.' });
  await send();
  expect(screen.getByRole('alert').textContent).toContain('already used');
  expect(screen.getByLabelText<HTMLInputElement>('Owner’s mobile number or email').value).toBe('owner@example.com');
  expect(actions.push).not.toHaveBeenCalled();
});

it.each(['Back to Demos', 'Close'])('after the handover, "%s" leaves the shop the rep can no longer see', async (way) => {
  openSheet();
  typeOwner('9876543210');
  actions.handOver.mockResolvedValueOnce({ status: 'ok', message: 'Handed over. Ask them to sign in with that number.' });
  await send();
  expect(screen.getByText('Handed over. Ask them to sign in with that number.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: way }));
  expect(actions.push).toHaveBeenCalledWith('/studio/demos');
});

it('disconnects one of the TVs that would stay, after asking, and keeps what was typed', async () => {
  const { rerender } = openSheet();
  typeOwner('9876543210');
  expect(screen.getByText('These TVs stay with Sharma Sweets')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[0]);
  expect(actions.disconnect).not.toHaveBeenCalled();
  expect(screen.getByText('Disconnect TV 1? It stops showing the menu.')).toBeTruthy();
  actions.disconnect.mockResolvedValueOnce({ status: 'ok', message: 'Disconnected.' });
  await act(async () => void fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[0]));
  expect(Object.fromEntries(actions.disconnect.mock.calls[0][1])).toEqual({ screenId: 'screen', linkId: 'TV 1' });
  rerender(createElement(HandOver, { ...props, tvs: [tv('TV 2')] }));
  expect(screen.getByText('This TV stays with Sharma Sweets')).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Owner’s mobile number or email').value).toBe('9876543210');
});
