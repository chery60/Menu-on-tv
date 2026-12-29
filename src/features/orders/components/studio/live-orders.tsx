'use client';

import { ChevronDown } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Busy, card, Feedback, heading, kicker, primary, quiet } from '@/components/owner/ui';
import { Sheet } from '@/features/menu/components/sheet';
import { formatRupees } from '@/features/screen/loop';
import type { KitchenMove } from '../../schema';
import type { OrderingActions, OrderRow, OrdersToday } from '../../setup-contract';
import { CANCEL_REASONS, agoText, where } from '../kitchen/board-view';
import { groupOrders, isFinished, isOwed, stateText } from './order-groups';
import { useRun } from './use-run';

/** shortcut: the counter asks for the page again every few seconds; give it the kitchen's event stream if that gets slow or costly. */
const REFRESH_MS = 6_000;

/** The count and total cover the whole day; the list starts with the latest. */
const SHOWN_DONE = 20;

type Move = OrderingActions['moveOrderAction'];
const rupees = (paise: number): string => `₹${formatRupees(paise / 100)}`;
const owedPaise = (order: OrderRow): number => order.refundPaise ?? order.totalPaise;
const refund = (order: OrderRow): string => rupees(owedPaise(order));

/** Keeps the page current while someone is looking at it and nothing is open on top of it. */
function useFresh(paused: boolean): void {
  const router = useRouter();
  useEffect(() => {
    if (paused) return;
    const look = (): void => {
      if (!document.hidden) router.refresh();
    };
    const timer = setInterval(look, REFRESH_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [paused, router]);
}

function Dishes({ order }: { readonly order: OrderRow }) {
  return (
    <ul className="mt-2 space-y-0.5">
      {order.dishes.map((dish, index) => (
        <li key={index} className="break-words">
          <span className={dish.unavailable ? 'text-night-dim line-through' : ''}>{dish.text}</span>
          {dish.unavailable ? <span className="text-night-dim"> Ran out</span> : null}
          {dish.note ? <span className="block text-sm text-night-soft">Note: {dish.note}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Asks first: cancelling and money can't be taken back. */
function OrderSheet({ order, startWithCancel, move, onClose }: { readonly order: OrderRow; readonly startWithCancel: boolean; readonly move: Move; readonly onClose: () => void }) {
  const [cancelling, setCancelling] = useState(startWithCancel);
  const router = useRouter();
  const { pending, state, run } = useRun();
  const act = (next: KitchenMove): void =>
    run(async () => {
      const result = await move(next);
      // Refused because the order changed: show what it is now, since nothing refreshes while this is open.
      if (result.status === 'error') router.refresh();
      return result;
    }, onClose);
  return (
    <Sheet title={`Order ${order.number}, ${where(order)}`} onClose={onClose}>
      <p className="font-semibold">
        {stateText(order)}, {rupees(order.totalPaise)}
        {order.paid ? ', paid' : ''}
      </p>
      <Dishes order={order} />
      <div className="mt-5 grid gap-2 border-t border-hairline pt-5">
        {cancelling ? (
          <>
            <p className="font-semibold">Cancel order {order.number}? Pick what the guest is told.</p>
            {CANCEL_REASONS.map((reason) => (
              <button key={reason} type="button" className={`${quiet} h-auto! min-h-12 justify-start! py-2 text-left`} disabled={pending} onClick={() => act({ type: 'cancel', orderId: order.orderId, reason })}>
                {reason}
              </button>
            ))}
            <button type="button" className={`${primary}`} onClick={() => (startWithCancel ? onClose() : setCancelling(false))}>
              Keep the order
            </button>
          </>
        ) : (
          <>
            {order.refundDue ? (
              <>
                <p>Give the guest {refund(order)} back first. This can’t be undone here.</p>
                <button type="button" className={primary} disabled={pending} onClick={() => act({ type: 'refunded', orderId: order.orderId, amountPaise: owedPaise(order) })}>
                  <Busy pending={pending}>{refund(order)} given back</Busy>
                </button>
              </>
            ) : null}
            {order.paid ? null : (
              <button type="button" className={primary} disabled={pending} onClick={() => act({ type: 'paid', orderId: order.orderId, amountPaise: order.totalPaise })}>
                <Busy pending={pending}>{rupees(order.totalPaise)} paid</Busy>
              </button>
            )}
            {isFinished(order) ? null : (
              <button type="button" className={`${quiet} h-12`} onClick={() => setCancelling(true)}>
                Cancel this order
              </button>
            )}
          </>
        )}
      </div>
      <Feedback state={state} />
    </Sheet>
  );
}

function OrderCard({ order, now, move, onOpen, onMoved }: { readonly order: OrderRow; readonly now: number; readonly move: Move; readonly onOpen: (cancel: boolean) => void; readonly onMoved: (order: OrderRow) => void }) {
  const { pending, state, run } = useRun();
  const { orderId } = order;
  // One tap for handing over, since it has an Undo. Money and cancelling open the order and ask.
  const handOver = order.state === 'ready' && !order.refundDue;
  const opens = order.refundDue ? `Refund ${refund(order)}` : order.awaitingPayment ? 'Take payment' : null;
  return (
    <li className="flex flex-col border border-hairline bg-page p-4">
      <div className="flex items-start gap-3">
        <span className="tabular font-display text-[2.4rem] leading-none">{order.number}</span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold break-words">
            {where(order)}
            {order.pickupName ? `, ${order.pickupName}` : ''}
          </p>
          <p className="text-sm text-night-soft">
            {stateText(order)}, {agoText(order.placedAt, now)}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="tabular font-semibold">{rupees(order.totalPaise)}</p>
          <p className={`text-sm ${order.paid ? 'text-chutney-deep' : 'text-night-soft'}`}>{order.paid ? 'Paid' : 'Not paid'}</p>
        </div>
      </div>
      {order.test ? <p className={`${kicker} mt-2`}>Test order, not counted in today’s total</p> : null}
      {order.reason ? <p className="mt-2 text-sm text-night-soft">Guest was told: {order.reason}</p> : null}
      <Dishes order={order} />
      <div className="mt-auto flex gap-2 pt-4">
        {handOver ? (
          <button type="button" className={`${primary} flex-1`} disabled={pending} onClick={() => run(() => move({ type: 'complete', orderId }), () => onMoved(order))}>
            <Busy pending={pending}>{order.service === 'takeaway' ? 'Collected' : 'Served'}</Busy>
          </button>
        ) : opens ? (
          <button type="button" className={`${primary} flex-1`} onClick={() => onOpen(false)}>
            {opens}
          </button>
        ) : null}
        {isFinished(order) ? null : (
          <button type="button" className={`${quiet} h-12 ${handOver || opens ? '' : 'flex-1'}`} onClick={() => onOpen(order.paid || order.awaitingPayment)} aria-label={`${order.paid || order.awaitingPayment ? 'Cancel' : 'Pay or cancel'} order ${order.number}`}>
            {order.paid || order.awaitingPayment ? 'Cancel' : 'Pay or cancel'}
          </button>
        )}
      </div>
      <Feedback state={state.status === 'error' ? state : { status: 'idle' }} />
    </li>
  );
}

/** Today's orders at the counter, live, for owners and staff. */
export function LiveOrders({ orders, now, move }: { readonly orders: OrdersToday; readonly now: number; readonly move: Move }) {
  const [open, setOpen] = useState<{ readonly orderId: string; readonly cancel: boolean } | null>(null);
  const [last, setLast] = useState<OrderRow | null>(null);
  const [showAll, setShowAll] = useState(false);
  const back = useRun();
  useFresh(open !== null || back.pending);
  const groups = groupOrders(orders);
  const owed = orders.done.filter(isOwed).length;
  const order = [...orders.open, ...orders.done].find((entry) => entry.orderId === open?.orderId);
  const bringBack = (orderId: string): void => back.run(() => move({ type: 'reopen', orderId }), () => setLast(null));

  return (
    <section aria-labelledby="live-title" className="space-y-5">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="live-title" className={heading}>
          Orders now.
        </h2>
        <div role="status" className="flex items-center gap-3 text-sm">
          {last ? (
            <>
              Order {last.number} {last.service === 'takeaway' ? 'collected' : 'served'}.
              <button type="button" className={quiet} disabled={back.pending} onClick={() => bringBack(last.orderId)}>
                <Busy pending={back.pending}>Undo</Busy>
              </button>
            </>
          ) : null}
        </div>
      </div>
      <Feedback state={back.state.status === 'error' ? back.state : { status: 'idle' }} />
      {groups.length === 0 ? <p className={`${card} text-night-soft`}>No orders right now. New ones show here by themselves.</p> : null}
      {groups.map((group) => (
        <div key={group.id}>
          <h3 className="mb-2 font-semibold">
            {group.title} <span className="tabular text-night-dim">{group.orders.length}</span>
          </h3>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {group.orders.map((entry) => (
              <OrderCard key={entry.orderId} order={entry} now={now} move={move} onOpen={(cancel) => setOpen({ orderId: entry.orderId, cancel })} onMoved={(moved) => setLast(moved)} />
            ))}
          </ul>
        </div>
      ))}
      <details className={`${card} group`}>
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 font-semibold">
          Finished today
          <span className="tabular ml-auto text-right font-normal text-night-soft">
            {orders.completedCount === 1 ? '1 order' : `${orders.completedCount} orders`}, {rupees(orders.completedPaise)}
            {owed > 0 ? <strong className="block font-semibold text-night">{owed} not paid</strong> : null}
          </span>
          <ChevronDown className="size-5 shrink-0 group-open:rotate-180" aria-hidden="true" />
        </summary>
        {orders.done.length === 0 ? (
          <p className="mt-2 text-night-soft">Nothing has finished yet today.</p>
        ) : (
          <ul className="mt-3 divide-y divide-hairline border-t border-hairline">
            {(showAll ? orders.done : orders.done.slice(0, SHOWN_DONE)).map((entry) => (
              <li key={entry.orderId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {entry.number}, {where(entry)}
                    {entry.test ? ', test' : ''}
                  </p>
                  <p className="text-sm text-night-soft">
                    {stateText(entry)}, {rupees(entry.totalPaise)}
                    {isOwed(entry) ? <strong className="text-night">, not paid</strong> : null}
                    {entry.reason ? `. ${entry.reason}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                {isOwed(entry) ? (
                  <button type="button" className={quiet} onClick={() => setOpen({ orderId: entry.orderId, cancel: false })} aria-label={`Take payment for order ${entry.number}`}>
                    Take payment
                  </button>
                ) : null}
                {entry.canReopen ? (
                  <button type="button" className={quiet} disabled={back.pending} onClick={() => bringBack(entry.orderId)} aria-label={`Bring back order ${entry.number}`}>
                    Bring back
                  </button>
                ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {orders.done.length > SHOWN_DONE && !showAll ? (
          <button type="button" className={`${quiet} mt-3`} onClick={() => setShowAll(true)}>
            Show all {orders.done.length}
          </button>
        ) : null}
      </details>
      {order ? <OrderSheet key={order.orderId} order={order} startWithCancel={open?.cancel ?? false} move={move} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}
