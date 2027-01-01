// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, Fragment, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sheet } from '@/features/menu/components/sheet';
import { LOCK_AFTER_MS, type NameTag, type PinAnswer } from '@/features/counter/contract';
import { CounterLock } from './counter-lock';
import { enterCounter, forgetCounter } from './locked';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
const net = vi.hoisted(() => ({ isOn: true, canSell: true, picked: false, isOut: false, isOurs: false, goTo: vi.fn() }));
vi.mock('@/features/orders/offline', () => ({ readDraft: () => ({ cart: [{}] }), useSnapshot: () => (net.picked ? { pickedAfter: ['a'] } : null), useSending: () => ({ isSignedOut: net.isOut }), useIsOurFault: () => net.isOurs }));
vi.mock('@/features/orders/components/offline/carry-on', () => ({ useWork: () => null, useCut: () => ({ isCut: !net.isOn, canCarryOn: net.isOn ? null : net.canSell }), goTo: net.goTo }));

const people: readonly NameTag[] = [
  { userId: 'a', name: 'Ravi', job: 'cashier', hasPin: true },
  { userId: 'b', name: 'Farhan', job: 'manager', hasPin: true },
];
const actions = { leave: vi.fn(async () => undefined), enter: vi.fn(async (): Promise<PinAnswer> => ({ status: 'in' })), pickOwn: vi.fn(async () => null), pickByName: vi.fn(), tapped: vi.fn() };

/** A page with something half typed, and a sheet that can be open over it. */
function Page({ sheet = false, held = false, here = people[0] }: { readonly sheet?: boolean; readonly held?: boolean; /** Who the server made it for. */ readonly here?: NameTag | null }) {
  const [isOpen, setIsOpen] = useState(sheet);
  return createElement(
    Fragment,
    null,
    createElement(CounterLock, { restaurant: 'Masala Mornings', people, here, actions }),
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
  net.picked = false;
  net.isOut = false;
  net.isOurs = false;
  document.cookie = 'mt_counter_locked=; path=/; max-age=0';
  forgetCounter();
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

  it('stays over the first person’s page until it is there for someone else, and closes what was open', async () => {
    const { rerender } = render(createElement(Page, { sheet: true }));
    tap(/^Switch person/);
    await comeIn(/^Farhan/);
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog', { name: 'Take payment' })).toBeNull();
    // The answer brought nothing new: Ravi's page may show what Farhan may not see.
    expect(locked()).toBe(true);
    expect(screen.getByText('The page didn’t open. Type your PIN again.')).toBeTruthy();
    rerender(createElement(Page, { sheet: true, here: people[1] }));
    expect(locked()).toBe(false);
    expect(document.activeElement?.textContent).toBe('New order.');
  });

  it('covers an earlier page that was made for someone else, and reads it again', () => {
    enterCounter('b');
    const { rerender } = render(createElement(Page));
    expect(locked()).toBe(true);
    expect(refresh).toHaveBeenCalledOnce();
    rerender(createElement(Page, { here: people[1] }));
    expect(locked()).toBe(false);
  });

  it('tells the server again once the internet is back, for a lock made in a cut', () => {
    net.isOn = false;
    const { rerender } = render(createElement(Page));
    tap(/^Switch person/);
    expect(actions.leave).not.toHaveBeenCalled();
    net.isOn = true;
    rerender(createElement(Page));
    expect(actions.leave).toHaveBeenCalledOnce();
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
    render(createElement(Page, { here: null }));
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
    expect(actions.tapped).toHaveBeenCalledOnce();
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

  it('doesn’t blame the internet when it’s our server that fails', () => {
    net.isOn = false;
    net.isOurs = true;
    render(createElement(Page));
    tap(/^Switch person/);
    expect(screen.getByRole('dialog').textContent).toContain('MenuOnTV is down, so no PIN. The record says you were picked. Your internet is fine.');
    expect(screen.getByRole('dialog').textContent).not.toMatch(/No internet|the internet/);
  });

  it('goes on to the page for selling when our server fails, also for who was in: a live page that is read again would ask for the name once more', () => {
    net.isOn = false;
    net.isOurs = true;
    render(createElement(Page));
    tap(/^Switch person/);
    tap(/^Ravi/);
    expect(actions.pickByName).toHaveBeenCalledWith('a');
    expect(net.goTo).toHaveBeenCalledOnce();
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

  it('asks for a PIN again once the internet is back, from someone who was picked by name', () => {
    net.isOn = false;
    const { rerender } = render(createElement(Page));
    tap(/^Switch person/);
    tap(/^Ravi/);
    net.picked = true;
    rerender(createElement(Page));
    expect(locked()).toBe(false);
    net.isOn = true;
    rerender(createElement(Page));
    expect(locked()).toBe(true);
  });

  it('locks once the server says nobody is in, also when the note of who was picked was gone before this was there', async () => {
    // The sender put them out while the page was loading, and the page was still made for whoever had been in.
    const { rerender } = render(createElement(Page));
    expect(locked()).toBe(false);
    net.isOut = true;
    rerender(createElement(Page));
    expect(screen.getByRole<HTMLDialogElement>('dialog', { name: 'Who’s here?' }).open).toBe(true);
    expect(document.activeElement?.closest('dialog')).toBeTruthy();
    // A right PIN clears it before the page opens.
    actions.enter.mockImplementationOnce(async () => {
      net.isOut = false;
      return { status: 'in' };
    });
    await comeIn(/^Ravi/);
    expect(locked()).toBe(false);
  });

  it('marks every request from here as nobody’s while it is locked, and also after a name was picked in a cut', () => {
    net.isOn = false;
    render(createElement(Page));
    expect(document.cookie).toBe('');
    tap(/^Switch person/);
    expect(document.cookie).toBe('mt_counter_locked=1');
    tap(/^Ravi/);
    expect(locked()).toBe(false);
    expect(document.cookie).toBe('mt_counter_locked=1');
  });

  it('says so when it can’t note who was picked, and lets nobody in', () => {
    net.isOn = false;
    render(createElement(Page));
    tap(/^Switch person/);
    actions.pickByName.mockImplementationOnce(() => {
      throw new Error('full');
    });
    tap(/^Farhan/);
    expect(screen.getByText(/storage is full or blocked/)).toBeTruthy();
    expect(net.goTo).not.toHaveBeenCalled();
    expect(locked()).toBe(true);
  });

  it('has the way out for an owner, but not in a cut, when no code can come', () => {
    const { rerender } = render(createElement(Page));
    tap(/^Switch person/);
    expect(screen.getByRole('link', { name: 'Stop using this as the counter' }).getAttribute('href')).toBe('/sign-in?counter=stop&next=/studio/orders');
    net.isOn = false;
    rerender(createElement(Page));
    expect(screen.queryByRole('link')).toBeNull();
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
