import Link from 'next/link';
import type { SalesReport } from '../../sales-report-contract';
import { rupees } from '../guest/cart';
import { billsText, dateText, dayNote, salesHref, shortRupees } from './words';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Monday is 0. */
const weekday = (day: string): number => (new Date(day).getUTCDay() + 6) % 7;
const dateOf = (day: string): number => Number(day.slice(8));

/** A month as a calendar: each week is a row of seven columns, filled as high as the day was good. */
export function MonthDays({ days, from, to, topDay }: Pick<SalesReport, 'days' | 'from' | 'to'> & { readonly topDay: string | null }) {
  const most = Math.max(0, ...days.map((day) => day.billedPaise));
  // What is still to come has only its date.
  const ahead = Array.from({ length: dateOf(to) - days.length }, (_, index) => days.length + index + 1);
  const before = weekday(from);
  const after = 6 - weekday(to);
  const blanks = (count: number, name: string) => Array.from({ length: count }, (_, index) => <li key={`${name}-${index}`} aria-hidden="true" className="bg-page" />);
  return (
    // Edge to edge in its card, so a day is at least 44px wide on a 360px phone.
    <div className="-mx-5 border-y border-hairline sm:mx-0 sm:border-x">
      <div aria-hidden="true" className="grid grid-cols-7 border-b border-hairline font-brand-mono text-[0.72rem] text-night-dim">
        {WEEKDAYS.map((name) => (
          <span key={name} className="px-1.5 py-1.5 sm:px-2">
            {name}
          </span>
        ))}
      </div>
      <ol className="grid grid-cols-7 gap-px bg-hairline">
        {blanks(before, 'before')}
        {days.map((day) => {
          const note = dayNote(day);
          return (
            <li key={day.day} className="flex bg-page">
              <Link href={salesHref('day', day.day)} className="relative isolate flex min-h-16 w-full flex-col justify-between px-1.5 py-1 hover:outline-2 hover:-outline-offset-2 hover:outline-night focus-visible:z-10 sm:px-2">
                <span aria-hidden="true" className={`absolute inset-x-0 bottom-0 -z-10 bg-telly-soft ${day.day === topDay ? 'border-t-[3px] border-chilli' : ''}`} style={{ height: most > 0 ? `${(day.billedPaise / most) * 100}%` : 0 }} />
                <span aria-hidden="true" className="text-[0.8rem]">
                  {dateOf(day.day)}
                </span>
                <span aria-hidden="true" className="tabular text-[0.8rem] font-semibold">
                  <span className="sm:hidden lg:inline">{shortRupees(day.billedPaise)}</span>
                  <span className="hidden sm:inline lg:hidden">{rupees(day.billedPaise)}</span>
                </span>
                <span className="sr-only">
                  {dateText(day.day)}: {rupees(day.billedPaise)} from {billsText(day.billCount)}
                  {note ? `, ${note}` : ''}
                </span>
              </Link>
            </li>
          );
        })}
        {ahead.map((date) => (
          <li key={date} aria-hidden="true" className="min-h-16 bg-page px-1.5 py-1 text-[0.8rem] text-night-dim sm:px-2">
            {date}
          </li>
        ))}
        {blanks(after, 'after')}
      </ol>
    </div>
  );
}
