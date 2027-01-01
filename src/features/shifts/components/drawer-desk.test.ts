// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sales } from '@/features/orders/offline';
import type { CountedShift, Drawer, NoShift, OpenShift, ShiftActionState, ShiftResult } from '../contract';
import { DrawerDesk } from './drawer-desk';
import type { DrawerWords } from './words';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
const NO_SALES = { all: [], waiting: [], needsLook: [], elsewhere: [], unreadable: [], paying: [], recorded: [] } as unknown as Sales;
const device = vi.hoisted(() => ({ isOn: true as boolean | null, sales: null as unknown }));
vi.mock('@/features/orders/offline', () => ({ useInternet: () => device.isOn, useSales: () => device.sales, useIsOurFault: () => false }));

const answers = (state: ShiftActionState) => vi.fn<(request: { readonly key: string }) => Promise<ShiftActionState>>(async () => state);
const actions = { startShiftAction: answers({ status: 'ok' }), moveCashAction: answers({ status: 'ok' }), countShiftAction: answers({ status: 'ok' }), endShiftAction: answers({ status: 'ok' }) };

const none: NoShift = { status: 'none', leftPaise: null, cashSince: false, last: null };
const open: OpenShift = { status: 'open', shiftId: 's', startedAt: '2027-01-01T03:40:00.000Z', startPaise: 50_000, moves: [], isLong: false, isFromBefore: false };
const result: ShiftResult = { shiftId: 's', startedAt: open.startedAt, endedAt: '2027-01-01T17:12:00.000Z', startPaise: 50_000, takenPaise: 30_000, putIn: [], givenBackPaise: 0, takenOut: [], expectedPaise: 80_000, countedPaise: 75_000, staysPaise: null, latePaise: 0, needsLook: null };
const counted: CountedShift = { status: 'counted', shiftId: 's', startedAt: open.startedAt, countedAt: result.endedAt, count: 1, startPaise: 50_000, countedPaise: 75_000, canCountAgain: true, result, leftPaise: null, cashSince: false };
const today: DrawerWords = { isFromBefore: false, shift: 'The shift', says: '', moves: [] };
const yesterday: DrawerWords = { ...today, isFromBefore: true, shift: 'Yesterday’s shift' };

const desk = (drawer: Drawer, words = today) => createElement(DrawerDesk, { drawer, words, actions });
const type = (name: string | RegExp, value: string): void => void fireEvent.change(screen.getByLabelText(name), { target: { value } });
const press = async (text: string | RegExp): Promise<void> => {
  fireEvent.click(screen.getByText(text, { selector: 'button' }));
  await act(async () => undefined);
};
const keysOf = (action: (typeof actions)['moveCashAction']): readonly string[] => action.mock.calls.map(([{ key }]) => key);
const putIn = async (rupees: string): Promise<void> => {
  type('How much?', rupees);
  type('What for?', 'More change');
  await press(/^Put in ₹/);
};

beforeEach(() => {
  Object.assign(device, { isOn: true, sales: NO_SALES });
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() { this.open = false; };
});
afterEach(cleanup);

describe('the drawer', () => {
  it('sends a save again under the same key until it is answered, and the next one under another', async () => {
    actions.moveCashAction.mockRejectedValueOnce(new Error('no answer'));
    render(desk(open));
    await press('Put cash in');
    await putIn('200');
    expect(screen.getByRole('alert').textContent).toMatch(/Check the internet/);
    // Closed and opened again, with another amount: the first may have been saved, so the server has to be able to tell.
    fireEvent.click(screen.getByLabelText('Close'));
    fireEvent(document.querySelector('dialog') as HTMLElement, new Event('close'));
    await press('Put cash in');
    await putIn('300');
    await press('Put cash in');
    await putIn('300');
    const [first, again, next] = keysOf(actions.moveCashAction);
    expect(again).toBe(first);
    expect(next).not.toBe(first);
  });

  it('shows the page as it is now when someone else got there first, and keeps saying so', async () => {
    actions.countShiftAction.mockResolvedValueOnce({ status: 'error', message: 'This shift was just counted by someone else. This page shows it now.', isStale: true });
    const { rerender } = render(desk(open));
    await press('End the shift');
    type('Count the cash in the drawer.', '750');
    await press('I counted ₹750');
    expect(refresh).toHaveBeenCalledOnce();
    rerender(desk({ ...counted, countedPaise: 80_000, result: { ...result, countedPaise: 80_000 } }));
    expect(screen.getByRole('status').textContent).toMatch(/counted by someone else/);
    expect(document.activeElement).toBe(screen.getByRole('status'));
    expect(screen.getByText('It matches.')).toBeTruthy();
  });

  it('counts again with the reason typed under the first count', async () => {
    const { rerender } = render(desk(counted));
    type(/Do you know why/, 'I mistyped');
    await press('Count again');
    type('Count the drawer again.', '800');
    await press('I counted ₹800');
    expect(actions.countShiftAction).toHaveBeenCalledWith(expect.objectContaining({ shiftId: 's', countedPaise: 80_000, again: { why: 'I mistyped' } }));
    rerender(desk({ ...counted, count: 2, canCountAgain: false, countedPaise: 79_000, result: { ...result, countedPaise: 79_000 } }));
    expect((screen.getByLabelText(/Do you know why/) as HTMLInputElement).value).toBe('');
    expect(document.activeElement?.textContent).toBe('₹10 short.');
  });

  it('starts a shift over yesterday’s that nobody counted, by its name', async () => {
    render(desk(open, yesterday));
    expect(screen.getByText(/Yesterday’s shift wasn’t counted/)).toBeTruthy();
    type('How much cash is in the drawer?', '420');
    await press('Start the shift with ₹420');
    expect(actions.startShiftAction).toHaveBeenCalledWith(expect.objectContaining({ cashPaise: 42_000, over: 's' }));
  });

  it('starts a shift after yesterday’s that was counted and never ended', async () => {
    render(desk({ ...counted, result: null }, yesterday));
    type('How much cash is in the drawer?', '420');
    await press('Start the shift with ₹420');
    expect(actions.startShiftAction.mock.calls[0][0]).toEqual({ key: expect.any(String), cashPaise: 42_000 });
  });

  it('says before anyone counts that a sale isn’t sent, or that there is no internet', () => {
    device.sales = { ...NO_SALES, waiting: [{ id: 'k', sale: { kind: 'payment', at: '2027-01-01T05:00:00.000Z', payments: [], orders: [] } }] };
    const { rerender } = render(desk(open));
    expect(screen.getByText(/1 sale on this device isn’t sent yet/)).toBeTruthy();
    expect(screen.queryByText('End the shift')).toBeNull();
    device.isOn = false;
    rerender(desk({ ...open }));
    expect(screen.getByText(/^No internet/)).toBeTruthy();
  });

  it('says that cash was taken before the first shift ever', () => {
    render(desk({ ...none, cashSince: true }));
    expect(screen.getByText('Cash was taken with no shift open, so count all of it.')).toBeTruthy();
  });
});
