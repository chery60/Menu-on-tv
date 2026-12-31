import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { rupees } from '@/features/orders/components/guest/cart';
import type { ShiftRow } from '../contract';
import { differenceText } from './shift-sum';
import { dayText, rowText } from './words';

const row = 'flex min-h-16 items-center gap-4 py-2.5';

/** Every shift, newest first, for owners and managers (MT-118). The difference is ink: a number to weigh, not an alarm. One nobody counted has nothing to open. */
export function ShiftList({ shifts, timeZone }: { readonly shifts: readonly ShiftRow[]; readonly timeZone: string }) {
  if (shifts.length === 0) return <p className="mt-2 text-night-soft">A shift shows here once someone starts one.</p>;
  return (
    <ul className="mt-3 divide-y divide-hairline">
      {shifts.map((shift) => {
        const { shiftId, startedAt, counted, isOver } = shift;
        const cells = (says: ReactNode, end: ReactNode) => (
          <>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{dayText(startedAt, timeZone)}</span>
              <span className="block text-sm break-words text-night-soft">{rowText(shift, timeZone)}</span>
            </span>
            <span className="tabular shrink-0 text-right font-semibold">{says}</span>
            {end}
          </>
        );
        return (
          <li key={shiftId}>
            {counted ? (
              <Link href={`/studio/bills/shifts/${shiftId}`} className={`${row} hover:bg-mist`}>
                {cells(differenceText(counted, rupees).replace(/\.$/, ''), <ArrowRight className="size-4 shrink-0" aria-hidden="true" />)}
              </Link>
            ) : (
              <div className={row}>{cells(isOver ? <span className="bg-night px-2 py-1 text-mist">Not counted</span> : 'Open', <span className="w-4 shrink-0" />)}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
