'use client';

import { useState } from 'react';
import { Busy, card, fieldBox, heading, primary } from '@/components/owner/ui';
import { paiseFrom } from '@/features/orders/components/billing/payment-sheet';
import { rupees } from '@/features/orders/components/guest/cart';

/** A rupee box as large as the question it answers. */
export function RupeeBox({ id, value, onChange, describedBy, autoFocus = false }: { readonly id: string; readonly value: string; readonly onChange: (value: string) => void; readonly describedBy?: string; readonly autoFocus?: boolean }) {
  return (
    <div className="relative mt-2">
      <span aria-hidden="true" className="absolute inset-y-0 left-4 grid place-items-center font-display text-[1.8rem]">
        ₹
      </span>
      <input id={id} value={value} onChange={(event) => onChange(event.target.value)} inputMode="decimal" maxLength={10} autoComplete="off" autoFocus={autoFocus} data-autofocus={autoFocus || undefined} aria-describedby={describedBy} className={`${fieldBox} tabular h-18! w-full pl-12! font-display text-[2rem]!`} />
    </div>
  );
}

/**
 * The drawer is counted before anything is said about it (MT-118). This has no way to be given the expected cash, so it
 * can't show it, and whoever counts is never tempted to match it.
 */
export function CountCash({ startPaise, onCount, pending = false }: { readonly startPaise: number; readonly onCount: (countedPaise: number) => void; readonly pending?: boolean }) {
  const [typed, setTyped] = useState('');
  const paise = paiseFrom(typed);
  return (
    <form
      className={`${card} max-w-xl`}
      onSubmit={(event) => {
        event.preventDefault();
        if (paise !== null) onCount(paise);
      }}
    >
      <h2 className={heading}>
        <label htmlFor="counted">Count the cash in the drawer.</label>
      </h2>
      <p id="counted-says" className="mt-2 text-night-soft">
        All of it, with the {rupees(startPaise)} it started with. After you count, you see what was recorded.
      </p>
      <RupeeBox id="counted" value={typed} onChange={setTyped} describedBy="counted-says" autoFocus />
      <button type="submit" className={`${primary} mt-4 h-14 w-full text-lg disabled:cursor-default`} disabled={pending || paise === null}>
        <Busy pending={pending}>{paise === null ? 'Type what you counted' : `I counted ${rupees(paise)}`}</Busy>
      </button>
    </form>
  );
}
