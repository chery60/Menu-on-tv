import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { rupees } from '@/features/orders/components/guest/cart';
import { differenceText } from './shift-sum';

export interface ShiftRow {
  readonly shiftId: string;
  /** "Thursday 31 December" */
  readonly day: string;
  /** "9:10 am to 10:42 pm, counted by Ravi" */
  readonly says: string;
  /** Null while it is open. */
  readonly count: { readonly expectedPaise: number; readonly countedPaise: number } | null;
}

/** Every shift, newest first, for owners and managers (MT-118). The difference is ink: a number to weigh, not an alarm. */
export function ShiftList({ shifts, hrefOf }: { readonly shifts: readonly ShiftRow[]; readonly hrefOf: (shiftId: string) => string }) {
  if (shifts.length === 0) return <p className="mt-2 text-night-soft">A shift shows here once someone starts one.</p>;
  return (
    <ul className="mt-3 divide-y divide-hairline">
      {shifts.map(({ shiftId, day, says, count }) => (
        <li key={shiftId}>
          <Link href={hrefOf(shiftId)} className="flex min-h-16 items-center gap-4 py-2.5 hover:bg-mist">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{day}</span>
              <span className="block text-sm break-words text-night-soft">{says}</span>
            </span>
            <span className="tabular shrink-0 text-right font-semibold">{count ? differenceText(count, rupees).replace(/\.$/, '') : 'Open'}</span>
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
