import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { card, heading, label } from '@/components/owner/ui';
import { rupees } from '@/features/orders/components/guest/cart';
import type { PassedOverPage, ShiftResult } from '../contract';
import { differenceText } from './shift-sum';
import { SumList } from './sum-list';
import { lateText, passedOverText, type MoneyWords, type PassedOverWords, type RecordWords, type ShiftWords } from './words';

interface Amount {
  readonly name: string;
  readonly paise: number;
  readonly says?: string | null;
}

/** Two people can have one name, so a row is known by its place. */
const Amounts = ({ rows }: { readonly rows: readonly Amount[] }) => (
  <dl className="mt-3 divide-y divide-hairline">
    {rows.map(({ name, paise, says }, index) => (
      <div key={index} className="flex justify-between gap-4 py-2">
        <dt className="min-w-0 break-words">
          {name}
          {says ? <span className="block text-sm text-night-soft">{says}</span> : null}
        </dt>
        <dd className="tabular shrink-0 font-semibold">{rupees(paise)}</dd>
      </div>
    ))}
  </dl>
);

function MoneyRow({ what, says, billId }: MoneyWords) {
  const words = (
    <span className="min-w-0 flex-1">
      <span className="block break-words">{what}</span>
      <span className="block text-sm break-words text-night-soft">{says}</span>
    </span>
  );
  if (!billId) return <div className="py-2.5">{words}</div>;
  return (
    <Link href={`/studio/bills/${billId}`} className="flex min-h-14 items-center gap-4 py-2.5 hover:bg-mist">
      {words}
      <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
    </Link>
  );
}

/** The cash by person, what wasn't cash, and what was given away. */
function Record({ record }: { readonly record: RecordWords }) {
  return (
    <div className="grid gap-6">
      <section aria-labelledby="cash-by-title" className={card}>
        <h2 id="cash-by-title" className={heading}>
          Cash, by person.
        </h2>
        {record.cashBy.length === 0 ? <p className="mt-2 text-night-soft">No cash was taken in this shift.</p> : <Amounts rows={record.cashBy} />}
        <h3 className={`${label} mt-5`}>Not in the drawer</h3>
        <Amounts
          rows={[
            { name: 'UPI', paise: record.upiPaise },
            { name: 'Card', paise: record.cardPaise },
          ]}
        />
      </section>
      <section aria-labelledby="events-title" className={card}>
        <h2 id="events-title" className={heading}>
          Discounts, money back and cancellations.
        </h2>
        {record.events.length === 0 ? (
          <p className="mt-2 text-night-soft">None in this shift.</p>
        ) : (
          <ul className="mt-3 divide-y divide-hairline">
            {record.events.map((event, index) => (
              <li key={index}>
                <MoneyRow {...event} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** One shift that was counted: what it came to for whoever ran it, and for owners and managers the cash by person and what was given away too (MT-118). */
export function ShiftView({ result, counts, record }: { readonly result: ShiftResult } & Pick<ShiftWords, 'counts' | 'record'>) {
  const { staysPaise, latePaise } = result;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section aria-labelledby="count-title" className={card}>
        <h2 id="count-title" className="tabular font-display text-[clamp(2.4rem,10vw,3.4rem)] leading-none">
          {differenceText(result, rupees)}
        </h2>
        <div className="mt-3 space-y-2">
          {counts.map(({ says, why }, index) => (
            <div key={index}>
              <p className="break-words">{says}</p>
              {why ? (
                <blockquote className="mt-2 mb-4 border-l-4 border-night pl-3">
                  <p className={label}>Why, in their words</p>
                  <p className="mt-0.5 break-words">{why}</p>
                </blockquote>
              ) : null}
            </div>
          ))}
        </div>
        <SumList sum={result} needsLook={result.needsLook} />
        <p className="mt-4 text-night-soft">{staysPaise === null ? 'Nobody said what stayed in the drawer.' : `${rupees(staysPaise)} stayed in the drawer.`}</p>
        {latePaise === 0 ? null : <p className="mt-2 font-semibold">{lateText(latePaise)}. It isn’t in this count.</p>}
      </section>
      {record ? <Record record={record} /> : null}
    </div>
  );
}

/** One that nobody counted, for owners and managers: what should have been there beside what the next shift found. Facts, so nothing is called short. */
export function PassedOverView({ page, next, record }: { readonly page: PassedOverPage } & Pick<PassedOverWords, 'next' | 'record'>) {
  const { passedOver, startPaise, putIn, takenOut } = page;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section aria-labelledby="count-title" className={card}>
        <h2 id="count-title" className="font-display text-[clamp(2.4rem,10vw,3.4rem)] leading-none">
          Never counted.
        </h2>
        <p className="mt-3 text-lg">{passedOverText(passedOver)}</p>
        <p className="mt-1 break-words text-night-soft">{next}</p>
        {page.record && passedOver.expectedPaise !== null ? <SumList sum={{ startPaise, putIn, takenOut, takenPaise: page.record.takenPaise, givenBackPaise: page.record.givenBackPaise, expectedPaise: passedOver.expectedPaise }} total="Should have been there" /> : null}
        {passedOver.latePaise === 0 ? null : <p className="mt-4 font-semibold">{lateText(passedOver.latePaise)}. It isn’t in this sum.</p>}
      </section>
      {record ? <Record record={record} /> : null}
    </div>
  );
}
