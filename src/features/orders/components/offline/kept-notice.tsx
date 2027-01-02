'use client';

import { useEffect, useRef, useState } from 'react';
import { Feedback, primary, quiet, textLink } from '@/components/owner/ui';
import { paidSlip, useSales, useSending, useSnapshot, type Arrival, type KeptSale } from '../../offline';
import { billRows } from '../../print/slip';
import { rupees } from '../guest/cart';
import { useCutWords } from './cut-words';
import { Mark } from './owner-bar';
import { CancelOrder, TellKitchen } from './tell-kitchen';
import { isLost } from './use-goes-on';
import { enter, settle } from './use-place';
import { usePaper } from './use-paper';
import { amountOf, asksKitchen, isOnOther, whereOf, withRefs } from './words';

const isCancelled = ({ sale }: KeptSale): boolean => sale.kind === 'order' && Boolean(sale.cancelled);

function titleOf(kept: KeptSale): string {
  const { sale: { kind, ref }, state } = kept;
  if (isCancelled(kept)) return `Order ${ref} is cancelled.`;
  if (state.kind === 'look') return kind === 'payment' ? `Slip ${ref} needs a look.` : `Order ${ref} needs a look.`;
  if (kind === 'payment') return state.kind === 'sent' ? `Paid. Slip ${ref} is now bill ${state.number}.` : `Paid, slip ${ref}.`;
  return state.kind === 'sent' ? `Order ${ref} is now order ${state.number}.` : `Order ${ref} is saved.`;
}

/** It left this device a moment ago: the sale itself is gone, and we said what it is now. */
const arrivedTitle = (reference: string, arrival: Pick<Arrival, 'kind' | 'number'>): string => (arrival.kind === 'payment' ? `Paid. Slip ${reference} is now bill ${arrival.number}.` : `Order ${reference} is now order ${arrival.number}.`);

function detailOf(kept: KeptSale, isBack: string): string {
  const { sale, state } = kept;
  if (isCancelled(kept)) return sale.told ? 'Tell the kitchen to stop. Nobody has to pay for it.' : 'Nobody has to cook or pay for it.';
  const what = [whereOf(sale), amountOf(sale)].filter(Boolean).join(', ');
  if (state.kind === 'sent') return `${what}. We have it now.`;
  if (state.kind === 'look') return `${what}. See what to do below.`;
  return `${what}. Saved on this device until ${isBack}.`;
}

function goneDetail(isSent: boolean, wasCancelled: boolean, isSignedIn: boolean): string {
  if (isSent) return wasCancelled ? 'It’s sent. Orders lists it under “Finished today”, as cancelled.' : 'It’s in Orders and Bills now.';
  if (!isSignedIn) return 'Nobody is signed in. If it isn’t sent yet, it stays on this device until you sign in again.';
  return 'Look in Orders and Bills to see if it was sent.';
}

/** It got no answer, so it may have reached us before the cut. */
const triedText = ({ sale }: KeptSale): string => (sale.kind === 'payment' ? 'Don’t take it again. It will be recorded once.' : sale.told ? '' : 'The kitchen may already have it. Check before you tell them.');

interface KeptNoticeProps {
  readonly reference: string;
  readonly changePaise: number;
  /** Null once it isn't shown here any more: we have it, an owner sorted it out, nobody is signed in or the browser's data was cleared. */
  readonly kept: KeptSale | null;
  readonly canCancel: boolean;
  /** Where to take its payment. Null when there is nothing to pay. */
  readonly payId: string | null;
}

/** What was saved a moment ago, and what comes next for it. */
export function KeptNotice({ reference, changePaise, kept, canCancel, payId }: KeptNoticeProps) {
  const root = useRef<HTMLElement>(null);
  const snapshot = useSnapshot();
  const { isBack } = useCutWords();
  const { all } = useSales();
  const { arrived } = useSending();
  const { state, pending, paper, print } = usePaper();
  // Once it is sent the sale goes, and with the next ones what we said about it. Anything else that makes it go isn't "sent".
  const now = kept?.state.kind === 'sent' ? { kind: kept.sale.kind, number: kept.state.number } : arrived.find(({ ref }) => ref === reference);
  const [seen, setSeen] = useState<(Pick<Arrival, 'kind' | 'number'> & { readonly ref: string }) | null>(null);
  if (now && seen?.ref !== reference) setSeen({ ref: reference, kind: now.kind, number: now.number });
  const arrival = seen?.ref === reference ? seen : null;
  // Nothing says it was cancelled once it is gone.
  const [cancelledRef, setCancelledRef] = useState<string | null>(null);
  if (kept && isCancelled(kept) && cancelledRef !== reference) setCancelledRef(reference);
  const wasCancelled = cancelledRef === reference;
  // The button that was tapped is gone: carry on from here, and have this read out.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    root.current?.focus({ preventScroll: true });
  }, [reference]);
  const slip = kept?.sale.kind === 'payment' && snapshot ? paidSlip(snapshot, all, kept.sale) : null;
  const isAsking = kept !== null && asksKitchen(kept);
  useEffect(() => {
    if (!isAsking && isLost()) root.current?.focus({ preventScroll: true });
  }, [isAsking]);
  // Takeaway pays before it leaves; a table goes on ordering.
  const isPayNext = payId !== null && !isAsking && kept?.sale.kind === 'order' && !kept.sale.table;
  return (
    <section ref={root} tabIndex={-1} aria-labelledby="kept-title" className="max-w-2xl border border-night bg-page p-5 outline-offset-2 sm:p-7">
      <h1 id="kept-title" className="font-display text-[1.7rem] leading-tight">
        {kept ? titleOf(kept) : wasCancelled ? `Order ${reference} is cancelled.` : arrival ? arrivedTitle(reference, arrival) : `We can’t find ${reference} here now.`}
      </h1>
      <p className="mt-1">{kept ? detailOf(kept, isBack) : goneDetail(arrival !== null, wasCancelled, snapshot !== null)}</p>
      {kept?.tried && kept.state.kind === 'waiting' && triedText(kept) ? <p className="mt-3 border-l-4 border-masala bg-masala-soft px-4 py-3 font-semibold">{triedText(kept)}</p> : null}
      {changePaise > 0 ? <p className="mt-3 text-xl font-bold">Give {rupees(changePaise)} change.</p> : null}
      {kept?.sale.kind === 'order' && !isCancelled(kept) && !isAsking && kept.state.kind === 'waiting' ? (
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
        {snapshot ? (
          <button type="button" className={`${isAsking || isPayNext || (kept && isOnOther(kept)) ? quiet : primary} h-12! px-2!`} onClick={() => enter({ at: 'order' })}>
            New order
          </button>
        ) : null}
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
