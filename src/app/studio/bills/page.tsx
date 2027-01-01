import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { card, field, heading, hint, label, primary, quiet, textLink } from '@/components/owner/ui';
import { may } from '@/features/accounts/permissions';
import { requirePermission } from '@/features/accounts/session';
import { METHOD_NAMES, PAY_METHODS } from '@/features/orders/bill';
import { billsFor } from '@/features/orders/billing';
import { rupees } from '@/features/orders/components/guest/cart';
import { soldOfflineText } from '@/features/orders/components/sold-offline';
import { PrinterSetup } from '@/features/orders/components/printing/printer-setup';

export const metadata: Metadata = {
  title: 'Bills',
  robots: { index: false, follow: false },
};

async function BillsContent({ searchParams }: PageProps<'/studio/bills'>) {
  const { day: asked } = await searchParams;
  const access = await requirePermission('/studio/bills', 'bills.see');
  const { restaurant, role } = access;
  const { day, today, takings, bills: rows } = await billsFor(access, typeof asked === 'string' ? asked : null, new Date());
  const name = day === today ? 'Today' : new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(day));
  const { timeZone } = restaurant.outlets[0];
  const bills = rows.map((bill) => ({ ...bill, note: soldOfflineText({ ...bill, soldAt: bill.createdAt }, timeZone) }));
  const time = new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit' });
  const shifts = may(role, 'shifts.run') ? (
    <Link href="/studio/bills/shifts" className={`${textLink} flex min-h-11 w-fit items-center gap-2`}>
      Start or end a shift
      <ArrowRight className="size-4" aria-hidden="true" />
    </Link>
  ) : null;
  return (
    <div className="space-y-6 sm:space-y-8">
      {may(role, 'bills.past') ? (
        <form className="flex max-w-sm items-end gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor="bills-day" className={label}>
              Day
            </label>
            <input key={day} id="bills-day" type="date" name="day" defaultValue={day} max={today} required className={field} />
          </div>
          <button type="submit" className={`${quiet} h-12`}>
            Show
          </button>
        </form>
      ) : null}
      {takings ? (
        <section aria-labelledby="takings-title" className={card}>
          <h2 id="takings-title" className={heading}>
            {name}, {rupees(takings.keptPaise)}.
          </h2>
          <p className="mt-1 text-night-soft">
            {takings.refundedPaise > 0 ? `${rupees(takings.takenPaise)} taken, ${rupees(takings.refundedPaise)} given back. ` : takings.takenPaise === 0 ? 'Nothing taken yet. ' : ''}A day runs until 4 am.
          </p>
          <dl className="mt-4 grid grid-cols-3 border-y border-hairline">
            {PAY_METHODS.map((method) => (
              <div key={method} className="border-l border-hairline px-3 py-3 first:border-l-0 first:pl-0">
                <dt className={label}>{METHOD_NAMES[method]}</dt>
                <dd className="tabular mt-1 text-lg font-bold">{rupees(takings.byMethod[method])}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-night-soft">What you and your staff recorded, after refunds. We don’t check payments with your bank.</p>
          {may(role, 'sales.see') ? (
            <Link href={`/studio/sales?by=day&on=${day}`} className={`${textLink} mt-1 inline-flex min-h-11 items-center gap-2`}>
              See sales for this day
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          ) : null}
          {shifts}
        </section>
      ) : (
        shifts
      )}
      <section aria-labelledby="bills-title" className={card}>
        <h2 id="bills-title" className={heading}>
          {bills.length === 1 ? '1 bill.' : `${bills.length} bills.`}
        </h2>
        {bills.length === 0 ? <p className="mt-2 text-night-soft">A bill is made each time you take a payment.</p> : null}
        <ul className="mt-3 divide-y divide-hairline">
          {bills.map((bill) => (
            <li key={bill.billId}>
              <Link href={`/studio/bills/${bill.billId}`} className="flex min-h-16 items-center gap-4 py-2 hover:bg-mist">
                <span className="tabular w-12 shrink-0 font-display text-[1.5rem] leading-none">{bill.number}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold break-words">
                    {bill.table ?? 'Takeaway'}, {bill.orderNumbers.length === 1 ? 'order' : 'orders'} {bill.orderNumbers.join(', ')}
                  </span>
                  <span className="block text-sm text-night-soft">
                    {time.format(new Date(bill.createdAt))}
                    {bill.methods.length > 0 ? `, ${bill.methods.map((method) => METHOD_NAMES[method]).join(' and ')}` : ''}
                    {bill.refundedPaise > 0 ? `, ${rupees(bill.refundedPaise)} given back` : ''}
                    {bill.slip ? `, slip ${bill.slip}` : ''}
                  </span>
                  {bill.note ? <span className="mt-0.5 block text-sm">{bill.note}</span> : null}
                </span>
                <span className="tabular shrink-0 font-semibold">{rupees(bill.totalPaise)}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section id="printer" aria-labelledby="printer-title" className={`${card} scroll-mt-6`}>
        <h2 id="printer-title" className={heading}>
          Receipt printer.
        </h2>
        <PrinterSetup buttons={{ primary, quiet: `${quiet} h-12`, on: 'bg-night! text-mist!', note: hint }} />
      </section>
    </div>
  );
}

/** One ordering day's bills, and what was taken for those who may see it. */
export default function BillsPage(props: PageProps<'/studio/bills'>) {
  return (
    <OwnerFrame current="orders">
      <Link href="/studio/orders" className={`${textLink} inline-flex min-h-11 items-center gap-2`}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        Orders
      </Link>
      <h1 className="mt-1 mb-6 font-display text-[clamp(2rem,6vw,3.4rem)] leading-[0.95]">Bills.</h1>
      <Suspense fallback={<div className="h-96 animate-pulse bg-page" aria-label="Loading" />}>
        <BillsContent {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
