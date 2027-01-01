import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { card, heading, textLink } from '@/components/owner/ui';
import type { PastDay, PastDayOrders, PastDays, PastOrder } from '../../past-orders-contract';
import { byText, orderDone } from '../billing/who-words';
import { plural, rupees } from '../guest/cart';
import { StepArrow } from './period-bar';
import { dateText, endingText, listDate, placeName } from './words';

/** Why this isn't what Sales says. */
const WHY_DIFFERENT = 'Before discounts, and with orders nobody paid for.';
const pastHref = (day: string, today: string): string => (day === today ? '/studio/orders' : `/studio/orders/past?on=${day}`);

function SeeSales({ href }: { readonly href: string }) {
  return (
    <p className="mt-1 text-night-soft">
      {WHY_DIFFERENT} For money taken, see{' '}
      <Link href={href} className={`${textLink} relative after:absolute after:-inset-x-2 after:-inset-y-3`}>
        Sales
      </Link>
      .
    </p>
  );
}

const countText = ({ completedCount, notMadeCount }: PastDay): string => [completedCount > 0 || notMadeCount === 0 ? `${completedCount} completed` : '', notMadeCount > 0 ? `${notMadeCount} not made` : ''].filter(Boolean).join(', ');

function DayRow({ day, today }: { readonly day: PastDay; readonly today: string }) {
  const isToday = day.day === today;
  const name = isToday ? 'Today' : listDate(day.day);
  if (!isToday && day.completedCount === 0 && day.notMadeCount === 0) {
    return (
      <li className="flex min-h-12 items-center justify-between gap-4 py-2 text-night-soft">
        <span>{name}</span>
        <span className="text-sm">No orders</span>
      </li>
    );
  }
  return (
    <li>
      <Link href={pastHref(day.day, today)} className="flex min-h-16 items-center gap-4 py-2 hover:bg-telly-soft">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{name}</span>
          <span className="block text-sm text-night-soft">{countText(day)}</span>
        </span>
        <span className="tabular shrink-0 font-semibold">{rupees(day.completedPaise)}</span>
        <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
      </Link>
    </li>
  );
}

/** The last 30 days, newest first. */
export function PastDaysView({ past: { days, today } }: { readonly past: PastDays }) {
  return (
    <section aria-labelledby="days-title" className={card}>
      <h2 id="days-title" className={heading}>
        Completed orders, day by day.
      </h2>
      <SeeSales href="/studio/sales?by=month" />
      <ul className="mt-4 divide-y divide-hairline border-t border-hairline">
        {days.map((day) => (
          <DayRow key={day.day} day={day} today={today} />
        ))}
      </ul>
      <p className="mt-4 text-sm text-night-soft">Orders are kept for 30 days. Bills and sales are kept for good.</p>
    </section>
  );
}

/** A paid one opens its bill, as a row on Bills does. */
function OrderItem({ order, time }: { readonly order: PastOrder; readonly time: Intl.DateTimeFormat }) {
  const { who, number, ref, table, source, service, placedAt, state, reason, totalPaise, paid, billId, dishes } = order;
  const isMade = state === 'completed';
  const facts = [time.format(new Date(placedAt)), table && source === 'table' ? null : placeName(source), ref ? `slip ${ref}` : null, isMade && paid ? 'paid' : null].filter(Boolean).join(', ');
  const ending = isMade ? (paid ? null : 'Not paid') : endingText({ state, reason, paid });
  // Only what was recorded: "Not recorded" on every older order would say nothing, and the line above tells what the clock did.
  const done = who ? orderDone(who).filter(({ by }) => by !== byText(null) && by !== byText({ kind: 'clock' })) : [];
  const row = (
    <>
      <span className="tabular w-12 shrink-0 font-display text-[1.5rem] leading-none">
        <span className="sr-only">Order </span>
        {number}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex justify-between gap-4 font-semibold">
          <span className="min-w-0 break-words">{table ?? (service === 'takeaway' ? 'Takeaway' : 'Eat in')}</span>
          {isMade ? <span className="tabular shrink-0">{rupees(totalPaise)}</span> : null}
        </span>
        <span className="block text-sm text-night-soft">{facts}</span>
        {/* A line each: a dish's own name can have a comma in it. */}
        <span className="mt-1 block">
          {dishes.map(({ text, unavailable }, index) => (
            <span key={index} className={`block break-words ${unavailable ? 'text-night-soft' : ''}`}>
              {text}
              {unavailable ? ' (ran out)' : ''}
            </span>
          ))}
        </span>
        {ending ? <span className="mt-1 block text-sm font-semibold break-words">{ending}</span> : null}
        {done.length > 0 ? <span className="mt-1 block text-sm break-words text-night-soft">{done.map(({ what, by }) => `${what}: ${by}`).join('. ')}.</span> : null}
      </span>
      {billId ? <ArrowRight className="size-4 shrink-0 self-center" aria-hidden="true" /> : <span className="w-4 shrink-0" />}
      {billId ? <span className="sr-only">Open the bill</span> : null}
    </>
  );
  const shape = 'flex h-full items-baseline gap-3 py-3';
  return (
    <li>
      {billId ? (
        <Link href={`/studio/bills/${billId}`} className={`${shape} hover:bg-telly-soft`}>
          {row}
        </Link>
      ) : (
        <div className={shape}>{row}</div>
      )}
    </li>
  );
}

function Orders({ id, title, orders, time }: { readonly id: string; readonly title: string; readonly orders: readonly PastOrder[]; readonly time: Intl.DateTimeFormat }) {
  if (orders.length === 0) return null;
  return (
    <section aria-labelledby={id} className={card}>
      <h2 id={id} className={heading}>
        {title}
      </h2>
      <ul className="mt-3 divide-y divide-hairline border-t border-hairline">
        {orders.map((order) => (
          <OrderItem key={order.orderId} order={order} time={time} />
        ))}
      </ul>
    </section>
  );
}

/** One day's orders, to look one up. Nothing can be changed here. */
export function PastDayView({ past }: { readonly past: PastDayOrders }) {
  const { day, today, timeZone, previous, next, orders, completedPaise } = past;
  const time = new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit' });
  const isMade = (order: PastOrder): boolean => order.state === 'completed';
  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex items-center justify-between border border-hairline bg-page py-1.5">
        <StepArrow back href={previous ? pastHref(previous, today) : null} label="The day before" />
        <h2 className="min-w-0 text-center font-semibold">{day === today ? 'Today' : dateText(day)}</h2>
        <StepArrow href={next ? pastHref(next, today) : null} label="The day after" />
      </div>
      <section aria-labelledby="total-title" className={card}>
        <h2 id="total-title" className={heading}>
          Completed orders, {rupees(completedPaise)}.
        </h2>
        <SeeSales href={`/studio/sales?by=day&on=${day}`} />
      </section>
      {orders.length === 0 ? <p className={`${card} text-night-soft`}>No orders that day.</p> : null}
      <Orders id="made-title" title={plural(past.completedCount, 'order.', 'orders.')} orders={orders.filter(isMade)} time={time} />
      <Orders id="not-made-title" title="Not made." orders={orders.filter((order) => !isMade(order))} time={time} />
    </div>
  );
}
