'use client';

import { useEffect, useRef, useState } from 'react';
import { Busy, card, Feedback, primary, quiet, textLink } from '@/components/owner/ui';
import { cancelSale, markTold, ticketsOf, useSales, useSnapshot, type KeptSale } from '../../offline';
import { ticketRows } from '../../print/slip';
import { AskFirst } from '../studio/controls';
import { useRun } from '../studio/use-run';
import { onDevice } from './on-device';
import { focusOn, isLost } from './use-goes-on';
import { usePaper } from './use-paper';
import { whereOf } from './words';

const TOO_LATE = 'The kitchen display has this order already.';

/** What to cook, and the two ways to say it was passed on. `isNext`: this is what to do now, so one of them is the page's chilli button. */
export function TellKitchen({ kept, isNext = false }: { readonly kept: KeptSale; readonly isNext?: boolean }) {
  const snapshot = useSnapshot();
  const { all } = useSales();
  const { hasPrinter, pending, state, paper, print } = usePaper();
  const told = useRun();
  const [asked, setAsked] = useState(false);
  const tickets = snapshot ? ticketsOf(snapshot, all, kept) : [];
  const tell = () => told.run(() => onDevice(() => markTold(kept.id), TOO_LATE));
  const size = `${isNext ? 'h-12' : 'h-12!'} w-full`;
  return (
    <div>
      {tickets.map(({ ticket, lines }) => (
        <div key={ticket.id}>
          {/* A payment can be for several orders the kitchen hasn't had. */}
          {kept.sale.kind === 'payment' ? <p className="mt-3 font-bold">{[ticket.number ? `Order ${ticket.number}` : `Order ${ticket.ref}`, ticket.table ?? 'Takeaway'].join(', ')}</p> : null}
          <ul className="mt-3 space-y-1.5">
            {lines.map(({ id, quantity, name, size: portion, note }) => (
              <li key={id} className="break-words">
                <span className="font-semibold">
                  <span className="tabular">{quantity}</span> × {name}
                  {portion ? ` (${portion})` : ''}
                </span>
                {note ? <span className="mt-1 mb-1.5 block w-fit max-w-full border border-night px-2 py-0.5 font-bold">{note}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="mt-4 grid gap-2">
        {tickets.length > 0 ? (
          <button
            type="button"
            className={`${isNext && hasPrinter ? primary : quiet} ${size}`}
            disabled={pending || told.pending}
            onClick={async () => {
              setAsked(!hasPrinter);
              if (await print(tickets.map(({ ticket, lines }) => ticketRows(ticket, lines)))) tell();
            }}
          >
            <Busy pending={pending}>Print the kitchen ticket</Busy>
          </button>
        ) : null}
        <button type="button" className={`${isNext && !hasPrinter ? primary : quiet} ${size}`} disabled={pending || told.pending} onClick={tell}>
          I’ve told the kitchen
        </button>
      </div>
      {asked ? (
        <p role="status" className="mt-3 text-sm font-semibold">
          Take the ticket to the kitchen, then tap “I’ve told the kitchen”.
        </p>
      ) : null}
      <Feedback state={state.status === 'error' ? state : told.state} />
      {paper}
    </div>
  );
}

/** For a mistake, while nobody paid for it and it never left this device. */
export function CancelOrder({ kept: { id, sale } }: { readonly kept: KeptSale }) {
  const here = useRef<HTMLDivElement>(null);
  const hasTapped = useRef(false);
  // Once it is cancelled the button goes, and the keyboard's place with it: on to the order it was about.
  useEffect(() => {
    const about = here.current?.closest<HTMLElement>('li, section');
    return () => {
      if (hasTapped.current && isLost()) focusOn(about);
    };
  }, []);
  return (
    <div ref={here} className="contents">
      <AskFirst
        label="Cancel the order"
        className={`${textLink} min-h-11 text-sm`}
        question={sale.told ? `Cancel ${sale.ref}? The kitchen has it, so tell them to stop.` : `Cancel ${sale.ref}? Nobody has to cook or pay for it.`}
        yes="Cancel the order"
        action={() => {
          hasTapped.current = true;
          return onDevice(() => cancelSale(id), 'It can’t be cancelled here any more. Look in Orders once there is internet.');
        }}
      />
    </div>
  );
}

/** One order the kitchen hasn't heard of. */
export function KitchenCard({ kept, canCancel }: { readonly kept: KeptSale; readonly canCancel: boolean }) {
  const { sale, tried } = kept;
  return (
    <li className={`${card} p-4! sm:p-5!`}>
      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="tabular font-display text-[1.9rem] leading-none whitespace-nowrap">{sale.ref}</span>
        <span className="font-semibold break-words">{sale.kind === 'payment' ? 'Paid now' : whereOf(sale)}</span>
      </p>
      {tried ? <p className="mt-2 font-semibold">The kitchen may already have it. Check before you tell them.</p> : null}
      <TellKitchen kept={kept} />
      {canCancel ? (
        <div className="mt-2 -mb-2">
          <CancelOrder kept={kept} />
        </div>
      ) : null}
    </li>
  );
}
