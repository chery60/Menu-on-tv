// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, Fragment, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sheet } from '@/features/menu/components/sheet';
import { CounterLock, LOCK_AFTER_MS } from './counter-lock';
import { setLocked } from './locked';
import type { NameTag, PinAnswer } from './who-here';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
const net = vi.hoisted(() => ({ isOn: true, canSell: true, goTo: vi.fn() }));
vi.mock('@/features/orders/offline', () => ({ readDraft: () => ({ cart: [{}] }) }));
vi.mock('@/features/orders/components/offline/carry-on', () => ({ useWork: () => null, useCut: () => ({ isCut: !net.isOn, canCarryOn: net.isOn ? null : net.canSell }), goTo: net.goTo }));

const people: readonly NameTag[] = [
  { userId: 'a', name: 'Ravi', job: 'cashier', hasPin: true },
  { userId: 'b', name: 'Farhan', job: 'manager', hasPin: true },
];
const actions = { leave: vi.fn(async () => undefined), enter: vi.fn(async (): Promise<PinAnswer> => ({ status: 'in' })), pickOwn: vi.fn(async () => null), pickByName: vi.fn() };

/** A page with something half typed, and a sheet that can be open over it. */
function Page({ sheet = false, held = false, isIn = true }: { readonly sheet?: boolean; readonly held?: boolean; readonly isIn?: boolean }) {
  const [isOpen, setIsOpen] = useState(sheet);
  return createElement(
    Fragment,
    null,
    createElement(CounterLock, { restaurant: 'Masala Mornings', people, here: isIn ? people[0] : null, actions }),
    createElement('main', null, createElement('h1', null, 'New order.'), createElement('input', { 'aria-label': 'Note' })),
    isOpen ? createElement(Sheet, { title: 'Take payment', held, onClose: () => setIsOpen(false) } as Parameters<typeof Sheet>[0], 'Total') : null,
  );
}
const tap = (name: string | RegExp): void => void fireEvent.click(screen.getByRole('button', { name }));
/** A digit by its text: looking through every role for each is slow. */
const press = (digit: string): void => void fireEvent.click(screen.getByText(digit, { selector: 'button' }));
const locked = (): boolean => screen.queryByRole('dialog', { name: 'Who’s here?' }) !== null;
const comeIn = async (name: RegExp): Promise<void> => {
  tap(name);
  ['4', '0', '7', '2'].forEach(press);
  await act(async () => undefined);
};

beforeEach(() => {
  vi.useFakeTimers();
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
  net.isOn = true;
  net.canSell = true;
  setLocked(false);
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('the lock on a shared counter', () => {
  it('leaves what was typed as it was for the same person, without reading the page again', async () => {
    render(createElement(Page));
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'less sugar' } });
    tap(/^Switch person/);
    expect(locked()).toBe(true);
    expect(actions.leave).toHaveBeenCalledOnce();
    expect(screen.getByText('An order is half taken. It’s kept.')).toBeTruthy();
    await comeIn(/^Ravi/);
    expect(locked()).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Note') as HTMLInputElement).value).toBe('less sugar');
  });

  it('reads the page again for someone else, and closes what the first person had open', async () => {
    render(createElement(Page, { sheet: true }));
    tap(/^Switch person/);
    await comeIn(/^Farhan/);
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog', { name: 'Take payment' })).toBeNull();
    expect(locked()).toBe(false);
    expect(document.activeElement?.textContent).toBe('New order.');
  });

  it('covers the page that Back brings, and one that is loaded while nobody is in', async () => {
    const { unmount } = render(createElement(Page));
    tap(/^Switch person/);
    unmount();
    render(createElement(Page));
    expect(locked()).toBe(true);
    await comeIn(/^Ravi/);
    expect(locked()).toBe(false);
    cleanup();
    render(createElement(Page, { isIn: false }));
    expect(locked()).toBe(true);
    expect(screen.queryByRole('button', { name: /^Switch person/ })).toBeNull();
  });

  it('stays when it is closed any other way', () => {
    render(createElement(Page));
    tap(/^Switch person/);
    act(() => screen.getByRole<HTMLDialogElement>('dialog', { name: 'Who’s here?' }).close());
    expect(screen.getByRole<HTMLDialogElement>('dialog', { name: 'Who’s here?' }).open).toBe(true);
  });

  it('locks by itself after 15 minutes without a tap, and not before', () => {
    render(createElement(Page));
    act(() => vi.advanceTimersByTime(LOCK_AFTER_MS - 60_000));
    fireEvent.pointerDown(document.body);
    act(() => vi.advanceTimersByTime(LOCK_AFTER_MS - 60_000));
    expect(locked()).toBe(false);
    act(() => vi.advanceTimersByTime(80_000));
    expect(locked()).toBe(true);
  });

  it('waits for a payment that is being recorded', () => {
    const { rerender } = render(createElement(Page, { sheet: true, held: true }));
    act(() => vi.advanceTimersByTime(LOCK_AFTER_MS * 2));
    expect(locked()).toBe(false);
    rerender(createElement(Page, { sheet: true, held: false }));
    act(() => vi.advanceTimersByTime(20_000));
    expect(locked()).toBe(true);
  });

  it('takes a name without a PIN in a cut, and leaves the first person’s page for anyone else', () => {
    net.isOn = false;
    render(createElement(Page));
    tap(/^Switch person/);
    expect(screen.getByText(/No internet, so no PIN/)).toBeTruthy();
    tap(/^Ravi/);
    expect(locked()).toBe(false);
    expect(net.goTo).not.toHaveBeenCalled();
    tap(/^Switch person/);
    tap(/^Farhan/);
    expect(actions.pickByName).toHaveBeenLastCalledWith('b');
    expect(net.goTo).toHaveBeenCalledOnce();
    // The page under it was made for Ravi, so it stays covered until it has gone.
    expect(locked()).toBe(true);
    expect(actions.enter).not.toHaveBeenCalled();
  });

  it('lets only the person who was in go on in a cut, on a device that can’t sell without internet', () => {
    net.isOn = false;
    net.canSell = false;
    render(createElement(Page));
    tap(/^Switch person/);
    expect(screen.getByText(/can’t sell without it yet/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /^Farhan/ }) as HTMLButtonElement).disabled).toBe(true);
    tap(/^Ravi/);
    expect(locked()).toBe(false);
  });
});
