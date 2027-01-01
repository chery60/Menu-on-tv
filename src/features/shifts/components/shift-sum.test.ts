import { describe, expect, it } from 'vitest';
import { rupees } from '@/features/orders/components/guest/cart';
import type { ShiftResult } from '../contract';
import { differenceText, isSmall, needsLookText, sumRows } from './shift-sum';

const shift: ShiftResult = {
  shiftId: 's',
  startedAt: '2027-01-01T03:40:00.000Z',
  endedAt: '2027-01-01T17:12:00.000Z',
  startPaise: 50_000,
  takenPaise: 30_000,
  putIn: [],
  givenBackPaise: 5_000,
  takenOut: [{ id: 'm', kind: 'out', at: '2027-01-01T05:00:00.000Z', reason: 'paid for milk', paise: 10_000 }],
  expectedPaise: 65_000,
  countedPaise: 64_000,
  staysPaise: null,
  latePaise: 0,
  needsLook: null,
};

describe('what a shift came to', () => {
  it('says short, extra and right in the same words', () => {
    expect(differenceText(shift, rupees)).toBe('₹10 short.');
    expect(differenceText({ ...shift, countedPaise: 68_000 }, rupees)).toBe('₹30 extra.');
    expect(differenceText({ ...shift, countedPaise: 65_000 }, rupees)).toBe('It matches.');
  });

  it('says what waited for a look, and the cash only when there is some', () => {
    const rupees = (paise: number): string => `₹${paise / 100}`;
    expect(needsLookText({ sales: 1, cashPaise: 28_000 }, rupees)).toBe('1 sale needed a look when this was counted: ₹280 in cash. It isn’t in this count.');
    expect(needsLookText({ sales: 2, cashPaise: 0 }, rupees)).toBe('2 sales needed a look when this was counted. They aren’t in this count.');
  });

  it('has a kind word for ₹100 or less, short or extra, and none for more or for nothing', () => {
    expect([-10_000, -10_100, 10_000, 10_100, 0].map((difference) => isSmall({ expectedPaise: 65_000, countedPaise: 65_000 + difference }))).toEqual([true, false, true, false, false]);
  });

  it('writes out rows that add up to the expected cash', () => {
    const rows = sumRows(shift);
    expect(rows.map(({ name }) => name)).toEqual(['At the start', 'Cash taken', 'Given back', 'Taken out: paid for milk']);
    expect(rows.reduce((sum, { paise }) => sum + paise, 0)).toBe(shift.expectedPaise);
  });
});
