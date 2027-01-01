// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { People } from './people';
import type { Person } from './people-list';
import type { FormAction } from './send';

const meera: Person = { userId: 'm', name: 'Meera', job: 'owner', contact: '+91 98765 43210', isYou: true, pin: 'own' };
const ravi: Person = { userId: 'r', name: 'Ravi', job: 'staff', contact: null, isYou: false, pin: 'first' };
const old: Person = { userId: 'o', name: null, job: 'staff', contact: '+91 90000 11111', isYou: false, pin: 'none' };
const asha: Person = { userId: 'i', name: 'Asha', job: 'cashier', contact: 'asha@cafe.in', isYou: false, pin: 'none', invite: { href: 'mailto:asha@cafe.in', label: 'Email them the link' } };

const sent = (action: { readonly mock: { readonly calls: readonly (readonly unknown[])[] } }): unknown => Object.fromEntries((action.mock.calls.at(-1)?.[1] as FormData).entries());
const form = () => vi.fn<FormAction<Awaited<ReturnType<FormAction>> & { readonly pin?: string }>>(async () => ({ status: 'ok', message: 'Saved.' }));
const actions = { addPersonAction: form(), addAtCounterAction: form(), changePersonAction: form(), removePersonAction: form(), cancelInviteAction: form(), pickMyPinAction: vi.fn(async () => ({ status: 'ok' as const })), newPinAction: vi.fn(async () => ({ status: 'ok' as const, pin: '4072' })) };
const show = (...people: readonly Person[]) => render(createElement(People, { people, actions }));
const tap = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name }));
  await act(async () => undefined);
};

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('People', () => {
  it('sends only what changed, so someone from before the jobs keeps theirs with a new name', async () => {
    show(meera, ravi);
    await tap(/^Ravi/);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ravi K' } });
    await tap('Save');
    expect(sent(actions.changePersonAction)).toEqual({ id: 'r', name: 'Ravi K' });
    await tap(/^Ravi/);
    fireEvent.click(screen.getByRole('radio', { name: /^Cashier/ }));
    await tap('Save');
    expect(sent(actions.changePersonAction)).toEqual({ id: 'r', role: 'cashier' });
  });

  it('offers no owner to someone without a number, and no other job to the only owner', async () => {
    show(meera, ravi);
    await tap(/^Ravi/);
    expect(screen.queryByRole('radio', { name: /^Owner/ })).toBeNull();
    await tap('Close');
    await tap(/^Meera/);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Leave this restaurant' })).toBeNull();
  });

  it('says what to do about other people’s PINs once someone who used the counter is removed', async () => {
    const { rerender } = show(meera, ravi);
    await tap(/^Ravi/);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Ravi' }));
    await tap('Yes, remove Ravi');
    rerender(createElement(People, { people: [meera], actions }));
    const told = within(screen.getByRole('dialog', { name: 'Ravi is removed' }));
    expect(told.getByText('If they may know someone else’s PIN, change it, or stop the counter and set it up again.')).toBeTruthy();
    expect(told.getByRole('link', { name: 'Stop the counter' }).getAttribute('href')).toBe('/studio/orders/setup#counter-title');
    await tap('Change a PIN');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lets an owner pick their own PIN, and never makes them one to read out', async () => {
    show(meera, ravi);
    await tap(/^Meera/);
    await tap('Pick a new PIN');
    for (const digit of '40724072') fireEvent.keyDown(document.activeElement!, { key: digit });
    await act(async () => undefined);
    expect(actions.pickMyPinAction).toHaveBeenCalledWith('4072');
    expect(actions.newPinAction).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Meera' })).toBeTruthy();
  });

  it('asks for a name before a PIN, since the counter shows it', async () => {
    show(meera, old);
    await tap(/90000 11111/);
    expect(screen.getByText(/Give them a name first/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Make a/ })).toBeNull();
  });

  it('shows the first PIN of someone new once, and nowhere else', async () => {
    actions.addAtCounterAction.mockResolvedValueOnce({ status: 'ok', pin: '5813' });
    show(meera);
    await tap('Add someone');
    fireEvent.change(screen.getByLabelText('Their name'), { target: { value: 'Sunil' } });
    fireEvent.click(screen.getByRole('radio', { name: /^Kitchen/ }));
    await tap('Add Sunil with a PIN');
    expect(sent(actions.addAtCounterAction)).toEqual({ name: 'Sunil', role: 'kitchen' });
    expect(screen.getByText('5813')).toBeTruthy();
    await tap('I’ve told Sunil');
    expect(document.body.textContent).not.toContain('5813');
  });

  it('has the link to send for someone who hasn’t signed in, and cancels the invite instead of removing them', async () => {
    show(meera, asha);
    await tap(/^Asha/);
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByRole('link', { name: 'Email them the link' }).getAttribute('href')).toBe('mailto:asha@cafe.in');
    expect(sheet.queryByRole('button', { name: /PIN/ })).toBeNull();
    await tap('Cancel the invite');
    await tap('Yes, cancel it');
    expect(sent(actions.cancelInviteAction)).toEqual({ inviteId: 'i' });
    expect(actions.removePersonAction).not.toHaveBeenCalled();
  });
});
