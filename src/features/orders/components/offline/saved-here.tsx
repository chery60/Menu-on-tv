'use client';

import { Feedback, textLink } from '@/components/owner/ui';
import { paidSlip, ticketsOf, useSales, useSnapshot, type KeptSale } from '../../offline';
import { billRows, ticketRows } from '../../print/slip';
import { CancelOrder } from './tell-kitchen';
import { usePaper } from './use-paper';
import { amountOf, canCancel, isOnOther, whereOf, withRefs } from './words';

const statusOf = ({ sale, state }: KeptSale): string => {
  if (state.kind === 'sent') return sale.kind === 'order' ? `Sent, order ${state.number}` : `Sent, bill ${state.number}`;
  if (state.kind === 'look') return 'Needs a look';
  return sale.kind === 'order' && sale.cancelled ? 'Cancelled' : 'Waiting';
};

/** Every sale on this device, to find one again and print it. */
export function SavedHere({ sales, time, unpaid }: { readonly sales: readonly KeptSale[]; readonly time: (at: string) => string; readonly unpaid: readonly string[] }) {
  const snapshot = useSnapshot();
  const { all } = useSales();
  const { pending, state, paper, print } = usePaper();
  const again = (kept: KeptSale): void => {
    if (!snapshot) return;
    const slip = kept.sale.kind === 'payment' ? paidSlip(snapshot, all, kept.sale) : null;
    void print(kept.sale.kind === 'payment' ? (slip ? [billRows(withRefs(slip, snapshot, all))] : []) : ticketsOf(snapshot, all, kept).map(({ ticket, lines }) => ticketRows(ticket, lines, { again: kept.sale.told })));
  };
  return (
    <details>
      <summary className="flex min-h-12 cursor-pointer items-center gap-2 font-semibold">
        Saved here <span className="tabular text-night-dim">{sales.length}</span>
      </summary>
      <ul className="divide-y divide-hairline border-t border-hairline">
        {sales.toReversed().map((kept) => {
          const { id, sale } = kept;
          const isCancelled = sale.kind === 'order' && sale.cancelled;
          const canPrint = !isCancelled && !isOnOther(kept) && (sale.kind === 'order' ? kept.state.kind !== 'sent' : snapshot !== null && paidSlip(snapshot, all, sale) !== null);
          return (
            <li key={id} className="py-3">
              <p className="flex items-baseline justify-between gap-3">
                <span className="font-semibold">
                  {sale.ref}, {sale.kind === 'order' ? whereOf(sale) : 'payment'}
                </span>
                <span className="tabular font-semibold">{amountOf(sale)}</span>
              </p>
              <p className="flex items-baseline justify-between gap-3 text-sm text-night-soft">
                <span>{time(sale.at)}</span>
                <span className={kept.state.kind === 'sent' ? 'font-semibold text-chutney-deep' : 'font-semibold text-night'}>{statusOf(kept)}</span>
              </p>
              <div className="flex flex-wrap items-start gap-x-5">
                {canPrint ? (
                  <button type="button" className={`${textLink} min-h-11 text-sm`} disabled={pending} onClick={() => again(kept)}>
                    {sale.kind === 'order' ? `Print the ticket${sale.told ? ' again' : ''}` : 'Print the bill'}
                  </button>
                ) : null}
                {canCancel(kept, unpaid) ? <CancelOrder kept={kept} /> : null}
              </div>
            </li>
          );
        })}
      </ul>
      <Feedback state={state} />
      {paper}
    </details>
  );
}
