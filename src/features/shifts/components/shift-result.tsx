'use client';

import { useState } from 'react';
import { Busy, card, field, hint, label, primary, quiet } from '@/components/owner/ui';
import { paiseFrom } from '@/features/orders/components/billing/payment-sheet';
import { rupees } from '@/features/orders/components/guest/cart';
import { RupeeBox } from './count-cash';
import { differenceText, sumRows, type ShiftResult } from './shift-sum';

interface ShiftResultProps {
  readonly result: ShiftResult;
  /** "Counted by Ravi at 10:42 pm" */
  readonly says: string;
  /** Null once it was counted again. */
  readonly onCountAgain: (() => void) | null;
  readonly onEnd: (stays: { readonly paise: number; readonly why: string }) => void;
  readonly pending?: boolean;
}

/** What the count came to, how that is made up, and what stays in the drawer (MT-118). Ink whichever way it went. */
export function ShiftResultView({ result, says, onCountAgain, onEnd, pending = false }: ShiftResultProps) {
  const [typed, setTyped] = useState('');
  const [why, setWhy] = useState('');
  const { startPaise, expectedPaise, countedPaise } = result;
  const stays = paiseFrom(typed);
  const isTooMuch = stays !== null && stays > countedPaise;
  const isRight = countedPaise === expectedPaise;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section aria-labelledby="shift-title" className={card}>
        <p className={label}>{says}</p>
        <h2 id="shift-title" tabIndex={-1} className="tabular mt-2 font-display text-[clamp(2.6rem,11vw,3.8rem)] leading-none outline-none!">
          {differenceText(result, rupees)}
        </h2>
        <p className="mt-3 text-lg">{isRight ? `${rupees(expectedPaise)}, as it should be.` : `There should be ${rupees(expectedPaise)}. You counted ${rupees(countedPaise)}.`}</p>
        {isRight ? null : <p className="mt-1 text-night-soft">Small differences happen on a busy day.</p>}
        <dl className="mt-5 border-t border-hairline pt-3">
          {sumRows(result).map(({ name, paise }, index) => (
            <div key={index} className="flex justify-between gap-4 py-1">
              <dt className="min-w-0 break-words">{name}</dt>
              <dd className="tabular shrink-0">{rupees(paise)}</dd>
            </div>
          ))}
          <div className="mt-2 flex justify-between gap-4 border-t border-night pt-2 font-bold">
            <dt>Should be there</dt>
            <dd className="tabular">{rupees(expectedPaise)}</dd>
          </div>
        </dl>
        {onCountAgain && !isRight ? (
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" className={quiet} onClick={onCountAgain}>
              Count again
            </button>
            <p className="text-sm text-night-soft">Once, if you mistyped. Both counts are kept.</p>
          </div>
        ) : null}
      </section>
      <form
        className={card}
        onSubmit={(event) => {
          event.preventDefault();
          if (stays !== null && !isTooMuch) onEnd({ paise: stays, why: why.trim() });
        }}
      >
        {isRight ? null : (
          <div className="mb-6">
            <label htmlFor="shift-why" className={label}>
              Do you know why? <span className="text-night-dim">(optional)</span>
            </label>
            <input id="shift-why" value={why} onChange={(event) => setWhy(event.target.value)} maxLength={120} autoComplete="off" className={field} />
            <p className={hint}>Like “₹50 for the vegetables, not written down”. It’s kept beside the count.</p>
          </div>
        )}
        <h2 className="font-display text-[1.45rem] leading-tight">
          <label htmlFor="stays">How much stays in the drawer?</label>
        </h2>
        <RupeeBox id="stays" value={typed} onChange={setTyped} describedBy="stays-says" />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4">
          <button type="button" className={`${quiet} my-1`} onClick={() => setTyped(String(startPaise / 100))}>
            {rupees(startPaise)}, as at the start
          </button>
          <p id="stays-says" aria-live="polite" className="font-semibold">
            {stays === null ? '' : isTooMuch ? `That’s more than the ${rupees(countedPaise)} you counted.` : `Take out ${rupees(countedPaise - stays)}.`}
          </p>
        </div>
        <button type="submit" className={`${primary} mt-4 h-14 w-full text-lg disabled:cursor-default`} disabled={pending || stays === null || isTooMuch}>
          <Busy pending={pending}>{stays === null ? 'Type what stays' : 'End the shift'}</Busy>
        </button>
      </form>
    </div>
  );
}
