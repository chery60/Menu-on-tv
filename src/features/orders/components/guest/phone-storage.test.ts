import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { newOrderSecret } from './order-api';
import { emptyVisit, findOrder, forgetOrder, ordersToday, readVisit, rememberOrder, saveVisit, updateOrder } from './phone-storage';

const TODAY = '2026-12-29';
const line = { itemId: 'dosa', name: 'Masala dosa', size: '', quantity: 2, note: '' };

function storage(blocked: boolean): Pick<Storage, 'getItem' | 'setItem'> {
  const kept = new Map<string, string>();
  const guard = (): void => {
    if (blocked) throw new DOMException('Blocked', 'SecurityError');
  };
  return {
    getItem: (key) => (guard(), kept.get(key) ?? null),
    setItem: (key, value) => (guard(), void kept.set(key, value)),
  };
}

describe.each([
  ['storage works', false],
  ['the browser blocks storage', true],
])('when %s', (_, blocked) => {
  beforeEach(() => vi.stubGlobal('window', { localStorage: storage(blocked) }));
  afterEach(() => vi.unstubAllGlobals());

  test('the cart and the choices come back for the same QR code, only on the same day', () => {
    const link = `link-${blocked}`;
    saveVisit(link, { ...emptyVisit(TODAY), cart: [line], service: 'dine-in', tableId: 't4' });
    expect(readVisit(link, TODAY)).toMatchObject({ cart: [line], service: 'dine-in', tableId: 't4' });
    expect(readVisit(link, '2026-12-30')).toEqual(emptyVisit('2026-12-30'));
    expect(readVisit('another', TODAY)).toEqual(emptyVisit(TODAY));
  });

  test('today’s orders are listed newest first for the QR code they came from', () => {
    const [first, second, elsewhere] = [newOrderSecret(), newOrderSecret(), newOrderSecret()];
    rememberOrder({ secret: newOrderSecret(), number: 9, link: 'a', day: '2026-12-28', notify: false });
    rememberOrder({ secret: first, number: 41, link: 'a', day: TODAY, notify: false });
    rememberOrder({ secret: elsewhere, number: 7, link: 'b', day: TODAY, notify: false });
    rememberOrder({ secret: second, number: 42, link: 'a', day: TODAY, notify: false });
    expect(ordersToday('a', TODAY).map((order) => order.number)).toEqual([42, 41]);
    updateOrder(first, { notify: true });
    expect(findOrder(first)?.notify).toBe(true);
    forgetOrder(first);
    expect(ordersToday('a', TODAY).map((order) => order.number)).toEqual([42]);
  });
});

test('damaged storage reads as empty', () => {
  vi.stubGlobal('window', { localStorage: { getItem: () => '{"day":', setItem: () => undefined } });
  expect(readVisit('x', TODAY)).toEqual(emptyVisit(TODAY));
  vi.unstubAllGlobals();
});
