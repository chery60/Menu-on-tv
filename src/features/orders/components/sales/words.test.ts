import { describe, expect, it } from 'vitest';
import type { SalesComparison } from '../../sales-report-contract';
import { comparisonText, dayNote, endingText, hourSpan, noSalesText, periodName, shortRupees } from './words';

const today = '2027-01-01';
const day = (from: string) => ({ by: 'day' as const, from, to: from, today, isUnfinished: from === today });
const week = (from: string, to: string) => ({ by: 'week' as const, from, to, today, isUnfinished: from <= today && to >= today });
const month = (from: string, to: string) => ({ by: 'month' as const, from, to, today, isUnfinished: from <= today && to >= today });
const compared = (more: Partial<Exclude<SalesComparison, { kind: 'none' }>>): SalesComparison => ({ kind: 'more', byPaise: 120_000, percent: 18, keptThenPaise: 1, from: '2026-12-25', to: '2026-12-25', isSoFar: true, ...more });

describe('periodName', () => {
  it('names the periods an owner has a word for, with the dates under it', () => {
    expect(periodName(day(today))).toEqual({ title: 'Today', detail: 'Friday 1 January' });
    expect(periodName(day('2026-12-31'))).toEqual({ title: 'Yesterday', detail: 'Thursday 31 December' });
    expect(periodName(week('2026-12-28', '2027-01-03'))).toEqual({ title: 'This week', detail: '28 December to 3 January' });
    expect(periodName(week('2026-12-21', '2026-12-27'))).toEqual({ title: 'Last week', detail: '21 to 27 December' });
    expect(periodName(month('2027-01-01', '2027-01-31'))).toEqual({ title: 'This month', detail: 'January 2027' });
    expect(periodName(month('2026-12-01', '2026-12-31'))).toEqual({ title: 'Last month', detail: 'December 2026' });
  });

  it('says the year of an older period only when it is another year', () => {
    expect(periodName(day('2026-12-22'))).toEqual({ title: 'Tuesday', detail: '22 December 2026' });
    expect(periodName({ ...day('2026-12-22'), today: '2026-12-31' })).toEqual({ title: 'Tuesday', detail: '22 December' });
    expect(periodName(week('2026-12-14', '2026-12-20'))).toEqual({ title: 'Week of 14 December', detail: '14 to 20 December 2026' });
    expect(periodName(month('2026-11-01', '2026-11-30'))).toEqual({ title: 'November 2026', detail: '1 to 30 November' });
  });
});

describe('comparisonText', () => {
  it('says how much more, than what, up to when', () => {
    expect(comparisonText({ by: 'day', isUnfinished: true, comparison: compared({}) })).toBe('₹1,200 more than last Friday by this time (18%).');
    expect(comparisonText({ by: 'week', isUnfinished: true, comparison: compared({ kind: 'less' }) })).toBe('₹1,200 less than last week by this time (18%).');
    expect(comparisonText({ by: 'month', isUnfinished: true, comparison: compared({ from: '2026-12-01' }) })).toBe('₹1,200 more than December by this date (18%).');
  });

  it('compares a month with all of a shorter one, and a finished period with the one before it', () => {
    expect(comparisonText({ by: 'month', isUnfinished: true, comparison: compared({ from: '2027-02-01', isSoFar: false }) })).toBe('₹1,200 more than all of February (18%).');
    expect(comparisonText({ by: 'day', isUnfinished: false, comparison: compared({ isSoFar: false }) })).toBe('₹1,200 more than the Friday before (18%).');
  });

  it('leaves out a percentage that means nothing, and says when there is nothing to compare with', () => {
    expect(comparisonText({ by: 'day', isUnfinished: true, comparison: compared({ percent: null }) })).toBe('₹1,200 more than last Friday by this time.');
    expect(comparisonText({ by: 'day', isUnfinished: true, comparison: compared({ percent: 0 }) })).toBe('₹1,200 more than last Friday by this time (less than 1%).');
    expect(comparisonText({ by: 'day', isUnfinished: true, comparison: compared({ kind: 'same', byPaise: 0, percent: 0 }) })).toBe('The same as last Friday by this time.');
    expect(comparisonText({ by: 'day', isUnfinished: true, comparison: { kind: 'none' } })).toBe('Not enough days yet to compare.');
  });
});

it('names an hour as the hour it covers', () => {
  expect([13, 11, 12, 23, 0, 3].map(hourSpan)).toEqual(['1 to 2 pm', '11 am to 12 pm', '12 to 1 pm', '11 pm to 12 am', '12 to 1 am', '3 to 4 am']);
});

it('fits any amount in five characters', () => {
  expect([0, 95_000, 99_950, 1_840_000, 9_994_000, 9_996_000, 12_345_600].map(shortRupees)).toEqual(['0', '950', '1k', '18.4k', '99.9k', '1L', '1.2L']);
});

it('says when nothing was sold', () => {
  expect(noSalesText(day('2026-12-29'))).toBe('No sales on Tuesday 29 December.');
  expect(noSalesText(day(today))).toBe('No sales yet today.');
  expect(noSalesText(month('2026-11-01', '2026-11-30'))).toBe('No sales in November 2026.');
});

it('notes money given back and late bills on a day, and nothing otherwise', () => {
  expect(dayNote({ refundedPaise: 10_000, lateBills: 2 })).toBe('₹100 given back, 2 bills reached us later');
  expect(dayNote({ refundedPaise: 0, lateBills: 0 })).toBeNull();
});

it('says why an order wasn’t made, also when it closed by itself', () => {
  expect(endingText({ state: 'cancelled', reason: 'Guest left', paid: false })).toBe('Cancelled: Guest left');
  expect(endingText({ state: 'closed', reason: 'It wasn’t paid for in time.', paid: false })).toBe('Closed: It wasn’t paid for in time.');
  expect(endingText({ state: 'closed', reason: null, paid: false })).toBe('Closed by itself after 6 hours: not finished and not paid.');
  expect(endingText({ state: 'closed', reason: null, paid: true })).toBe('Closed by itself after 6 hours: not marked finished.');
});
