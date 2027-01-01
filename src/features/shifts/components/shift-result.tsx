'use client';

import { useState } from 'react';
import { Busy, card, Feedback, field, hint, label, primary, quiet, type Notice } from '@/components/owner/ui';
import { paiseFrom } from '@/features/orders/components/billing/payment-sheet';
import { rupees } from '@/features/orders/components/guest/cart';
import { SHIFT_LIMITS, type ShiftResult } from '../contract';
import { RupeeBox } from './count-cash';
import { differenceText, isSmall } from './shift-sum';
import { SumList } from './sum-list';

interface ShiftResultProps {
  /** Null for another cashier's shift: they say what stays, and see nothing of what it came to. */
  readonly result: ShiftResult | null;
  readonly startPaise: number;
  readonly countedPaise: number;
  /** "Counted at 10:42 pm" */
  readonly says: string;
  /** With what was typed for why, which belongs to the count it was typed under. Null once it was counted again. */
  readonly onCountAgain: ((why: string) => void) | null;
  readonly onEnd: (stays: { readonly paise: number; readonly why: string }) => void;
  readonly pending?: boolean;
  readonly state?: Notice;
}

/** What the count came to, how that is made up, and what stays in the drawer (MT-118). Ink whichever way it went. */
export function ShiftResultView({ result, startPaise, countedPaise, says, onCountAgain, onEnd, pending = false, state = { status: 'idle' } }: ShiftResultProps) {
  const [typed, setTyped] = useState('');
  const [why, setWhy] = useState('');
  const stays = paiseFrom(typed);
  const isTooMuch = stays !== null && stays > countedPaise;
  const isRight = result === null || countedPaise === result.expectedPaise;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section aria-labelledby="shift-title" className={card}>
        <p className={label}>{says}</p>
        <h2 id="shift-title" data-drawer-title tabIndex={-1} className="tabular mt-2 font-display text-[clamp(2.6rem,11vw,3.8rem)] leading-none outline-none!">
          {result ? differenceText(result, rupees) : `${rupees(countedPaise)} counted.`}
        </h2>
        {result ? (
          <>
            <p className="mt-3 text-lg">{isRight ? `${rupees(countedPaise)}, as it should be.` : `There should be ${rupees(result.expectedPaise)}. ${rupees(countedPaise)} was counted.`}</p>
            {isSmall(result) ? <p className="mt-1 text-night-soft">Small differences happen on a busy day.</p> : null}
            <SumList sum={result} needsLook={result.needsLook} />
          </>
        ) : (
          <p className="mt-3">Someone else ran this shift. Say what stays in the drawer, and it’s done.</p>
        )}
        {onCountAgain && (result === null || !isRight) ? (
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" className={quiet} disabled={pending} onClick={() => onCountAgain(why.trim())}>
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
            <input id="shift-why" value={why} onChange={(event) => setWhy(event.target.value)} maxLength={SHIFT_LIMITS.why} autoComplete="off" className={field} />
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
        <Feedback state={state} />
      </form>
    </div>
  );
}
