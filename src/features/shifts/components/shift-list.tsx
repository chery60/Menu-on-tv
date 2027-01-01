import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { rupees } from '@/features/orders/components/guest/cart';
import type { ShiftRow } from '../contract';
import { differenceText } from './shift-sum';
import { dayText, passedOverText, rowText } from './words';

const row = 'flex min-h-16 items-center gap-4 py-2.5';

/** Every shift, newest first, for owners and managers (MT-118). The difference is ink: a number to weigh, not an alarm. One nobody counted is on night, to be found at a glance. */
export function ShiftList({ shifts, timeZone }: { readonly shifts: readonly ShiftRow[]; readonly timeZone: string }) {
  if (shifts.length === 0) return <p className="mt-2 text-night-soft">A shift shows here once someone starts one.</p>;
  return (
    <ul className="mt-3 divide-y divide-hairline">
      {shifts.map((shift) => {
        const { shiftId, startedAt, counted, passedOver } = shift;
        const cells = (
          <>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{dayText(startedAt, timeZone)}</span>
              <span className="block text-sm break-words text-night-soft">{rowText(shift, timeZone)}</span>
            </span>
            <span className="tabular shrink-0 text-right font-semibold">{counted ? differenceText(counted, rupees).replace(/\.$/, '') : passedOver ? <span className="bg-night px-2 py-1 text-mist">Not counted</span> : 'Open'}</span>
          </>
        );
        return (
          <li key={shiftId}>
            {counted || passedOver ? (
              <Link href={`/studio/bills/shifts/${shiftId}`} className={`${row} flex-wrap hover:bg-mist`}>
                {cells}
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                {passedOver ? <span className="-mt-2.5 w-full">{passedOverText(passedOver)}</span> : null}
              </Link>
            ) : (
              <div className={`${row} pr-8`}>{cells}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
