import { rupees } from '../guest/cart';
import { paidLabel } from '../offline/words';

/** A table with its rounds, or one order without a table. */
export interface TabToPay {
  readonly id: string;
  readonly title: string;
  /** Its orders and what else tells it apart. */
  readonly detail: string;
  /** What was odd about a sale made without internet. */
  readonly note?: string;
  readonly totalPaise: number;
  /** Paid on this device and not sent yet: its slip, or `BEING_PAID`. It can't be paid a second time. */
  readonly paidSlip?: string;
  /** Everything was brought and nothing is paid, so its orders have no card any more: the way to another table is here (MT-103). */
  readonly isServed?: boolean;
}

/** A slip's number on two lines reads as another one. */
const unbroken = (text: string) =>
  text.split(/([A-Z]{3}-\d+\.?)/).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );

/** Everything someone still has to pay for, one tap from the payment (MT-103, MT-115). */
export function TabsToPay({ tabs, isNarrow = false, onPay, onMove }: { readonly tabs: readonly TabToPay[]; /** Something is beside it. */ readonly isNarrow?: boolean; readonly onPay: (id: string) => void; readonly onMove?: (id: string) => void }) {
  const row = 'flex min-h-16 w-full items-center justify-between gap-3 border border-hairline bg-page px-4 py-2 text-left';
  return (
    <ul className={`grid grid-cols-[minmax(0,1fr)] gap-2 ${isNarrow ? '' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
      {tabs.map(({ id, title, detail, note, totalPaise, paidSlip, isServed }) => {
        // Read out as it is written: the button has no other name.
        const what = (
          <>
            <span className="min-w-0">
              <span className="block font-semibold break-words">{title}</span>{' '}
              <span className="line-clamp-2 text-sm break-words text-night-soft">{detail}</span>{' '}
              {note ? <span className="mt-0.5 block text-sm break-words">{unbroken(note)}</span> : null}
            </span>{' '}
            <span className="shrink-0 text-right">
              <span className="tabular block font-bold">{rupees(totalPaise)}</span>{' '}
              {paidSlip ? <span className="block text-sm font-semibold text-chutney-deep">{paidLabel(paidSlip)}</span> : <span className="block text-sm font-semibold underline underline-offset-4">Take payment</span>}
            </span>
          </>
        );
        return (
          <li key={id}>
            {paidSlip ? (
              <div className={row}>{what}</div>
            ) : (
              <button type="button" className={`${row} hover:border-night`} onClick={() => onPay(id)}>
                {what}
              </button>
            )}
            {isServed && onMove ? (
              <div className="-mt-px flex min-h-11 items-center justify-between gap-3 border border-hairline bg-page px-4 text-sm">
                <span className="text-night-soft">All served</span>
                <button type="button" className="min-h-11 font-semibold underline underline-offset-4" onClick={() => onMove(id)}>
                  Move to another table<span className="sr-only">, {title}</span>
                </button>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
