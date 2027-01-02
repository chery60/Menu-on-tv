'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Busy, Feedback, primary, quiet, textLink } from '@/components/owner/ui';
import { closeSheet } from '@/features/menu/components/sheet';
import type { BillingActions, PaymentState } from '../../billing-contract';
import { counterNow, isAnswer, orKeep, paymentSale, saveSale, type OrKept, type SaleDraft } from '../../offline';
import { usePrinter } from '../../print/printer';
import { billRows } from '../../print/slip';
import type { OrderRow } from '../../setup-contract';
import { rupees } from '../guest/cart';
import { CarryOn, goTo, useCut } from '../offline/carry-on';
import { useCutWords } from '../offline/cut-words';
import { paidHereText } from '../offline/words';
import { orderName } from '../order-name';
import { tabIdOf } from '../studio/order-groups';
import { useChanges } from '../studio/show-changes';
import { movedText } from './still-owed';
import { reachable } from '../studio/use-fresh';
import { PaidHeading, PaymentSheet, type PayTo } from './payment-sheet';
import { useSlip } from './print';

function Paid({ bill, changePaise, loadSlip, onLeave, isOff }: { readonly bill: NonNullable<PaymentState['bill']>; readonly changePaise: number; readonly loadSlip: BillingActions['billSlipAction']; readonly onLeave: () => void; readonly isOff: boolean }) {
  const printer = usePrinter();
  const { pending, state, print } = useSlip();
  const load = async () => {
    const { slip } = await loadSlip(bill.billId);
    if (!slip) throw new Error('No such bill');
    return [billRows(slip)];
  };
  return (
    <>
      <PaidHeading title={`Paid, ${rupees(bill.totalPaise)}.`} detail={`Bill ${bill.number}`} changePaise={changePaise}>
        {(describedBy) => (
          <>
            <button type="button" aria-describedby={describedBy} className={primary} onClick={(event) => closeSheet(event.currentTarget)}>
              Done
            </button>
            {printer ? (
              <button type="button" className={`${quiet} h-12`} disabled={pending} onClick={() => void print(load)}>
                <Busy pending={pending}>Print the bill</Busy>
              </button>
            ) : null}
            <Link href={`/studio/bills/${bill.billId}`} onClick={onLeave} className={`${quiet} h-12`}>
              {printer ? 'Open the bill' : 'Open or print the bill'}
            </Link>
            {isOff ? null : (
              <Link href="/studio/orders/new" onClick={onLeave} className={`${quiet} h-12`}>
                New order
              </Link>
            )}
          </>
        )}
      </PaidHeading>
      <Feedback state={state} />
    </>
  );
}

function SavedHere({ slip, changePaise }: { readonly slip: string; readonly changePaise: number }) {
  return (
    <PaidHeading title={`Paid, slip ${slip}.`} detail="We got no answer, so it’s saved on this device and sent by itself. Don’t take it again." changePaise={changePaise}>
      {(describedBy) => (
        <button type="button" aria-describedby={describedBy} className={primary} onClick={(event) => closeSheet(event.currentTarget)}>
          Done
        </button>
      )}
    </PaidHeading>
  );
}

/** Closing or reloading the page now would lose the payment, so the browser asks first. */
const askFirst = (event: BeforeUnloadEvent): void => event.preventDefault();
async function onThisPage<T>(action: () => Promise<T>): Promise<T> {
  window.addEventListener('beforeunload', askFirst);
  try {
    return await action();
  } finally {
    window.removeEventListener('beforeunload', askFirst);
  }
}

/** Without an answer it may be recorded already. It is kept on this device and goes again with the same key, so nobody takes it twice. */
async function orSave<T>(action: () => Promise<T>, sale: SaleDraft): Promise<OrKept<T> & { readonly isHere?: boolean }> {
  try {
    return await orKeep(action, sale);
  } catch (error) {
    const saved = isAnswer(error) ? null : await saveSale(sale, { tried: true });
    if (!saved?.ok) throw error;
    return { kept: true, sale: saved.sale, isHere: true };
  }
}

interface TakePaymentProps {
  readonly title: string;
  /** What is still unpaid here, kept current by the page. */
  readonly orders: readonly OrderRow[];
  /** Those paid on this device and not recorded yet, with their slip. They aren't taken twice. */
  readonly slips: ReadonlyMap<string, string>;
  /** An order as the page has it now, paid or not. */
  readonly find?: (orderId: string) => OrderRow | undefined;
  readonly canDiscount: boolean;
  readonly payTo?: PayTo | null;
  readonly take: BillingActions['takePaymentAction'];
  readonly loadSlip: BillingActions['billSlipAction'];
  readonly onClose: () => void;
  /** Paid, and going to another page: this one stays behind it, so it lets go of the payment. */
  readonly onLeave: () => void;
  /** Ordering is off, so there is no new order to go to. */
  readonly isOff?: boolean;
}

/** Why an order that was here isn't any more. */
function goneText(order: OrderRow, now: OrderRow | undefined): string {
  const name = orderName({ number: order.number, ref: order.offline?.ref });
  if (!now) return `${name} isn’t to pay any more.`;
  if (now.paid) return `${name} was paid.`;
  if (now.state === 'cancelled') return `${name} was cancelled.`;
  if (now.state === 'closed') return `${name} was closed.`;
  return movedText({ number: order.number, ref: order.offline?.ref }, now.table);
}

/** Takes a payment on the live pages and makes the bill (MT-103, MT-113). One that gets no answer in a cut is kept on this device (MT-115). */
export function TakePayment({ title, orders, slips, find, canDiscount, payTo, take, loadSlip, onClose, onLeave, isOff = false }: TakePaymentProps) {
  const router = useRouter();
  const { isCut, canCarryOn } = useCut();
  const words = useCutWords();
  const changes = useChanges();
  const owing = orders.filter(({ orderId }) => !slips.has(orderId));
  const [seen, setSeen] = useState(orders);
  const unseen = orders.filter(({ orderId }) => !seen.some((order) => order.orderId === orderId));
  if (unseen.length > 0) setSeen([...seen, ...unseen]);
  const gone = seen.filter(({ orderId }) => !orders.some((order) => order.orderId === orderId));
  const paidIds = orders.filter(({ orderId }) => slips.has(orderId)).map(({ orderId }) => orderId);
  return (
    <PaymentSheet
      title={title}
      orders={owing.map((order) => ({ ...order, ref: order.offline?.ref }))}
      note={paidHereText(orders, slips)}
      canDiscount={canDiscount}
      payTo={payTo}
      changes={changes}
      tab={{ knownIds: orders.map(({ orderId }) => orderId), tableId: orders[0]?.tableId ?? null }}
      gone={gone.map((order) => goneText(order, find?.(order.orderId))).join(' ')}
      take={async (asked, changePaise): Promise<PaymentState & { readonly slip?: string }> => {
        changes.clear();
        // Left out on purpose, so we don't take them for a round staff haven't seen.
        const request = { ...asked, leftOutIds: [...asked.leftOutIds, ...paidIds] };
        const done = await onThisPage(() => orSave(() => take(request), paymentSale(request, orders, counterNow())));
        // There is internet: the page stays.
        if (done.kept && done.isHere) return { status: 'ok', slip: done.sale.sale.ref };
        if (done.kept) {
          goTo({ at: 'kept', ref: done.sale.sale.ref, changePaise });
          return { status: 'ok' };
        }
        if (done.result.status === 'ok') router.refresh();
        else changes.refused();
        return done.result;
      }}
      paid={({ bill, slip }, changePaise) => (bill ? <Paid bill={bill} changePaise={changePaise} loadSlip={loadSlip} onLeave={onLeave} isOff={isOff} /> : slip ? <SavedHere slip={slip} changePaise={changePaise} /> : <p role="status">Saved on this device. Don’t take it again.</p>)}
      // Always as high, so nothing moves under someone typing when the internet goes.
      foot={(orderIds, isTaking) => (
        <div className="flex min-h-11 flex-wrap items-center gap-x-4">
          {isTaking ? (
            <p role="status" className="font-semibold">
              Recording. Keep this page open.
            </p>
          ) : isCut ? (
            <>
              <strong className="font-semibold">{words.what}.</strong>
              {canCarryOn && owing.length > 0 ? <CarryOn place={{ at: 'pay', id: tabIdOf(owing[0]) }} className={`${textLink} inline-flex min-h-11 items-center`} /> : <span>Record it once it’s back.</span>}
            </>
          ) : orderIds ? (
            <Link href={`/studio/bills/amount?orders=${orderIds.join(',')}`} className={`${textLink} inline-flex min-h-11 items-center`}>
              Show or print the amount first
            </Link>
          ) : null}
        </div>
      )}
      onClose={() => {
        onClose();
        if (changes.stage !== 'none') void reachable().then((can) => can && router.refresh());
      }}
    />
  );
}
