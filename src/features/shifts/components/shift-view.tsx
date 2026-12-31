import { card, heading, label } from '@/components/owner/ui';
import { rupees } from '@/features/orders/components/guest/cart';
import { differenceText, type ShiftResult } from './shift-sum';
import { SumList } from './sum-list';

interface Amount {
  readonly name: string;
  readonly paise: number;
}

interface ShiftViewProps {
  readonly result: ShiftResult;
  /** "Ravi counted ₹4,270 at 10:42 pm." One line a count, the first one first. */
  readonly counts: readonly string[];
  /** The cashier's own words, when the count didn't match. */
  readonly why: string | null;
  /** Null when nobody said. */
  readonly staysPaise: number | null;
  /** Cash that reached us after the count. It changes nothing above it. */
  readonly latePaise: number;
  readonly cashBy: readonly Amount[];
  readonly otherWays: readonly Amount[];
  readonly events: readonly { readonly id: string; readonly what: string; readonly says: string }[];
}

const Amounts = ({ rows }: { readonly rows: readonly Amount[] }) => (
  <dl className="mt-3 divide-y divide-hairline">
    {rows.map(({ name, paise }) => (
      <div key={name} className="flex justify-between gap-4 py-2">
        <dt className="min-w-0 break-words">{name}</dt>
        <dd className="tabular shrink-0 font-semibold">{rupees(paise)}</dd>
      </div>
    ))}
  </dl>
);

/** One shift that ended, for owners and managers: the count first, then the cash by person and what was given away (MT-118). */
export function ShiftView({ result, counts, why, staysPaise, latePaise, cashBy, otherWays, events }: ShiftViewProps) {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section aria-labelledby="count-title" className={card}>
        <h2 id="count-title" className="tabular font-display text-[clamp(2.4rem,10vw,3.4rem)] leading-none">
          {differenceText(result, rupees)}
        </h2>
        <div className="mt-3">
          {counts.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
        {why ? (
          <blockquote className="mt-4 border-l-4 border-night pl-3">
            <p className={label}>Why, in their words</p>
            <p className="mt-0.5 break-words">{why}</p>
          </blockquote>
        ) : null}
        <SumList result={result} />
        <p className="mt-4 text-night-soft">{staysPaise === null ? 'Nobody said what stayed in the drawer.' : `${rupees(staysPaise)} stayed in the drawer.`}</p>
        {latePaise === 0 ? null : <p className="mt-2 font-semibold">{latePaise > 0 ? `${rupees(latePaise)} cash reached us later, from another device.` : `${rupees(-latePaise)} given back reached us later, from another device.`}</p>}
      </section>
      <div className="grid gap-6">
        <section aria-labelledby="cash-by-title" className={card}>
          <h2 id="cash-by-title" className={heading}>
            Cash, by person.
          </h2>
          <Amounts rows={cashBy} />
          <h3 className={`${label} mt-5`}>Not in the drawer</h3>
          <Amounts rows={otherWays} />
        </section>
        <section aria-labelledby="events-title" className={card}>
          <h2 id="events-title" className={heading}>
            Discounts, money back and cancellations.
          </h2>
          {events.length === 0 ? (
            <p className="mt-2 text-night-soft">None in this shift.</p>
          ) : (
            <ul className="mt-3 divide-y divide-hairline">
              {events.map(({ id, what, says }) => (
                <li key={id} className="py-2.5">
                  <span className="block break-words">{what}</span>
                  <span className="block text-sm break-words text-night-soft">{says}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
