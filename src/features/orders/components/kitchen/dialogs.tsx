'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatRupees } from '@/features/screen/loop';
import { METHOD_NAMES, PAY_METHODS } from '../../bill';
import type { BoardOrder, BoardTicket } from '../../contract';
import type { KitchenMove } from '../../schema';
import { newOrderSecret } from '../guest/order-api';
import { printSlip, usePrinter } from '../../print/printer';
import { ticketRows } from '../../print/slip';
import { PrinterError } from '../../print/transport';
import { orderName } from '../order-name';
import { CANCEL_REASONS, agoText, openLines, where } from './board-view';

/** A kitchen dialog: big targets, and Esc, the X or a tap outside closes it. */
export function KitchenDialog({ title, onClose, children }: { readonly title: string; readonly onClose: () => void; readonly children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} className="kds-dialog" onClose={onClose} onClick={(event) => event.target === ref.current && ref.current.close()} aria-labelledby="kds-dialog-title">
      <div className="kds-dialog-inside">
        <header>
          <h2 id="kds-dialog-title">{title}</h2>
          <button type="button" className="kds-close" onClick={() => ref.current?.close()} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

function CancelReasons({ number, onPick, onKeep }: { readonly number: number; readonly onPick: (reason: string) => void; readonly onKeep: () => void }) {
  return (
    <>
      <p className="kds-ask">Cancel order {number}? Pick what the guest is told. This can’t be undone.</p>
      <div className="kds-choices">
        {CANCEL_REASONS.map((reason) => (
          <button key={reason} type="button" className="kds-choice" onClick={() => onPick(reason)}>
            {reason}
          </button>
        ))}
        <button type="button" className="kds-button is-plain" onClick={onKeep}>
          Keep the order
        </button>
      </div>
    </>
  );
}

/** `key` names what was tapped, so a second tap on the same thing by accident is dropped. Answers whether it counted. */
export type Act = (key: string, move: KitchenMove, text: string) => boolean;

/** Another slip of the whole ticket, for one that was lost or came out badly. */
function PrintAgain({ ticket }: { readonly ticket: BoardTicket }) {
  const printer = usePrinter();
  const [said, setSaid] = useState('');
  const [pending, setPending] = useState(false);
  if (!printer) return null;
  const print = async (): Promise<void> => {
    setPending(true);
    setSaid('Sending it to the printer.');
    try {
      await printSlip(printer, ticketRows(ticket, openLines(ticket), { again: true }));
      setSaid('Sent to the printer.');
    } catch (error) {
      setSaid(error instanceof PrinterError ? error.message : 'The printer didn’t work. Try again.');
    }
    setPending(false);
  };
  return (
    <>
      <button type="button" className="kds-choice" disabled={pending} onClick={() => void print()}>
        Print the ticket again
      </button>
      <p className="kds-ask" role="status">
        {said}
      </p>
    </>
  );
}

/** Something is wrong with this order: a dish ran out, or it has to be cancelled. Both ask first. */
export function ProblemDialog({ ticket, onAct, onClose }: { readonly ticket: BoardTicket; readonly onAct: Act; readonly onClose: () => void }) {
  const [asking, setAsking] = useState<{ readonly kind: 'cancel' } | { readonly kind: 'out'; readonly lineId: string } | null>(null);
  const dish = asking?.kind === 'out' ? ticket.lines.find((line) => line.id === asking.lineId) : undefined;
  // Running out takes a dish off whatever its size, note or price, so it is asked about once.
  const dishes = openLines(ticket).filter((line, index, all) => all.findIndex((other) => other.itemId === line.itemId) === index);
  const finish = (move: KitchenMove, text: string): void => {
    if (onAct(ticket.id, move, text)) onClose();
  };
  return (
    <KitchenDialog title={`${orderName(ticket)}, ${where(ticket)}`} onClose={onClose}>
      {asking?.kind === 'cancel' ? (
        <CancelReasons number={ticket.number} onPick={(reason) => finish({ type: 'cancel', orderId: ticket.orderId, reason }, `Order ${ticket.number} cancelled.`)} onKeep={() => setAsking(null)} />
      ) : dish ? (
        <>
          <p className="kds-ask">Are you out of {dish.name}? It comes off this order, shows as sold out on every menu today, and the guest is told.</p>
          <div className="kds-choices">
            <button type="button" className="kds-button is-start" onClick={() => finish({ type: 'unavailable', lineId: dish.id }, `${dish.name} is sold out today.`)}>
              Yes, we’re out of it
            </button>
            <button type="button" className="kds-button is-plain" onClick={() => setAsking(null)}>
              No, go back
            </button>
          </div>
        </>
      ) : (
        <div className="kds-choices">
          {dishes.map((line) => (
            <button key={line.id} type="button" className="kds-choice" onClick={() => setAsking({ kind: 'out', lineId: line.id })}>
              We’re out of {line.name}
            </button>
          ))}
          <button type="button" className="kds-choice" onClick={() => setAsking({ kind: 'cancel' })}>
            Cancel the whole order
          </button>
          <PrintAgain ticket={ticket} />
        </div>
      )}
    </KitchenDialog>
  );
}

export type Shelf = 'ready' | 'unpaid' | 'finished';

const SHELVES: Readonly<Record<Shelf, { readonly title: string; readonly empty: string }>> = {
  ready: { title: 'Ready to hand over', empty: 'Nothing is waiting to be collected.' },
  unpaid: { title: 'Waiting for payment', empty: 'No one is waiting to pay.' },
  finished: { title: 'Finished', empty: 'Nothing has finished yet today.' },
};

function ShelfRow({ order, shelf, now, onAct }: { readonly order: BoardOrder; readonly shelf: Shelf; readonly now: number; readonly onAct: Act }) {
  const [asking, setAsking] = useState<'paid' | 'cancel' | null>(null);
  const { orderId, number } = order;
  const given = order.service === 'takeaway' ? 'Collected' : 'Served';
  const price = `₹${formatRupees(order.totalPaise / 100)}`;
  const act = (move: KitchenMove, text: string): void => {
    onAct('shelf', move, text);
  };
  if (asking === 'cancel') {
    return (
      <li className="kds-shelf-row is-asking">
        <CancelReasons number={number} onPick={(reason) => act({ type: 'cancel', orderId, reason }, `Order ${number} cancelled.`)} onKeep={() => setAsking(null)} />
      </li>
    );
  }
  if (asking === 'paid') {
    return (
      <li className="kds-shelf-row is-asking">
        <p className="kds-ask">
          Order {number}: how did they pay {price}?
        </p>
        <div className="kds-choices">
          {PAY_METHODS.map((method) => (
            <button key={method} type="button" className="kds-choice" onClick={() => act({ type: 'paid', orderId, amountPaise: order.totalPaise, method, key: newOrderSecret() }, `Order ${number} is paid.`)}>
              {METHOD_NAMES[method]}
            </button>
          ))}
          <button type="button" className="kds-button is-plain" onClick={() => setAsking(null)}>
            Not paid yet
          </button>
        </div>
      </li>
    );
  }
  return (
    <li className="kds-shelf-row">
      <span className="kds-number">
        {number}
        {order.ref ? <span className="kds-ref">{order.ref}</span> : null}
      </span>
      <span className="kds-where">
        <strong>{where(order)}</strong>
        {order.firstTable ? <span className="kds-was">Was {order.firstTable}</span> : null}
        {order.pickupName ? <span>{order.pickupName}</span> : null}
        <span>
          {shelf === 'unpaid' ? `${price}, ordered ` : shelf === 'ready' ? 'Ready ' : ''}
          {agoText(order.since, now)}
        </span>
      </span>
      <span className="kds-shelf-actions">
        {shelf === 'ready' ? (
          <>
            <button type="button" className="kds-button is-plain" onClick={() => act({ type: 'undo', lineIds: [...order.lineIds] }, `Order ${number} is back on the board.`)}>
              Bring back
            </button>
            <button type="button" className="kds-button is-done" onClick={() => act({ type: 'complete', orderId }, `Order ${number} ${given.toLowerCase()}.`)}>
              {given}
            </button>
          </>
        ) : shelf === 'finished' ? (
          <button type="button" className="kds-button is-plain" onClick={() => act({ type: 'reopen', orderId }, `Order ${number} is ready again.`)}>
            Bring back
          </button>
        ) : (
          <>
            <button type="button" className="kds-button is-plain" onClick={() => setAsking('cancel')}>
              Cancel
            </button>
            <button type="button" className="kds-button is-start" onClick={() => setAsking('paid')}>
              Mark paid
            </button>
          </>
        )}
      </span>
    </li>
  );
}

/** Orders out of the cook's way: ready, waiting for payment, or finished. */
export function ShelfDialog({ shelf, orders, now, onAct, onClose }: { readonly shelf: Shelf; readonly orders: readonly BoardOrder[]; readonly now: number; readonly onAct: Act; readonly onClose: () => void }) {
  const { title, empty } = SHELVES[shelf];
  return (
    <KitchenDialog title={title} onClose={onClose}>
      {orders.length === 0 ? (
        <p className="kds-ask">{empty}</p>
      ) : (
        <ul>
          {orders.map((order) => (
            <ShelfRow key={order.orderId} order={order} shelf={shelf} now={now} onAct={onAct} />
          ))}
        </ul>
      )}
    </KitchenDialog>
  );
}
