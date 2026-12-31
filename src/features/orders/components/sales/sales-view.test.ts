import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SalesReport } from '../../sales-report-contract';
import { SalesView } from './sales-view';

const day = '2026-12-29';
const nothing: SalesReport = {
  by: 'day', on: day, today: '2026-12-31', from: day, to: day, isUnfinished: false, previous: '2026-12-28', next: '2026-12-30',
  dishesPaise: 0, discountPaise: 0, billedPaise: 0, takings: { byMethod: { cash: 0, upi: 0, card: 0 }, takenPaise: 0, refundedPaise: 0, keptPaise: 0 },
  billCount: 0, averageBillPaise: null, comparison: { kind: 'none' }, dishes: [], categories: [], hours: [], days: [], places: [], lateBills: 0,
};
const sold: SalesReport = {
  ...nothing,
  dishesPaise: 30_000, discountPaise: 3_000, billedPaise: 27_000, takings: { byMethod: { cash: 27_000, upi: 0, card: 0 }, takenPaise: 27_000, refundedPaise: 0, keptPaise: 27_000 },
  billCount: 2, averageBillPaise: 13_550,
  dishes: Array.from({ length: 12 }, (_, index) => ({ key: `d${index}`, name: `Dish ${index}`, quantity: 1, paise: 2_500, sizes: [] })),
  hours: [{ hour: 13, billedPaise: 27_000, billCount: 2 }],
  places: [{ source: 'counter', billedPaise: 10_000 }, { source: null, billedPaise: 17_000 }],
};
const text = (report: SalesReport): string => renderToStaticMarkup(createElement(SalesView, { report })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('SalesView', () => {
  it('says a day with nothing had no sales, and shows no empty lists', () => {
    expect(text(nothing)).toContain('No sales on Tuesday 29 December.');
    expect(text(nothing)).not.toMatch(/What sells|busy|Download/);
  });

  it('shows a day with only money given back below zero, with how it was given back', () => {
    const page = text({ ...nothing, takings: { byMethod: { cash: -12_000, upi: 0, card: 0 }, takenPaise: 0, refundedPaise: 12_000, keptPaise: -12_000 } });
    expect(page).toContain('Kept −₹120');
    expect(page).toContain('Cash −₹120');
    expect(page).not.toMatch(/What sells|busy|No sales/);
  });

  it('writes out the sum, the busiest hour and the best known place, and never names what isn’t recorded as the most', () => {
    const page = text(sold);
    expect(page).toContain('Dishes sold ₹300 Discounts −₹30 Billed ₹270 Given back ₹0 Kept ₹270');
    expect(page).toContain('2 bills, ₹136 on average.');
    expect(page).toContain('Busiest from 1 to 2 pm: ₹270 from 2 bills.');
    expect(page).toContain('Most from Counter: ₹100.');
    expect(page).toContain('Show all 12 dishes');
    expect(page).toContain('They are not a tax report.');
  });
});
