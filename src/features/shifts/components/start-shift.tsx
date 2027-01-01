'use client';

import { useState } from 'react';
import { Busy, card, Feedback, heading, primary, quiet, type Notice } from '@/components/owner/ui';
import { paiseFrom } from '@/features/orders/components/billing/payment-sheet';
import { rupees } from '@/features/orders/components/guest/cart';
import type { BeforeStart } from '../contract';
import { RupeeBox } from './count-cash';

interface StartShiftProps extends BeforeStart {
  /** In place of what is said about the last shift. */
  readonly says?: string;
  readonly onStart: (startPaise: number) => void;
  readonly pending?: boolean;
  readonly state?: Notice;
}

/** That cash was taken is said, never how much. */
export function beforeText({ leftPaise, cashSince }: BeforeStart): string {
  if (leftPaise === null) return cashSince ? 'Cash was taken with no shift open, so count all of it.' : 'Count what’s there for change. Type 0 if it’s empty.';
  return cashSince ? `The last shift left ${rupees(leftPaise)}. Cash was taken since then, so there may be more. Count it all.` : `The last shift left ${rupees(leftPaise)}.`;
}

/** One question: what is in the drawer now (MT-118). */
export function StartShift({ leftPaise, cashSince, says, onStart, pending = false, state = { status: 'idle' } }: StartShiftProps) {
  const [typed, setTyped] = useState('');
  const paise = paiseFrom(typed);
  return (
    <form
      className={`${card} max-w-xl`}
      onSubmit={(event) => {
        event.preventDefault();
        if (paise !== null) onStart(paise);
      }}
    >
      <h2 data-drawer-title tabIndex={-1} className={`${heading} outline-none!`}>
        Start a shift.
      </h2>
      <p id="start-says" className="mt-2 text-night-soft">
        {says ?? beforeText({ leftPaise, cashSince })}
      </p>
      <label htmlFor="start-cash" className="mt-4 block font-semibold">
        How much cash is in the drawer?
      </label>
      <RupeeBox id="start-cash" value={typed} onChange={setTyped} describedBy="start-says" />
      {leftPaise !== null && !cashSince ? (
        <button type="button" className={`${quiet} mt-2`} onClick={() => setTyped(String(leftPaise / 100))}>
          {rupees(leftPaise)}, it’s still there
        </button>
      ) : null}
      <button type="submit" className={`${primary} mt-4 h-14 w-full text-lg disabled:cursor-default`} disabled={pending || paise === null}>
        <Busy pending={pending}>{paise === null ? 'Type what’s there' : `Start the shift with ${rupees(paise)}`}</Busy>
      </button>
      <Feedback state={state} />
    </form>
  );
}
