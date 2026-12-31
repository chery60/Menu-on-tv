'use client';

import { useEffect, useRef } from 'react';
import { Feedback, primary, quiet, textLink } from '@/components/owner/ui';
import { paidSlip, useSales, useSnapshot, type KeptSale } from '../../offline';
import { billRows } from '../../print/slip';
import { rupees } from '../guest/cart';
import { Mark } from './owner-bar';
import { CancelOrder, TellKitchen } from './tell-kitchen';
import { enter, settle } from './use-place';
import { usePaper } from './use-paper';
import { amountOf, asksKitchen, whereOf, withRefs } from './words';

function titleOf({ sale: { kind, ref }, state }: KeptSale): string {
  if (state.kind === 'look') return kind === 'payment' ? `Slip ${ref} needs a look.` : `Order ${ref} needs a look.`;
  if (kind === 'payment') return state.kind === 'sent' ? `Paid. Slip ${ref} is now bill ${state.number}.` : `Paid, slip ${ref}.`;
  return state.kind === 'sent' ? `Order ${ref} is now order ${state.number}.` : `Order ${ref} is saved.`;
}

function detailOf({ sale, state, tried }: KeptSale): string {
  const what = [whereOf(sale), amountOf(sale)].filter(Boolean).join(', ');
  if (state.kind === 'sent') return `${what}. We have it now.`;
  if (state.kind === 'look') return `${what}. See what to do below.`;
  if (!tried) return `${what}. Saved on this device until the internet is back.`;
  return sale.kind === 'payment' ? `${what}. Don’t take it again. It will be recorded once.` : `${what}. The kitchen may already have it. Check before you tell them.`;
}

interface KeptNoticeProps {
  readonly reference: string;
  readonly changePaise: number;
  /** Null once it went from this device: we have it. */
  readonly kept: KeptSale | null;
  readonly canCancel: boolean;
  /** Where to take its payment. Null when there is nothing to pay. */
  readonly payId: string | null;
}

/** What was saved a moment ago, and what comes next for it. */
export function KeptNotice({ reference, changePaise, kept, canCancel, payId }: KeptNoticeProps) {
  const root = useRef<HTMLElement>(null);
  const snapshot = useSnapshot();
  const { all } = useSales();
  const { state, pending, paper, print } = usePaper();
  // The button that was tapped is gone: carry on from here, and have this read out.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    root.current?.focus({ preventScroll: true });
  }, [reference]);
  const slip = kept?.sale.kind === 'payment' && snapshot ? paidSlip(snapshot, all, kept.sale) : null;
  const isAsking = kept !== null && asksKitchen(kept);
  // Takeaway pays before it leaves; a table goes on ordering.
  const isPayNext = payId !== null && !isAsking && kept?.sale.kind === 'order' && !kept.sale.table;
  return (
    <section ref={root} tabIndex={-1} aria-labelledby="kept-title" className="border border-night bg-page p-5 outline-offset-2 sm:p-7">
      <h1 id="kept-title" className="font-display text-[1.7rem] leading-tight">
        {kept ? titleOf(kept) : `${reference} isn’t waiting here any more.`}
      </h1>
      <p className="mt-1">{kept ? detailOf(kept) : 'It is in Orders and Bills.'}</p>
      {changePaise > 0 ? <p className="mt-3 text-xl font-bold">Give {rupees(changePaise)} change.</p> : null}
      {kept?.sale.kind === 'order' && !isAsking && kept.state.kind === 'waiting' ? (
        <p className="mt-3 flex items-center gap-2.5 font-semibold">
          <Mark tone="chutney" /> The kitchen has it.
        </p>
      ) : null}
      {kept && isAsking ? (
        <div className={kept.sale.kind === 'payment' ? 'mt-4 border-t border-hairline pt-3' : ''}>
          {kept.sale.kind === 'payment' ? <p className="font-semibold">The kitchen hasn’t had this order yet.</p> : null}
          <TellKitchen kept={kept} isNext />
        </div>
      ) : null}
      <div className={`grid gap-2 ${isAsking ? 'mt-2' : 'mt-4'} ${payId || slip ? 'grid-cols-2' : ''}`}>
        {payId ? (
          <button type="button" className={`${isPayNext ? primary : quiet} h-12! px-2!`} onClick={() => enter({ at: 'pay', id: payId })}>
            Take payment
          </button>
        ) : null}
        {slip && snapshot ? (
          <button type="button" className={`${quiet} h-12! px-2!`} disabled={pending} onClick={() => void print([billRows(withRefs(slip, snapshot, all))])}>
            Print the bill
          </button>
        ) : null}
        <button type="button" className={`${isAsking || isPayNext ? quiet : primary} h-12! px-2!`} onClick={() => enter({ at: 'order', sent: false })}>
          New order
        </button>
      </div>
      <Feedback state={state} />
      <div className="mt-1 -mb-2 flex flex-wrap items-start justify-between gap-x-5">
        <button type="button" className={`${textLink} min-h-11 text-sm`} onClick={() => settle(null)}>
          Done
        </button>
        {canCancel && kept ? <CancelOrder kept={kept} /> : null}
      </div>
      {paper}
    </section>
  );
}
