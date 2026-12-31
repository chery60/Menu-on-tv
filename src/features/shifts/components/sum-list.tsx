import { rupees } from '@/features/orders/components/guest/cart';
import type { ShiftResult } from '../contract';
import { needsLookText, sumRows } from './shift-sum';

/** How the expected cash is made up, laid out like a bill. */
export function SumList({ result }: { readonly result: ShiftResult }) {
  return (
    <>
      {result.needsLook ? <p className="mt-4 border-l-4 border-night bg-mist p-3">{needsLookText(result.needsLook, rupees)}</p> : null}
      <dl className="mt-5 border-t border-hairline pt-3">
        {sumRows(result).map(({ name, paise }, index) => (
          <div key={index} className="flex justify-between gap-4 py-1">
            <dt className="min-w-0 break-words">{name}</dt>
            <dd className="tabular shrink-0">{rupees(paise)}</dd>
          </div>
        ))}
        <div className="mt-2 flex justify-between gap-4 border-t border-night pt-2 font-bold">
          <dt>Should be there</dt>
          <dd className="tabular">{rupees(result.expectedPaise)}</dd>
        </div>
      </dl>
    </>
  );
}
