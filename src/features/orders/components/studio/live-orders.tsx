'use client';

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Busy, card, Feedback, heading, kicker, primary, quiet, textLink } from '@/components/owner/ui';
import { Sheet } from '@/features/menu/components/sheet';
import { formatRupees } from '@/features/screen/loop';
import { METHOD_NAMES, PAY_METHODS } from '../../bill';
import type { BillingActions } from '../../billing-contract';
import { useSales } from '../../offline';
import type { KitchenMove } from '../../schema';
import type { OrderingActions, OrderRow, OrdersToday } from '../../setup-contract';
import type { Upi } from '../../upi';
import { TabsToPay } from '../billing/tabs-to-pay';
import { TakePayment } from '../billing/take-payment';
import { newOrderSecret } from '../guest/order-api';
import { CANCEL_REASONS, agoText, where } from '../kitchen/board-view';
import { usePaidHere } from '../offline/use-paid-here';
import { BEING_PAID, paidHereText, paidLabel, paidText, toCorrect } from '../offline/words';
import { orderName, orderNames } from '../order-name';
import { soldOfflineText } from '../sold-offline';
import { groupOrders, isFinished, isOwed, isUrgent, stateText, tabIdOf, unpaidTabs, type OrderGroup, type Tab } from './order-groups';
import { saySaved, useSaved } from './saved-order';
import { useFresh } from './use-fresh';
import { useRun } from './use-run';

/** The count and total cover the whole day; the list starts with the latest. */
const SHOWN_DONE = 20;

type Move = OrderingActions['moveOrderAction'];
const rupees = (paise: number): string => `₹${formatRupees(paise / 100)}`;
const owedPaise = (order: OrderRow): number => order.refundPaise ?? order.totalPaise;
const refund = (order: OrderRow): string => rupees(owedPaise(order));
/** With the reference on its paper, when it was taken without internet. */
const named = ({ number, offline }: OrderRow) => ({ number, ref: offline?.ref });
const noteOf = ({ placedAt, offline }: OrderRow, timeZone: string, saysSold?: boolean): string => (offline ? soldOfflineText({ ...offline, soldAt: placedAt }, timeZone, saysSold) : '');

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
function OrderSheet({ order, paidSlip, canChange, startWithCancel, move, onPay, onClose }: { readonly order: OrderRow; readonly paidSlip: string | undefined; /** Its dishes: not while a payment for them waits on this device. */ readonly canChange: boolean; readonly startWithCancel: boolean; readonly move: Move; readonly onPay: () => void; readonly onClose: () => void }) {
  // With the way it was given, so another way after a lost reply is refused instead of passing for the first.
  const [key] = useState(newOrderSecret);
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
    <Sheet title={`${orderName(named(order))}, ${where(order)}`} held={pending} onClose={onClose}>
      <p className="font-semibold">
        {stateText(order)}, {rupees(order.totalPaise)}
        {order.paid ? ', paid' : paidSlip ? `, ${paidText(paidSlip)}` : ''}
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
                <p>Give the guest {refund(order)} back first, then say how you gave it. This can’t be undone.</p>
                <div className="flex gap-2">
                  {PAY_METHODS.map((method) => (
                    <button key={method} type="button" className={`${primary} flex-1`} disabled={pending} onClick={() => act({ type: 'refunded', orderId: order.orderId, amountPaise: owedPaise(order), method, key: `${key}-${method}` })}>
                      {METHOD_NAMES[method]}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
            {order.paid || paidSlip || order.test ? null : (
              <button type="button" className={primary} onClick={onPay}>
                Take payment
              </button>
            )}
            {isFinished(order) || order.paid || order.test ? null : !canChange ? (
              <p className="text-sm">{paidSlip === BEING_PAID ? 'It’s being paid' : 'Its payment waits'} on this device, so its dishes can’t change. For more food, take a new order.</p>
            ) : (
              <Link href={`/studio/orders/new?order=${order.orderId}`} onClick={onClose} className={`${quiet} h-12`}>
                Add or take off dishes
              </Link>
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

function OrderCard({ order, note, paidSlip, now, move, onOpen, onPay, onMoved }: { readonly order: OrderRow; /** What was odd about a sale made without internet. */ readonly note: string; readonly paidSlip: string | undefined; readonly now: number; readonly move: Move; readonly onOpen: (cancel: boolean) => void; readonly onPay: () => void; readonly onMoved: (order: OrderRow) => void }) {
  const { pending, state, run } = useRun();
  const { orderId } = order;
  // One tap for handing over, since it has an Undo. Money and cancelling open the order and ask.
  const handOver = order.state === 'ready' && !order.refundDue;
  // A table pays from "Tables to pay", all its rounds together.
  const canPay = !order.paid && !paidSlip && !order.test && !isFinished(order) && !order.awaitingPayment && order.tableId === null;
  // It leaves with the guest, so the money comes first.
  const payFirst = handOver && canPay;
  const opens = order.refundDue ? { text: `Refund ${refund(order)}`, act: () => onOpen(false) } : order.awaitingPayment && !paidSlip ? { text: 'Take payment', act: onPay } : null;
  return (
    <li className="flex flex-col border border-hairline bg-page p-4">
      <div className="flex items-start gap-3">
        <span className="tabular font-display text-[2.4rem] leading-none">
          {order.number}
          {order.offline ? <span className="mt-1.5 block font-brand-mono text-[0.85rem] font-semibold">{order.offline.ref}</span> : null}
        </span>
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
          <p className={`text-sm ${order.paid || paidSlip ? 'text-chutney-deep' : payFirst ? 'font-bold text-night' : 'text-night-soft'}`}>{order.paid ? 'Paid' : paidSlip ? paidLabel(paidSlip) : 'Not paid'}</p>
        </div>
      </div>
      {order.test ? <p className={`${kicker} mt-2`}>Test order, not counted in today’s total</p> : null}
      {order.reason ? <p className="mt-2 text-sm text-night-soft">Guest was told: {order.reason}</p> : null}
      <Dishes order={order} />
      {note ? <p className="mt-2 text-sm">Sold without internet. {note}</p> : null}
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        {payFirst ? (
          <button type="button" className={`${primary} flex-1 basis-full`} onClick={onPay} aria-label={`Take payment for order ${order.number}`}>
            Take payment
          </button>
        ) : null}
        {handOver ? (
          <button type="button" className={`${payFirst ? `${quiet} h-12` : primary} flex-1`} disabled={pending} onClick={() => run(() => move({ type: 'complete', orderId }), () => onMoved(order))}>
            <Busy pending={pending}>{order.service === 'takeaway' ? 'Collected' : 'Served'}</Busy>
          </button>
        ) : opens ? (
          <button type="button" className={`${primary} flex-1`} onClick={opens.act}>
            {opens.text}
          </button>
        ) : null}
        {canPay && !payFirst ? (
          <button type="button" className={`${quiet} h-12 flex-1`} onClick={onPay} aria-label={`Take payment for order ${order.number}`}>
            Take payment
          </button>
        ) : null}
        {isFinished(order) ? null : (
          <button type="button" className={order.paid ? `${textLink} min-h-12 px-2 text-sm` : `${quiet} h-12 ${handOver || opens || canPay ? '' : 'flex-1'}`} onClick={() => onOpen(order.paid)} aria-label={`${order.paid ? 'Cancel' : 'Change'} order ${order.number}`}>
            {order.paid ? 'Cancel order' : 'Change'}
          </button>
        )}
      </div>
      <Feedback state={state.status === 'error' ? state : { status: 'idle' }} />
    </li>
  );
}

interface LiveOrdersProps {
  readonly orders: OrdersToday;
  /** When we read `orders`, by our clock. */
  readonly now: number;
  readonly timeZone: string;
  readonly move: Move;
  readonly take: BillingActions['takePaymentAction'];
  readonly loadSlip: BillingActions['billSlipAction'];
  readonly canDiscount: boolean;
  /** Where guests can pay by UPI, for the code in the payment sheet. */
  readonly upi?: Upi | null;
  /** Open the payment for this order's table, or for the order, straight away. */
  readonly payFor: string | null;
}

/** Today's orders at the counter, live, for owners and staff. */
export function LiveOrders({ orders, now, timeZone, move, take, loadSlip, canDiscount, upi, payFor }: LiveOrdersProps) {
  const router = useRouter();
  const tabs = unpaidTabs(orders);
  const [paying, setPaying] = useState<(Pick<Tab, 'id' | 'title'> & { /** Of the payment recorded in its sheet. */ readonly key?: string }) | null>(() => tabs.find((tab) => tab.orders.some((order) => order.orderId === payFor)) ?? null);
  const pay = (order: OrderRow): void => {
    setOpen(null);
    setPaying(tabs.find((tab) => tab.id === tabIdOf(order)) ?? null);
  };
  const [open, setOpen] = useState<{ readonly orderId: string; readonly cancel: boolean } | null>(null);
  const [last, setLast] = useState<OrderRow | null>(null);
  const saved = useSaved();
  const [showAll, setShowAll] = useState(false);
  const back = useRun();
  const isBusy = open !== null || paying !== null || back.pending;
  useFresh(isBusy);
  // Taken on this device and still on its way to us: nobody should take it twice.
  const slips = usePaidHere(now, isBusy, paying?.key);
  const corrects = toCorrect(useSales().all);
  /** A table goes on paying for what it ordered since. */
  const toPay = (tab: Tab) => {
    const owing = tab.orders.filter(({ orderId }) => !slips.has(orderId));
    const orders = owing.length > 0 ? owing : tab.orders;
    const paid = [...new Set(orders.map(({ orderId }) => slips.get(orderId)))];
    const odd = [...new Set(orders.map((entry) => noteOf(entry, timeZone, true)).filter(Boolean))];
    return {
      id: tab.id,
      title: tab.title,
      detail: orderNames(orders.map(named)),
      note: [...odd, owing.length > 0 ? paidHereText(tab.orders, slips) : ''].filter(Boolean).join(' '),
      totalPaise: orders.reduce((sum, { totalPaise }) => sum + totalPaise, 0),
      paidSlip: owing.length > 0 ? undefined : paid.includes(BEING_PAID) ? BEING_PAID : paid.join(', '),
    };
  };
  const tables = tabs.filter((tab) => tab.orders[0].tableId !== null).map(toPay);
  const owingTables = tables.filter(({ paidSlip }) => !paidSlip).length;
  const groups = groupOrders(orders);
  const owed = orders.done.filter((entry) => isOwed(entry) && !slips.has(entry.orderId)).length;
  const find = (orderId: string | undefined): OrderRow | undefined => [...orders.open, ...orders.done].find((entry) => entry.orderId === orderId);
  const order = find(open?.orderId);
  // As it is now: it may have been paid since. A table still pays, from "Tables to pay".
  const lastOwes = last !== null && last.tableId === null && !last.test && !slips.has(last.orderId) && !(find(last.orderId) ?? last).paid;
  const handedOver = (moved: OrderRow): void => {
    saySaved(null);
    setLast(moved);
  };
  const section = (group: OrderGroup) => (
    <div key={group.id}>
      <h3 className="mb-2 font-semibold">
        {group.title} <span className="tabular text-night-dim">{group.orders.length}</span>
      </h3>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {group.orders.map((entry) => (
          <OrderCard key={entry.orderId} order={entry} note={noteOf(entry, timeZone)} paidSlip={slips.get(entry.orderId)} now={now} move={move} onOpen={(cancel) => setOpen({ orderId: entry.orderId, cancel })} onPay={() => pay(entry)} onMoved={handedOver} />
        ))}
      </ul>
    </div>
  );
  const bringBack = (orderId: string): void => back.run(() => move({ type: 'reopen', orderId }), () => setLast(null));

  return (
    <section aria-labelledby="live-title" className="space-y-5">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="live-title" className={heading}>
          Orders now.
        </h2>
        <div role="status" className="flex items-center gap-3 text-sm">
          {saved ? (
            <span className="font-semibold">
              Order {saved.number} saved, {rupees(saved.totalPaise)}.
            </span>
          ) : last ? (
            <>
              Order {last.number} {last.service === 'takeaway' ? 'collected' : 'served'}
              {lastOwes ? `, ${rupees(last.totalPaise)} not paid` : ''}.
              <button type="button" className={quiet} disabled={back.pending} onClick={() => bringBack(last.orderId)}>
                <Busy pending={back.pending}>Undo</Busy>
              </button>
            </>
          ) : null}
        </div>
      </div>
      <Feedback state={back.state.status === 'error' ? back.state : { status: 'idle' }} />
      {groups.length === 0 ? <p className={`${card} text-night-soft`}>No orders right now. New ones show here by themselves.</p> : null}
      {groups.filter(isUrgent).map(section)}
      {tables.length > 0 ? (
        <div>
          <h3 className="mb-2 font-semibold">
            Tables to pay {owingTables > 0 ? <span className="tabular text-night-dim">{owingTables}</span> : null}
          </h3>
          <TabsToPay tabs={tables} onPay={(id) => setPaying(tabs.find((tab) => tab.id === id) ?? null)} />
        </div>
      ) : null}
      {groups.filter((group) => !isUrgent(group)).map(section)}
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
                    {entry.offline ? `${entry.number}, ${entry.offline.ref}` : entry.number}, {where(entry)}
                    {entry.test ? ', test' : ''}
                  </p>
                  <p className="text-sm text-night-soft">
                    {stateText(entry)}, {rupees(entry.totalPaise)}
                    {isOwed(entry) ? slips.has(entry.orderId) ? <span className="text-chutney-deep">, {paidText(slips.get(entry.orderId) ?? BEING_PAID)}</span> : <strong className="text-night">, not paid</strong> : null}
                    {entry.reason ? `. ${entry.reason}` : ''}
                  </p>
                  {noteOf(entry, timeZone) ? <p className="mt-0.5 text-sm">{noteOf(entry, timeZone, true)}</p> : null}
                </div>
                <div className="flex flex-wrap gap-2">
                {isOwed(entry) && !slips.has(entry.orderId) ? (
                  <button type="button" className={quiet} onClick={() => pay(entry)} aria-label={`Take payment for order ${entry.number}`}>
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
      {order ? <OrderSheet key={order.orderId} order={order} paidSlip={slips.get(order.orderId)} canChange={!slips.has(order.orderId) || corrects.has(order.orderId)} startWithCancel={open?.cancel ?? false} move={move} onPay={() => pay(order)} onClose={() => setOpen(null)} /> : null}
      {paying ? (
        <TakePayment
          key={paying.id}
          title={`Payment, ${paying.title}`}
          orders={tabs.find((tab) => tab.id === paying.id)?.orders ?? []}
          slips={slips}
          find={find}
          canDiscount={canDiscount}
          payTo={upi ? { upi, timeZone } : null}
          take={(request) => {
            setPaying({ ...paying, key: request.key });
            return take(request);
          }}
          loadSlip={loadSlip}
          // Opened by its address, it closes with it, so a reload doesn't open it again.
          onClose={() => (payFor ? router.replace('/studio/orders', { scroll: false }) : setPaying(null))}
          onLeave={() => setPaying(null)}
        />
      ) : null}
    </section>
  );
}
