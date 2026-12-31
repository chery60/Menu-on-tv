import Link from 'next/link';
import { card, heading, primary } from '@/components/owner/ui';
import { rupees } from '@/features/orders/components/guest/cart';
import type { CashWay } from './cash-sheet';

export interface CashLine {
  readonly id: string;
  readonly way: CashWay;
  readonly paise: number;
  readonly reason: string;
  /** "Ravi, 11:20 am" */
  readonly says: string;
}

interface OpenShiftProps {
  /** "Open since 9:10 am. Ravi started it with ₹500." */
  readonly says: string;
  readonly moves: readonly CashLine[];
  readonly onCash: (way: CashWay) => void;
  /** Why it can't end yet, in words: "2 sales on this device aren't sent yet." */
  readonly waits?: string;
  readonly endHref: string;
}

/** The drawer while a shift is open (MT-118). It never says how much cash was taken: whoever counts shouldn't know. */
export function OpenShift({ says, moves, onCash, waits, endHref }: OpenShiftProps) {
  return (
    <section aria-labelledby="open-title" className={`${card} max-w-xl`}>
      <h2 id="open-title" className={heading}>
        The shift is open.
      </h2>
      <p className="mt-1 text-night-soft">{says}</p>
      <div className="mt-4 grid grid-cols-2 gap-px border border-night bg-night">
        {(['in', 'out'] as const).map((way) => (
          <button key={way} type="button" onClick={() => onCash(way)} className="min-h-14 bg-page px-2 font-semibold hover:bg-telly-soft">
            {way === 'in' ? 'Put cash in' : 'Take cash out'}
          </button>
        ))}
      </div>
      {moves.length > 0 ? (
        <ul className="mt-3 divide-y divide-hairline">
          {moves.map(({ id, way, paise, reason, says: who }) => (
            <li key={id} className="flex justify-between gap-4 py-2.5">
              <span className="min-w-0">
                <span className="block break-words">{reason}</span>
                <span className="block text-sm break-words text-night-soft">{who}</span>
              </span>
              <span className="tabular shrink-0 font-semibold">{rupees(way === 'in' ? paise : -paise)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {waits ? (
        <p role="status" className="mt-5 border-l-4 border-night bg-mist p-3 font-semibold">
          {waits} You can end the shift once they are.
        </p>
      ) : (
        <Link href={endHref} className={`${primary} mt-5 h-14 w-full text-lg`}>
          End the shift
        </Link>
      )}
    </section>
  );
}
