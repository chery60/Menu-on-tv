// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveSale } from '../../offline';
import { fakeLocks, keepSnapshot, order, payment } from '../../offline/fixtures';
import type { ActionState } from '@/app/studio/action-state';
import type { TableMove } from '../../move-table';
import type { PayRequest } from '../../settle';
import type { OrderRow, OrdersToday } from '../../setup-contract';
import { LiveOrders, type OrderRights } from './live-orders';
import { saySaved } from './saved-order';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const NOW = '2026-12-29T07:00:00.000Z';
const row = (number: number, more: Partial<OrderRow> = {}): OrderRow => ({
  orderId: `o${number}`,
  number,
  source: 'counter',
  service: 'takeaway',
  table: null,
  tableId: null,
  pickupName: '',
  state: 'ready',
  awaitingPayment: false,
  paid: false,
  refundDue: false,
  test: false,
  reason: null,
  placedAt: NOW,
  totalPaise: 4_500,
  canReopen: false,
  dishes: [{ text: '1 × Filter coffee', note: '', unavailable: false }],
  ...more,
});
const atTable = { service: 'dine-in', table: 'Table 4', tableId: 't4', source: 'table' } as const;
const today = (open: readonly OrderRow[], done: readonly OrderRow[] = []): OrdersToday => ({ open, done, completedCount: done.length, completedPaise: 0, waiting: open.length });
const move = vi.fn(async () => ({ status: 'ok' as const }));
const moveToTable = vi.fn<(next: TableMove) => Promise<ActionState>>(async () => ({ status: 'ok', message: '2 orders are now at Table 5.' }));
const places = ['Table 4', 'Table 5', 'Terrace by the big window'].map((name, index) => ({ id: `t${index + 4}`, name }));
const EVERYTHING: OrderRights = { take: true, pay: true, cancel: true, cancelPaid: true, giveBack: true };
const view = (orders: OrdersToday, can = EVERYTHING) => createElement(LiveOrders, { orders, now: Date.parse(NOW), timeZone: 'Asia/Kolkata', move, moveToTable, places, take: vi.fn(), loadSlip: vi.fn(), canDiscount: true, can, payFor: null });
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const isMain = (element: HTMLElement): boolean => element.className.split(' ').includes('bg-chilli');

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it.each([[false, 'No orders right now. New ones show here by themselves.'], [true, 'Every order is finished.']])('promises new orders only while ordering is on (off: %s)', (isOff, says) => {
  render(createElement(LiveOrders, { ...view(today([])).props, isOff }));
  expect(screen.getByText(says)).toBeTruthy();
});

it('puts refunds and food to hand over above the tables to pay, and the rest below', () => {
  render(view(today([row(1, { ...atTable, state: 'preparing' }), row(2), row(3, { awaitingPayment: true, state: 'placed' }), row(4, { paid: true, refundDue: true })])));
  expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent?.replace(/ \d+$/, ''))).toEqual(['Refund to give', 'Ready to hand over', 'Tables to pay', 'Waiting for payment', 'In the kitchen']);
});

it('asks for the money first when food that isn’t paid is collected, and says so if it goes without', async () => {
  const { rerender } = render(view(today([row(16)])));
  expect(isMain(button('Take payment for order 16'))).toBe(true);
  expect(isMain(button('Collected'))).toBe(false);
  fireEvent.click(button('Collected'));
  await screen.findByText(/Order 16 collected, ₹45 not paid\./);
  expect(button('Undo')).toBeTruthy();
  rerender(view(today([], [row(16, { state: 'completed', paid: true })])));
  expect(screen.getByText(/Order 16 collected\./)).toBeTruthy();
});

const buttons = (): readonly string[] => screen.getAllByRole('button').map((one) => one.getAttribute('aria-label') ?? one.textContent ?? '');

it('gives a cashier no way to cancel a paid order or give money back, and says who can', () => {
  const cashier = { ...EVERYTHING, cancelPaid: false, giveBack: false };
  render(view(today([row(5, { paid: true }), row(6), row(7, { paid: true, refundDue: true, state: 'cancelled' })]), cashier));
  expect(buttons()).toEqual(['Collected', 'Take payment for order 6', 'Collected', 'Change order 6']);
  expect(screen.getByText('The guest is owed ₹45. An owner or a manager gives it back.')).toBeTruthy();
});

it('gives the kitchen only what it does: hand over, with no money on the page to take', () => {
  const kitchen = { take: false, pay: false, cancel: false, cancelPaid: false, giveBack: false };
  render(view(today([row(8), row(9, { ...atTable, state: 'preparing' }), row(10, { awaitingPayment: true, state: 'placed' })], [row(11, { state: 'completed' })]), kitchen));
  expect(buttons()).toEqual(['Collected']);
  expect(screen.queryByText('Tables to pay')).toBeNull();
});

it('keeps handing over as the main button when it is paid, or a table pays later', async () => {
  render(view(today([row(17, { paid: true }), row(18, atTable)])));
  expect(isMain(button('Collected'))).toBe(true);
  expect(isMain(button('Served'))).toBe(true);
  expect(screen.queryByRole('button', { name: /Take payment for order/ })).toBeNull();
  fireEvent.click(button('Served'));
  await screen.findByText(/Order 18 served\./);
});

it('names what a paid order’s small button does', () => {
  render(view(today([row(19, { paid: true }), row(20)])));
  expect(button('Cancel order 19').textContent).toBe('Cancel order');
  expect(button('Cancel order 19').className).toContain('underline');
  expect(button('Change order 20').textContent).toBe('Change');
});

it('says what was odd about a sale made without internet, also once it is finished', () => {
  const offline = { ref: 'KTP-1', pricesDiffer: true, receivedAt: '2026-12-29T03:40:00.000Z' };
  const cancelled = { ref: 'KTP-2', pricesDiffer: false, receivedAt: NOW, told: true };
  render(view(today([], [row(21, { ...atTable, state: 'completed', placedAt: '2026-12-28T13:10:00.000Z', offline }), row(22, { state: 'cancelled', reason: 'Cancelled at the counter.', offline: cancelled })])));
  // Under "Tables to pay" and in "Finished today".
  expect(screen.getAllByText('A price or a name differs from your menu now. Sold 28 Dec, 6:40 pm. Arrived 29 Dec, 9:10 am.')).toHaveLength(2);
  expect(screen.getByText('The kitchen had been told.')).toBeTruthy();
});

describe('after an order was changed at the counter', () => {
  afterEach(() => {
    vi.useRealTimers();
    saySaved(null);
  });

  it('says it was saved, until something newer happens', async () => {
    saySaved({ number: 14, totalPaise: 24_000 });
    render(view(today([row(17, { paid: true })])));
    expect(screen.getByRole('status').textContent).toBe('Order 14 saved, ₹240.');
    fireEvent.click(button('Collected'));
    await screen.findByText(/Order 17 collected\./);
    expect(screen.queryByText(/saved/)).toBeNull();
  });

  it('doesn’t say it again on a later visit', () => {
    vi.useFakeTimers();
    saySaved({ number: 14, totalPaise: 24_000 });
    render(view(today([])));
    act(() => vi.advanceTimersByTime(5_000));
    expect(screen.getByText(/Order 14 saved/)).toBeTruthy();
    cleanup();
    vi.advanceTimersByTime(20_000);
    render(view(today([])));
    expect(screen.queryByText(/saved/)).toBeNull();
  });
});

describe('an order paid on this device and not recorded yet', () => {
  const take = vi.fn();
  /** Read by us at `readAt`. */
  const live = (orders: OrdersToday, payFor: string | null = null, readAt = NOW) => createElement(LiveOrders, { orders, now: Date.parse(readAt), timeZone: 'Asia/Kolkata', move, moveToTable, places, take, loadSlip: vi.fn(), canDiscount: true, can: EVERYTHING, payFor });
  const paidHere = async (...orderIds: readonly string[]): Promise<string> => {
    const saved = await saveSale(payment('p1', orderIds.map((orderId) => ({ orderId }))));
    return saved.ok ? saved.sale.sale.ref : '';
  };
  const inSheet = () => within(screen.getByRole('dialog', { hidden: true }));
  const sheetButtons = (): readonly (string | null)[] => inSheet().getAllByRole('button', { hidden: true }).map(({ textContent }) => textContent);

  beforeEach(() => {
    localStorage.clear();
    fakeLocks();
    keepSnapshot();
    vi.stubGlobal('fetch', vi.fn(async () => new Response()));
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });
  afterEach(() => vi.unstubAllGlobals());

  it('isn’t offered for payment again when it is opened to change it', async () => {
    const ref = await paidHere('o31');
    render(live(today([row(31, { state: 'preparing' })])));
    fireEvent.click(button('Change order 31'));
    expect(inSheet().getByText(`Being made, ₹45, paid here, ${ref}`)).toBeTruthy();
    expect(sheetButtons()).not.toContain('Take payment');
    expect(sheetButtons()).toContain('Cancel this order');
  });

  it('keeps its dishes until its payment is recorded, and says why', async () => {
    await paidHere('o31');
    render(live(today([row(31, { state: 'preparing' }), row(32, { state: 'preparing' })])));
    const WHY = 'Its payment waits on this device, so its dishes can’t change. For more food, take a new order.';
    fireEvent.click(button('Change order 31'));
    expect(inSheet().queryByText('Add or take off dishes')).toBeNull();
    expect(inSheet().getByText(WHY)).toBeTruthy();
    cleanup();
    render(live(today([row(32, { state: 'preparing' })])));
    fireEvent.click(button('Change order 32'));
    expect(inSheet().getByText('Add or take off dishes')).toBeTruthy();
    expect(inSheet().queryByText(WHY)).toBeNull();
  });

  it('can be changed all the same when we have it with other dishes: its card sends staff here', async () => {
    await paidHere('o31');
    const typed = { ...order('a'), ref: 'KTP-9' };
    localStorage.setItem(`menuontv.sale.${typed.secret}`, JSON.stringify({ restaurantId: 'r1', sale: typed, tried: true, takenBy: 'owner', state: { kind: 'look', message: 'No.', refusal: { kind: 'other-dishes', orderId: 'o31', orderNumber: 31 } } }));
    render(live(today([row(31, { state: 'preparing' })])));
    fireEvent.click(button('Change order 31'));
    expect(inSheet().getByText('Add or take off dishes')).toBeTruthy();
    expect(inSheet().queryByText(/can’t change/)).toBeNull();
  });

  it('isn’t offered by an address that opens its payment', async () => {
    const ref = await paidHere('o31');
    render(live(today([row(31)]), 'o31'));
    await waitFor(() => expect(inSheet().getByText(`Order 31 is paid here, slip ${ref}.`)).toBeTruthy());
    expect(sheetButtons().filter((text) => text?.startsWith('Record'))).toEqual([]);
  });

  it('leaves the rest of its table to pay, and tells us the paid one was left out on purpose', async () => {
    const ref = await paidHere('o31');
    take.mockResolvedValue({ status: 'error', message: 'No.' });
    render(live(today([row(31, atTable), row(32, { ...atTable, totalPaise: 9_000 })])));
    const table = button(/Table 4.*₹90/);
    expect(table.textContent).toContain('Order 32');
    expect(table.textContent).toContain(`Order 31 is paid here, slip ${ref}.`);
    fireEvent.click(table);
    expect(inSheet().getByText(`Order 31 is paid here, slip ${ref}.`)).toBeTruthy();
    fireEvent.click(inSheet().getByRole('button', { name: 'UPI', hidden: true }));
    fireEvent.click(inSheet().getByRole('button', { name: 'Record ₹90', hidden: true }));
    await waitFor(() => expect(take).toHaveBeenCalledOnce());
    expect(take.mock.calls[0][0] as PayRequest).toMatchObject({ orderIds: ['o32'], leftOutIds: ['o31'], seenTotalPaise: 9_000 });
  });

  describe('and then sent while its table’s next round is being paid', () => {
    const change = (state: object | null): void =>
      act(() => {
        const key = Object.keys(localStorage).find((name) => name.startsWith('menuontv.sale.')) ?? '';
        if (state) localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) ?? ''), state }));
        else localStorage.removeItem(key);
        window.dispatchEvent(new StorageEvent('storage', { key: null }));
      });
    const round = [row(31, atTable), row(32, { ...atTable, totalPaise: 9_000 })];
    const SENT_AT = '2026-12-29T07:00:05.000Z';
    const sent = { kind: 'sent', number: 7, untold: [], sentAt: SENT_AT };
    /** After the snapshot of `keepSnapshot`. */
    const LATER = '2026-12-30T07:00:00.000Z';

    it('keeps the total of the rest until we list it as paid, and asks for that once the payment is closed', async () => {
      await paidHere('o31');
      take.mockResolvedValue({ status: 'error', message: 'No.' });
      const { rerender } = render(live(today(round)));
      fireEvent.click(button(/Table 4.*₹90/));
      fireEvent.click(inSheet().getByRole('button', { name: 'UPI', hidden: true }));
      change(sent);
      change(null);
      fireEvent.click(inSheet().getByRole('button', { name: 'Record ₹90', hidden: true }));
      await waitFor(() => expect(take).toHaveBeenCalledOnce());
      expect(take.mock.calls[0][0] as PayRequest).toMatchObject({ orderIds: ['o32'], leftOutIds: ['o31'] });
      await inSheet().findByText('No.');
      // A refresh that fails loads the page again, and what is typed here would be gone.
      expect(router.refresh).not.toHaveBeenCalled();
      fireEvent.click(inSheet().getByRole('button', { name: 'Show what changed', hidden: true }));
      await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
      // Not recorded after all, as when an owner sorted it out: it is to pay again.
      rerender(live(today(round), null, LATER));
      await waitFor(() => expect(inSheet().getByText('Order 31')).toBeTruthy());
    });

    it.each([['is still listed here', false], ['is forgotten here', true]])('isn’t offered again by orders we read before it was sent, while it %s', async (_when, isForgotten) => {
      // The device's own clock is 3 hours behind. It has no say in this.
      vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(NOW) - 3 * 60 * 60_000 });
      try {
        const ref = await paidHere('o31');
        const { rerender } = render(live(today([row(31)])));
        change(sent);
        if (isForgotten) change(null);
        rerender(live(today([row(31)]), null, '2026-12-29T07:00:04.999Z'));
        expect(screen.getByText(`Paid here, ${ref}`)).toBeTruthy();
        expect(screen.queryByRole('button', { name: /Take payment/ })).toBeNull();
        // Read since, and still not paid: it is to pay.
        rerender(live(today([row(31)]), null, isForgotten ? LATER : SENT_AT));
        expect(button('Take payment for order 31')).toBeTruthy();
      } finally {
        vi.useRealTimers();
      }
    });

    it('isn’t offered by a page that opens with orders from before it was sent', async () => {
      const ref = await paidHere('o31');
      change(sent);
      render(live(today([row(31)])));
      expect(screen.getByText(`Paid here, ${ref}`)).toBeTruthy();
    });

    it('asks for newer orders as soon as the payment is closed', async () => {
      await paidHere('o31');
      render(live(today(round)));
      fireEvent.click(button(/Table 4.*₹90/));
      change(null);
      await act(async () => void (await new Promise((done) => setTimeout(done, 20))));
      expect(router.refresh).not.toHaveBeenCalled();
      fireEvent.click(button('Close'));
      fireEvent(screen.getByRole('dialog', { hidden: true }), new Event('close'));
      await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    });

    it('is to pay again when we refuse the payment', async () => {
      await paidHere('o31');
      render(live(today(round)));
      fireEvent.click(button(/Table 4.*₹90/));
      change({ kind: 'look', message: 'No.', refusal: { kind: 'amount', orderNumbers: [31], totalPaise: 5_000 } });
      expect(inSheet().getByText('Order 31')).toBeTruthy();
      expect(inSheet().queryByText(/is paid here/)).toBeNull();
    });
  });

  it('is plain text once all of its table is paid here', async () => {
    const ref = await paidHere('o31', 'o32');
    render(live(today([row(31, atTable), row(32, atTable)])));
    expect(screen.getAllByText(`Paid here, ${ref}`).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Table 4/ })).toBeNull();
    expect(screen.getByRole('heading', { name: /^Tables to pay/ }).textContent?.trim()).toBe('Tables to pay');
  });

  it('isn’t counted among the tables to pay once all of its table is paid here', async () => {
    await paidHere('o31');
    render(live(today([row(31, atTable), row(32, { ...atTable, table: 'Table 5', tableId: 't5' })])));
    expect(screen.getByRole('heading', { name: 'Tables to pay 1' })).toBeTruthy();
  });

  it('isn’t called unpaid once it is handed over', async () => {
    await paidHere('o31');
    const { rerender } = render(live(today([row(31)])));
    fireEvent.click(button('Collected'));
    await screen.findByText('Undo');
    rerender(live(today([], [row(31, { state: 'completed' })])));
    expect(screen.queryByText(/not paid/)).toBeNull();
  });

  it('stays in its own payment while that is on its way, though it is noted here already', async () => {
    take.mockReturnValue(new Promise(() => undefined));
    render(live(today([row(31)]), 'o31'));
    fireEvent.click(inSheet().getByRole('button', { name: 'UPI', hidden: true }));
    fireEvent.click(inSheet().getByRole('button', { name: 'Record ₹45', hidden: true }));
    await waitFor(() => expect(take).toHaveBeenCalled());
    await act(() => paidHere('o31'));
    expect(inSheet().getByRole('button', { name: 'Record ₹45', hidden: true })).toBeTruthy();
    expect(inSheet().queryByText(/paid here/)).toBeNull();
  });
});

describe('moving to another table', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });
  const round = (number: number, more: Partial<OrderRow> = {}) => row(number, { ...atTable, state: 'preparing', ...more });
  const openPicker = (number: number): void => {
    fireEvent.click(button(`Change order ${number}`));
    fireEvent.click(button('Move to another table'));
  };

  it('offers no way to the page for new orders while ordering is off: it would come straight back', () => {
    render(createElement(LiveOrders, { ...view(today([row(1)])).props, isOff: true }));
    fireEvent.click(button('Change order 1'));
    expect(screen.getByText('To add or take off dishes, turn on ordering first.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Add or take off dishes' })).toBeNull();
  });

  it('moves everything unpaid at the table, says when it joins a bill, and says where they are', async () => {
    render(view(today([round(14), round(15), round(20, { table: 'Table 5', tableId: 't5', totalPaise: 30_000 })])));
    openPicker(14);
    expect(screen.queryByRole('radio', { name: 'Table 4' })).toBeNull();
    fireEvent.click(button('Pick a table'));
    expect(moveToTable).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: 'Table 5 ₹300 to pay' }));
    expect(screen.getByText('Table 5 already has ₹300 to pay. It will be one bill.')).toBeTruthy();
    fireEvent.click(button('Move 2 orders to Table 5'));
    expect(moveToTable).toHaveBeenCalledWith({ orderIds: ['o14', 'o15'], fromTableId: 't4', toTableId: 't5' });
    const said = await screen.findByText('2 orders are now at Table 5.');
    await waitFor(() => expect(document.activeElement?.contains(said)).toBe(true));
  });

  it('moves only one when asked', () => {
    render(view(today([round(14), round(15)])));
    openPicker(14);
    fireEvent.click(screen.getByRole('radio', { name: 'Only order 14 ₹45' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Table 5' }));
    fireEvent.click(button('Move order 14 to Table 5'));
    expect(moveToTable).toHaveBeenCalledWith({ orderIds: ['o14'], fromTableId: 't4', toTableId: 't5' });
  });

  it('keeps the reason in the sheet and gets the page as it is now when someone was quicker', async () => {
    moveToTable.mockResolvedValueOnce({ status: 'error', message: 'Order 14 is at Table 6 now, so nothing was moved.' });
    const { rerender } = render(view(today([round(14), round(15)])));
    openPicker(14);
    fireEvent.click(screen.getByRole('radio', { name: 'Only order 14 ₹45' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Table 5' }));
    fireEvent.click(button('Move order 14 to Table 5'));
    await screen.findByText('Order 14 is at Table 6 now, so nothing was moved.');
    expect(router.refresh).toHaveBeenCalled();
    // Other guests sit there: they don't come along, and the table is picked again.
    const six = { table: 'Table 6', tableId: 't6' };
    rerender(view(today([round(14, six), round(20, six), round(15)])));
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Only order 14 ₹45' }).checked).toBe(true);
    expect(button('Pick a table')).toBeTruthy();
    expect(screen.getByText('Order 14 is at Table 6 now, so nothing was moved.')).toBeTruthy();
  });

  const served = (number: number, more: Partial<OrderRow> = {}) => round(number, { state: 'completed', ...more });
  const moveLink = () => screen.queryByRole('button', { name: 'Move to another table, Table 4' });

  it('moves a table whose orders are all served, from its row, all of them or any one', async () => {
    render(view(today([], [served(15), served(14)])));
    fireEvent.click(moveLink()!);
    expect(screen.getByRole('dialog', { name: 'Table 4' })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'All 2 orders at Table 4 ₹90' }).checked).toBe(true);
    expect(screen.getByRole('radio', { name: 'Order 15 ₹45' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Order 14 ₹45' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Table 5' }));
    expect(button('Move order 14 to Table 5')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'All 2 orders at Table 4 ₹90' }));
    fireEvent.click(button('Move 2 orders to Table 5'));
    const { orderIds, ...way } = moveToTable.mock.calls[0][0];
    expect([...orderIds].sort()).toEqual(['o14', 'o15']);
    expect(way).toEqual({ fromTableId: 't4', toTableId: 't5' });
    await screen.findByText('2 orders are now at Table 5.');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers it on the row only when everything was brought, to someone who takes orders', () => {
    const { rerender } = render(view(today([round(15)], [served(14)])));
    expect(moveLink()).toBeNull();
    rerender(view(today([], [served(14)]), { ...EVERYTHING, take: false }));
    expect(moveLink()).toBeNull();
    rerender(view(today([], [served(14, { paid: true })])));
    expect(moveLink()).toBeNull();
  });

  it('isn’t offered for takeaway or a paid order, which says why', () => {
    render(view(today([row(16, { state: 'preparing' }), round(17, { paid: true })])));
    fireEvent.click(button('Change order 16'));
    expect(screen.queryByText('Move to another table')).toBeNull();
    fireEvent.click(button('Close'));
    fireEvent.click(button('Cancel order 17'));
    expect(screen.queryByText('Move to another table')).toBeNull();
    expect(screen.getByText('Paid, so it stays at Table 4. If they moved, tell the kitchen where to take it.')).toBeTruthy();
  });
});
