import type { OrderSource } from '../../bill';
import type { AskedPeriod, SalesReport } from '../../sales-report-contract';
import { rupees } from '../guest/cart';

/** What Sales and Past orders say about days, hours and amounts. Days are YYYY-MM-DD, so they are read and written in UTC. */

const formatter = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...options });
  return (day: string): string => format.format(new Date(day)).replace(/,/g, '');
};
/** "Tuesday 29 December" */
export const dateText = formatter({ weekday: 'long', day: 'numeric', month: 'long' });
/** "Tuesday 29 Dec", for a phone's list. */
export const listDate = formatter({ weekday: 'long', day: 'numeric', month: 'short' });
/** "Tue 29": the month is in the period's name. */
export const shortDate = formatter({ weekday: 'short', day: 'numeric' });
const weekdayText = formatter({ weekday: 'long' });
const dayMonth = formatter({ day: 'numeric', month: 'long' });
const monthYear = formatter({ month: 'long', year: 'numeric' });
const monthText = formatter({ month: 'long' });
const yearOf = (day: string): string => day.slice(0, 4);

const DAY_MS = 24 * 60 * 60_000;
const dayBefore = (day: string): string => new Date(Date.parse(day) - DAY_MS).toISOString().slice(0, 10);

/** "14 to 20 December", "28 December to 3 January". */
const spanText = (from: string, to: string): string => `${from.slice(0, 7) === to.slice(0, 7) ? Number(from.slice(8)) : dayMonth(from)} to ${dayMonth(to)}`;

type Period = Pick<AskedPeriod, 'by' | 'from' | 'to' | 'today' | 'isUnfinished'>;
/** The one right before the one with today in it. */
const isLast = ({ by, to, today, isUnfinished }: Period): boolean => {
  if (isUnfinished) return false;
  if (by === 'day') return to === dayBefore(today);
  if (by === 'month') return to === dayBefore(`${today.slice(0, 7)}-01`);
  return Date.parse(today) - Date.parse(to) <= 7 * DAY_MS;
};

/** The period's name, and its dates under it. */
export function periodName(period: Period): { readonly title: string; readonly detail: string } {
  const { by, from, to, today, isUnfinished } = period;
  const last = isLast(period);
  const year = yearOf(to) === yearOf(today) ? '' : ` ${yearOf(to)}`;
  if (by === 'day') return { title: isUnfinished ? 'Today' : last ? 'Yesterday' : weekdayText(from), detail: isUnfinished || last ? dateText(from) : `${dayMonth(from)}${year}` };
  if (by === 'week') return { title: isUnfinished ? 'This week' : last ? 'Last week' : `Week of ${dayMonth(from)}`, detail: `${spanText(from, to)}${isUnfinished || last ? '' : year}` };
  return { title: isUnfinished ? 'This month' : last ? 'Last month' : monthYear(from), detail: isUnfinished || last ? monthYear(from) : spanText(from, to) };
}

/** What this period is compared with. */
function beforeName({ by, isUnfinished }: Pick<SalesReport, 'by' | 'isUnfinished'>, { from, isSoFar }: { readonly from: string; readonly isSoFar: boolean }): string {
  if (by === 'day') return isUnfinished ? `last ${weekdayText(from)}${isSoFar ? ' by this time' : ''}` : `the ${weekdayText(from)} before`;
  if (by === 'week') return isUnfinished ? `last week${isSoFar ? ' by this time' : ''}` : 'the week before';
  return isUnfinished && !isSoFar ? `all of ${monthText(from)}` : `${monthText(from)}${isSoFar ? ' by this date' : ''}`;
}

/** "₹1,200 more than last Friday by this time (18%)." */
export function comparisonText(report: Pick<SalesReport, 'by' | 'isUnfinished' | 'comparison'>): string {
  const { comparison } = report;
  if (comparison.kind === 'none') return 'Not enough days yet to compare.';
  const before = beforeName(report, comparison);
  if (comparison.kind === 'same') return `The same as ${before}.`;
  const percent = comparison.percent === null ? '' : comparison.percent === 0 ? ' (less than 1%)' : ` (${comparison.percent}%)`;
  return `${rupees(comparison.byPaise)} ${comparison.kind} than ${before}${percent}.`;
}

/** "No sales on Tuesday 29 December." */
export function noSalesText({ by, from, isUnfinished }: Period): string {
  if (isUnfinished) return by === 'day' ? 'No sales yet today.' : `No sales yet this ${by}.`;
  if (by === 'day') return `No sales on ${dateText(from)}.`;
  return by === 'week' ? `No sales in the week of ${dayMonth(from)}.` : `No sales in ${monthYear(from)}.`;
}

const half = (hour: number): string => (hour % 24 < 12 ? 'am' : 'pm');
const clock = (hour: number): number => hour % 12 || 12;
/** 13 is "1 pm". */
export const hourText = (hour: number): string => `${clock(hour)} ${half(hour)}`;
/** 13 is "1 to 2 pm", and 11 is "11 am to 12 pm". */
export const hourSpan = (hour: number): string => (half(hour) === half(hour + 1) ? `${clock(hour)} to ${hourText(hour + 1)}` : `${hourText(hour)} to ${hourText(hour + 1)}`);

/** For a calendar's cell, which has room for five characters: "950", "18.4k", "1.2L". */
export function shortRupees(paise: number): string {
  const amount = Math.round(paise / 100);
  if (amount < 1000) return String(amount);
  const thousands = Math.round(amount / 100) / 10;
  return thousands < 100 ? `${thousands}k` : `${Math.round(amount / 10_000) / 10}L`;
}

const PLACE_NAMES: Readonly<Record<OrderSource, string>> = { table: 'Table QR', reception: 'Reception QR', kiosk: 'Kiosk', counter: 'Counter' };
export const NOT_RECORDED = 'Not recorded';
export const placeName = (source: OrderSource | null): string => (source ? PLACE_NAMES[source] : NOT_RECORDED);

export const soldText = (quantity: number): string => `${quantity.toLocaleString('en-IN')} sold`;
export const billsText = (count: number): string => `${count.toLocaleString('en-IN')} ${count === 1 ? 'bill' : 'bills'}`;

/** What else to know about one day in a week's list. Null when there is nothing. */
export function dayNote({ refundedPaise, lateBills }: { readonly refundedPaise: number; readonly lateBills: number }): string | null {
  const parts = [refundedPaise > 0 ? `${rupees(refundedPaise)} given back` : '', lateBills > 0 ? `${billsText(lateBills)} reached us later` : ''].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

/** The address of a period, which the page and its file share. */
export const salesHref = (by: AskedPeriod['by'], on: string, page = '/studio/sales'): string => `${page}?by=${by}&on=${on}`;

/** Why an order isn't among the completed ones. One that closed without a reason was left open for six hours. */
export function endingText({ state, reason, paid }: { readonly state: 'cancelled' | 'closed'; readonly reason: string | null; readonly paid: boolean }): string {
  if (reason) return `${state === 'cancelled' ? 'Cancelled' : 'Closed'}: ${reason}`;
  if (state === 'cancelled') return 'Cancelled';
  // Paid ones are completed now; those closed before that stay in the list for their 30 days.
  return `Closed by itself after 6 hours: not ${paid ? 'marked finished' : 'finished and not paid'}.`;
}
