'use client';

import { useState } from 'react';
import { Busy, Feedback, field, label, primary, type Notice } from '@/components/owner/ui';
import { Sheet, sheetFooter } from '@/features/menu/components/sheet';
import { paiseFrom } from '@/features/orders/components/billing/payment-sheet';
import { rupees } from '@/features/orders/components/guest/cart';
import { SHIFT_LIMITS, type CashMove } from '../contract';
import { RupeeBox } from './count-cash';

export type CashWay = CashMove['kind'];

/** The usual reasons, one tap each. Anything else is typed. */
const WORDS: Readonly<Record<CashWay, { readonly title: string; readonly verb: string; readonly usual: readonly string[] }>> = {
  in: { title: 'Put cash in', verb: 'Put in', usual: ['Change from the bank', 'More change'] },
  out: { title: 'Take cash out', verb: 'Take out', usual: ['Paid for milk', 'Paid for vegetables', 'Given to the owner'] },
};

/** Cash that goes in or out without a bill, with what it was for (MT-118). */
export function CashSheet({ way, onSave, onClose, pending = false, state = { status: 'idle' } }: { readonly way: CashWay; readonly onSave: (move: { readonly paise: number; readonly reason: string }) => void; readonly onClose: () => void; readonly pending?: boolean; readonly state?: Notice }) {
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const { title, verb, usual } = WORDS[way];
  const paise = paiseFrom(typed) || null;
  const missing = paise === null ? 'Type how much' : reason.trim() === '' ? 'Say what it’s for' : null;
  return (
    <Sheet title={title} held={pending} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (paise !== null && !missing) onSave({ paise, reason: reason.trim() });
        }}
      >
        <label htmlFor="cash-amount" className={label}>
          How much?
        </label>
        <RupeeBox id="cash-amount" value={typed} onChange={setTyped} autoFocus />
        <label htmlFor="cash-reason" className={`${label} mt-5 block`}>
          What for?
        </label>
        <input id="cash-reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={SHIFT_LIMITS.reason} autoComplete="off" className={field} />
        <div className="mt-2 flex flex-wrap gap-2">
          {usual.map((text) => (
            <button key={text} type="button" aria-pressed={reason === text} onClick={() => setReason(text)} className="h-11 border border-night/30 px-3 text-[0.95rem] font-semibold hover:border-night aria-pressed:border-night aria-pressed:bg-night aria-pressed:text-mist">
              {text}
            </button>
          ))}
        </div>
        <div className={sheetFooter}>
          <button type="submit" className={`${primary} w-full disabled:cursor-default`} disabled={pending || missing !== null}>
            <Busy pending={pending}>{missing ?? `${verb} ${rupees(paise ?? 0)}`}</Busy>
          </button>
          <Feedback state={state} />
        </div>
      </form>
    </Sheet>
  );
}
