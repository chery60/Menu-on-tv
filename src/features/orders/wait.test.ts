import { describe, expect, it } from 'vitest';
import type { Order } from './schema';
import { later, line, NOW, order } from './test-fixtures';
import { averageMinutes } from './wait';

const at = (minutes: number): string => later(minutes).toISOString();
/** Ready `ago` minutes before now, after `took` minutes in the kitchen. */
const cooked = (took: number, ago = 10, change: Partial<Order> = {}): Order => order({ state: 'completed', queuedAt: at(-ago - took), readyAt: at(-ago), endedAt: at(-ago + 1), lines: [line({ state: 'done', doneAt: at(-ago) })], ...change });
const many = (count: number, took: number, ago?: number, change?: Partial<Order>): Order[] => Array.from({ length: count }, () => cooked(took, ago, change));

describe('how long orders take', () => {
  it('is the average, in whole minutes, of five or more in the last two hours', () => {
    expect(averageMinutes([cooked(8), cooked(10), cooked(12), cooked(14), cooked(17)], NOW)).toBe(12);
    expect(averageMinutes(many(4, 12), NOW)).toBeNull();
    expect(averageMinutes([...many(4, 12), ...many(20, 12, 121)], NOW)).toBeNull();
    expect(averageMinutes(many(5, 0.2), NOW)).toBe(1);
  });

  it('goes by the last 20 that became ready, in whatever order they come', () => {
    expect(averageMinutes([...many(30, 40, 60), ...many(20, 10, 5)], NOW)).toBe(10);
  });

  it('counts one that is ready and not collected, and not one still cooking or cancelled', () => {
    expect(averageMinutes(many(5, 12, 10, { state: 'ready', endedAt: null }), NOW)).toBe(12);
    for (const state of ['preparing', 'cancelled', 'closed'] as const) expect(averageMinutes([...many(4, 12), cooked(12, 10, { state })], NOW)).toBeNull();
  });

  it('leaves out tests, orders sold without internet, ones handed over at once, and ones nobody marked for 90 minutes', () => {
    const odd = [cooked(12, 10, { test: true }), cooked(12, 10, { offline: { ref: 'KTP-1', pricesDiffer: false } }), cooked(0), cooked(91)];
    expect(averageMinutes([...many(4, 12), ...odd], NOW)).toBeNull();
    expect(averageMinutes([...many(5, 12), ...odd], NOW)).toBe(12);
  });

  it('isn’t changed by taking back a collected order, which only starts its 45 minutes again', () => {
    expect(averageMinutes(many(5, 12, 30, { state: 'ready', readyAt: at(0), endedAt: null }), NOW)).toBe(12);
  });
});
