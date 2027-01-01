import { ArrowRight, Download } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { card, heading, kicker, quiet, textLink } from '@/components/owner/ui';
import { METHOD_NAMES, PAY_METHODS } from '../../bill';
import type { DishSales, SalesReport } from '../../sales-report-contract';
import { rupees } from '../guest/cart';
import { LineBars, NamedBars, type BarRow } from './bar-rows';
import { MonthDays } from './month-days';
import { billsText, comparisonText, dateText, dayNote, hourSpan, hourText, noSalesText, NOT_RECORDED, placeName, salesHref, shortDate, soldText } from './words';

/** How many dishes show before "Show all". */
const TOP_DISHES = 10;
const NOT_RECORDED_NOTE = `${NOT_RECORDED}: bills made before this update don’t say.`;

/** The row with the most money, or none when every row has the same nothing. */
const best = <Row,>(rows: readonly Row[], paiseOf: (row: Row) => number): Row | null => rows.reduce<Row | null>((top, row) => (paiseOf(row) > (top ? paiseOf(top) : 0) ? row : top), null);

function Section({ id, title, says, children }: { readonly id: string; readonly title: string; readonly says?: ReactNode; readonly children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={`${card} min-w-0`}>
      <h2 id={id} className={heading}>
        {title}
      </h2>
      {says ? <p className="mt-1 break-words text-pretty text-night-soft">{says}</p> : null}
      {children}
    </section>
  );
}

const part = 'mt-6 border-t border-hairline pt-5 font-semibold';

/** The money kept, and the sum behind it as a paper bill has it. */
function HowWeDid({ report }: { readonly report: SalesReport }) {
  const { takings, billCount, averageBillPaise, lateBills } = report;
  const sum = [
    { name: 'Dishes sold', text: rupees(report.dishesPaise) },
    { name: 'Discounts', text: report.discountPaise > 0 ? rupees(-report.discountPaise) : rupees(0) },
    { name: 'Billed', text: rupees(report.billedPaise), total: true },
    { name: 'Given back', text: takings.refundedPaise > 0 ? rupees(-takings.refundedPaise) : rupees(0) },
    { name: 'Kept', text: rupees(takings.keptPaise), total: true },
  ];
  return (
    <section aria-labelledby="kept-title" className={`${card} grid gap-6 md:grid-cols-2 md:gap-10`}>
      <div>
        <h2 id="kept-title">
          <span className={`${kicker} block`}>{report.isUnfinished ? 'Kept so far' : 'Kept'}</span>
          <span className="mt-2 block font-display text-[clamp(2.7rem,14vw,4.4rem)] leading-none">{rupees(takings.keptPaise)}</span>
        </h2>
        <p className="mt-4 text-lg leading-snug font-semibold text-pretty">{comparisonText(report)}</p>
        <p className="mt-1 text-night-soft">{averageBillPaise === null ? 'No bills, only money given back.' : `${billsText(billCount)}, ${rupees(Math.round(averageBillPaise / 100) * 100)} on average.`}</p>
        {lateBills > 0 ? <p className="mt-3">{billsText(lateBills)} reached us later, after a payment without internet.</p> : null}
      </div>
      <dl className="self-end">
        {sum.map(({ name, text, total }) => (
          <div key={name} className={`flex items-baseline justify-between gap-4 py-1.5 ${total ? 'mb-2 border-t border-night font-semibold last:mb-0' : ''}`}>
            <dt>{name}</dt>
            <dd className="tabular">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const dishRow = ({ key, name, quantity, paise, sizes }: DishSales): BarRow => ({
  key,
  name,
  paise,
  note: soldText(quantity),
  more:
    sizes.length > 0 ? (
      <ul className="mt-1 text-sm text-night-soft">
        {sizes.map(({ size, quantity: count, paise: amount }) => (
          <li key={size} className="flex justify-between gap-4 py-0.5">
            <span className="min-w-0 break-words">
              {size || 'No size'}, {soldText(count)}
            </span>
            <span className="tabular shrink-0">{rupees(amount)}</span>
          </li>
        ))}
      </ul>
    ) : null,
});

function WhatSells({ report: { dishes, categories, takings } }: { readonly report: SalesReport }) {
  const [top] = dishes;
  if (!top) return null;
  const rows = dishes.map(dishRow);
  const rest = rows.slice(TOP_DISHES);
  return (
    <Section id="sells-title" title="What sells." says={`${top.name} brought in the most: ${rupees(top.paise)} from ${soldText(top.quantity)}.`}>
      <div className="mt-3">
        <NamedBars rows={rows.slice(0, TOP_DISHES)} topKey={top.key} />
        {rest.length > 0 ? (
          <details className="group border-t border-hairline">
            <summary className={`${quiet} mt-3 h-12! w-full cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
              <span className="group-open:hidden">Show all {rows.length} dishes</span>
              <span className="hidden group-open:inline">Show only the first {TOP_DISHES}</span>
            </summary>
            <div className="mt-1">
              <NamedBars rows={rest} of={top.paise} />
            </div>
          </details>
        ) : null}
      </div>
      <h3 className={part}>By category</h3>
      <NamedBars rows={categories.map(({ key, name, quantity, paise }) => ({ key, name: name ?? NOT_RECORDED, paise, note: soldText(quantity) }))} />
      <p className="mt-3 text-sm text-night-soft">
        Before discounts.{categories.some((category) => category.name === null) ? ` ${NOT_RECORDED_NOTE}` : ''}
        {takings.refundedPaise > 0 ? ' Money given back isn’t taken off here, because a refund doesn’t say which dish.' : ''}
      </p>
    </Section>
  );
}

function WhenBusy({ report: { by, from, to, days, hours } }: { readonly report: SalesReport }) {
  const busiest = best(hours, (hour) => hour.billedPaise);
  const bestDay = best(days, (day) => day.billedPaise);
  return (
    <Section id="busy-title" title="When you’re busy." says={busiest ? `Busiest from ${hourSpan(busiest.hour)}: ${rupees(busiest.billedPaise)} from ${billsText(busiest.billCount)}.` : undefined}>
      {by === 'day' ? null : (
        <>
          <h3 className={part}>By day</h3>
          {bestDay ? (
            <p className="mb-3 text-night-soft">
              Best on {dateText(bestDay.day)}: {rupees(bestDay.billedPaise)}. Choose a day to open it.
            </p>
          ) : null}
          {by === 'month' ? (
            <MonthDays days={days} from={from} to={to} topDay={bestDay?.day ?? null} />
          ) : (
            <LineBars
              topKey={bestDay?.day}
              rows={days.map((day) => ({ key: day.day, name: shortDate(day.day), paise: day.billedPaise, note: billsText(day.billCount), href: salesHref('day', day.day), more: dayNote(day) }))}
            />
          )}
          <h3 className={part}>By hour</h3>
        </>
      )}
      <div className={by === 'day' ? 'mt-3' : 'mt-1'}>
        <LineBars rows={hours.map(({ hour, billedPaise, billCount }) => ({ key: String(hour), name: hourText(hour), paise: billedPaise, note: billsText(billCount) }))} topKey={busiest ? String(busiest.hour) : undefined} />
      </div>
      <p className="mt-3 text-sm text-night-soft">By when guests paid, after discounts.</p>
    </Section>
  );
}

function WhereOrdered({ places }: { readonly places: SalesReport['places'] }) {
  const top = places.find((place) => place.source !== null);
  const hasUnrecorded = places.some((place) => place.source === null);
  const billed = places.reduce((sum, place) => sum + place.billedPaise, 0);
  const share = (paise: number): string => `${billed > 0 ? Math.round((paise / billed) * 100) : 0}%`;
  return (
    <Section id="where-title" title="Where it was ordered." says={top ? `Most from ${placeName(top.source)}: ${rupees(top.billedPaise)}.` : undefined}>
      <div className="mt-2">
        <NamedBars rows={places.map(({ source, billedPaise }) => ({ key: source ?? 'none', name: placeName(source), paise: billedPaise, note: share(billedPaise) }))} topKey={top?.source ?? undefined} />
      </div>
      <p className="mt-3 text-sm text-night-soft">After discounts.{hasUnrecorded ? ` ${NOT_RECORDED_NOTE}` : ''}</p>
    </Section>
  );
}

function HowPaid({ report: { by, from, takings } }: { readonly report: SalesReport }) {
  return (
    <Section id="paid-title" title="How you were paid.">
      <dl className="mt-3 divide-y divide-hairline border-b border-hairline">
        {PAY_METHODS.map((method) => (
          <div key={method} className="flex items-baseline justify-between gap-4 py-2.5">
            <dt>{METHOD_NAMES[method]}</dt>
            <dd className="tabular text-lg font-semibold">{rupees(takings.byMethod[method])}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm text-night-soft">After refunds. We don’t check payments with your bank.</p>
      {by === 'day' ? (
        <Link href={`/studio/bills?day=${from}`} className={`${textLink} mt-1 inline-flex min-h-11 items-center gap-2`}>
          See this day’s bills
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      ) : null}
    </Section>
  );
}

/** One day's, week's or month's sales: the answer first in words and one big figure, then what is behind it (MT-117). */
export function SalesView({ report }: { readonly report: SalesReport }) {
  const { billCount, takings, by, on, isUnfinished } = report;
  if (billCount === 0 && takings.refundedPaise === 0) {
    return (
      <section className={card}>
        <h2 className={heading}>{noSalesText(report)}</h2>
        <p className="mt-2 text-night-soft">A sale counts here once you take its payment.</p>
        {isUnfinished ? (
          <div className="mt-2 flex flex-wrap gap-x-6">
            {/* Opened before the first sale of the day or month: what is worth seeing is the one before. */}
            <Link href={salesHref(by, report.previous)} className={`${textLink} inline-flex min-h-11 items-center`}>
              See {by === 'day' ? 'yesterday' : `last ${by}`}
            </Link>
            <Link href="/studio/orders/new" className={`${textLink} inline-flex min-h-11 items-center`}>
              Take an order
            </Link>
          </div>
        ) : null}
      </section>
    );
  }
  return (
    <>
      <HowWeDid report={report} />
      {/* On a computer the left column has what sells, then how it was paid; the order in the page stays the phone's. */}
      <div className="grid items-start gap-6 sm:gap-8 lg:grid-cols-2 lg:grid-rows-[auto_1fr]">
        <WhatSells report={report} />
        {billCount > 0 ? (
          <div className="grid gap-6 sm:gap-8 lg:col-start-2 lg:row-span-2">
            <WhenBusy report={report} />
            <WhereOrdered places={report.places} />
          </div>
        ) : null}
        <HowPaid report={report} />
      </div>
      <div className="flex flex-col gap-4 border-t border-hairline pt-6 md:flex-row md:items-center md:justify-between md:gap-10">
        <p className="max-w-prose text-sm text-night-soft">These are your own numbers, from the payments you and your staff recorded. They are not a tax report.</p>
        <div className="shrink-0">
          <a href={salesHref(by, on, '/studio/sales/file')} download className={`${quiet} h-12! w-full md:w-auto`}>
            <Download className="size-4" aria-hidden="true" />
            Download this {by}
          </a>
          <p className="mt-2 text-sm text-night-soft">A spreadsheet with a row for each bill and refund.</p>
        </div>
      </div>
    </>
  );
}
