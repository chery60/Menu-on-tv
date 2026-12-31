import { describe, expect, it } from 'vitest';
import { rupees } from '@/features/orders/components/guest/cart';
import { differenceText, isSmall, sumRows, type ShiftResult } from './shift-sum';

const shift: ShiftResult = { startPaise: 50_000, takenPaise: 30_000, putIn: [], givenBackPaise: 5_000, takenOut: [{ reason: 'paid for milk', paise: 10_000 }], expectedPaise: 65_000, countedPaise: 64_000 };

describe('what a shift came to', () => {
  it('says short, extra and right in the same words', () => {
    expect(differenceText(shift, rupees)).toBe('₹10 short.');
    expect(differenceText({ ...shift, countedPaise: 68_000 }, rupees)).toBe('₹30 extra.');
    expect(differenceText({ ...shift, countedPaise: 65_000 }, rupees)).toBe('It matches.');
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
