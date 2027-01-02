// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderRow } from '../../setup-contract';
import { plainStyle } from '../plain-style';
import { changeSince } from './still-owed';
import { TakePayment } from './take-payment';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
const ours = vi.hoisted(() => ({ answer: 'current', unpaid: [] as object[], asked: 0 }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/qr-path', () => ({ qrPath: (text: string) => ({ size: 1, path: text }) }));
vi.mock('../../offline/snapshot', async (load) => ({
  ...(await load<object>()),
  refreshSnapshot: async () => {
    ours.asked += 1;
    return ours.answer;
  },
  readSnapshot: () => ({ unpaid: ours.unpaid }),
}));

const T4 = { id: 't4', name: 'Table 4' };
const owed = (number: number, totalPaise: number, table: typeof T4 | null = null) => ({ orderId: `o${number}`, number, table, totalPaise });
const row = (number: number, totalPaise: number, table: typeof T4 | null = null, more: object = {}) =>
  ({ ...owed(number, totalPaise), table: table?.name ?? null, tableId: table?.id ?? null, placedAt: `2027-01-01T0${number}:00:00.000Z`, dishes: [], paid: false, state: 'preparing', ...more }) as unknown as OrderRow;
const same = (paise: number): number => paise;

describe('what is different from what the code asks for', () => {
  const asked = { orders: [{ orderId: 'o1', number: 1, table: 'Table 4', totalPaise: 34_000 }], knownIds: ['o1', 'o2'], tableId: 't4' };
  it.each([
    ['nothing', [owed(1, 34_000, T4), owed(2, 5_000, T4), owed(3, 5_000)], null],
    ['its total', [owed(1, 30_000, T4)], 'The total changed. It’s now ₹300.'],
    ['it is paid, cancelled or closed', [owed(2, 5_000, T4)], 'Order 1 isn’t to pay any more.'],
    ['its table', [owed(1, 34_000, { id: 't5', name: 'Table 5' })], 'Order 1 moved to Table 5.'],
    ['a new round for the table', [owed(1, 34_000, T4), owed(3, 5_000, T4)], 'Table 4 has another order, 3.'],
  ])('%s', (_what, unpaid, message) => {
    expect(changeSince(asked, unpaid, same)?.message ?? null).toBe(message);
  });
  it('says the new total with the discount off', () => {
    expect(changeSince(asked, [owed(1, 30_000, T4)], (paise) => paise * 0.9)?.message).toBe('The total changed. It’s now ₹270.');
  });
});

const code = (): string | null => new URLSearchParams(document.querySelector('svg[role=img] path')?.getAttribute('d')?.split('?')[1]).get('am');
const tap = (name: string | RegExp): boolean => fireEvent.click(screen.getByRole('button', { name, hidden: true }));
const button = (name: string | RegExp) => screen.queryByRole('button', { name, hidden: true });
const wait = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('a code on the screen', () => {
  beforeEach(() => {
    vi.stubGlobal('getComputedStyle', plainStyle);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.clearAllMocks();
    Object.assign(ours, { answer: 'current', unpaid: [owed(1, 34_000)], asked: 0 });
    localStorage.clear();
    vi.stubGlobal('IntersectionObserver', class { observe = () => undefined; disconnect = () => undefined; });
    vi.stubGlobal('fetch', vi.fn(async () => new Response()));
    HTMLElement.prototype.scrollIntoView = () => undefined;
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const props = { title: 'Payment', slips: new Map(), canDiscount: true, payTo: { upi: { id: 'chai@okaxis', name: 'Chai Point' }, timeZone: 'Asia/Kolkata' }, take: vi.fn(), loadSlip: vi.fn(), onClose: vi.fn(), onLeave: vi.fn() };
  const sheet = (orders: readonly OrderRow[]) => {
    const { rerender } = render(createElement(TakePayment, { ...props, orders }));
    return (now: readonly OrderRow[], find?: (id: string) => OrderRow | undefined): void => rerender(createElement(TakePayment, { ...props, orders: now, find }));
  };

  it('goes at once when the total changes, and comes back for the new one only when asked', async () => {
    const page = sheet([row(1, 34_000)]);
    tap('UPI');
    await wait(4_000);
    expect(code()).toBe('340.00');
    ours.unpaid = [owed(1, 30_000)];
    await wait(6_000);
    expect(code()).toBeNull();
    expect(screen.getByText('The total changed. It’s now ₹300.')).toBeTruthy();
    expect(router.refresh).not.toHaveBeenCalled();
    // The new page and the new code come together.
    router.refresh.mockImplementationOnce(() => page([row(1, 30_000)]));
    tap('Show what changed');
    await wait(100);
    expect(router.refresh).toHaveBeenCalledOnce();
    expect(code()).toBe('300.00');
    expect(screen.getByText('This is the new total, ₹300. It was ₹340.')).toBeTruthy();
    expect(screen.getByText('Now ₹300. It was ₹340.')).toBeTruthy();
    expect(button('Record ₹300')).toBeTruthy();
    ours.unpaid = [owed(1, 26_000)];
    await wait(6_000);
    expect(code()).toBeNull();
    expect(screen.getByText('The total changed. It’s now ₹260.')).toBeTruthy();
  });

  it('goes when the order was paid elsewhere, and says so', async () => {
    const page = sheet([row(1, 34_000)]);
    tap('UPI');
    ours.unpaid = [];
    await wait(6_000);
    expect(code()).toBeNull();
    expect(screen.getByText('Order 1 isn’t to pay any more.')).toBeTruthy();
    router.refresh.mockImplementationOnce(() => page([], () => row(1, 34_000, null, { paid: true })));
    tap('Show what changed');
    await wait(100);
    expect(screen.getByText('Order 1 was paid.')).toBeTruthy();
    expect(screen.getByText('Nothing is left to pay here.')).toBeTruthy();
  });

  it('stays when we can’t be reached', async () => {
    Object.assign(ours, { answer: 'no-answer', unpaid: [] });
    sheet([row(1, 34_000)]);
    tap('UPI');
    await wait(20_000);
    expect(code()).toBe('340.00');
  });

  it('is all that is looked after: without one nobody asks', async () => {
    sheet([row(1, 34_000)]);
    tap('Cash');
    await wait(20_000);
    expect(ours.asked).toBe(0);
    tap('UPI');
    await wait(100);
    expect(ours.asked).toBe(1);
    tap('Card');
    await wait(20_000);
    expect(ours.asked).toBe(1);
  });
});
