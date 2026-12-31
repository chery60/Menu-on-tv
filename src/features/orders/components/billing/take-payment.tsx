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
import { paidHereText } from '../offline/words';
import { tabIdOf } from '../studio/order-groups';
import { ShowChanges } from '../studio/show-changes';
import { reachable } from '../studio/use-fresh';
import { PaidHeading, PaymentSheet } from './payment-sheet';
import { useSlip } from './print';

function Paid({ bill, changePaise, loadSlip, onLeave }: { readonly bill: NonNullable<PaymentState['bill']>; readonly changePaise: number; readonly loadSlip: BillingActions['billSlipAction']; readonly onLeave: () => void }) {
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
            <Link href="/studio/orders/new" onClick={onLeave} className={`${quiet} h-12`}>
              New order
            </Link>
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
  readonly canDiscount: boolean;
  readonly take: BillingActions['takePaymentAction'];
  readonly loadSlip: BillingActions['billSlipAction'];
  readonly onClose: () => void;
  /** Paid, and going to another page: this one stays behind it, so it lets go of the payment. */
  readonly onLeave: () => void;
}

/** Takes a payment on the live pages and makes the bill (MT-103, MT-113). One that gets no answer in a cut is kept on this device (MT-115). */
export function TakePayment({ title, orders, slips, canDiscount, take, loadSlip, onClose, onLeave }: TakePaymentProps) {
  const router = useRouter();
  const { isCut, canCarryOn } = useCut();
  /** Refused, so what is listed here may be behind. It isn't asked for by itself: a refresh that fails would take what is typed along. */
  const [isRefused, setIsRefused] = useState(false);
  const owing = orders.filter(({ orderId }) => !slips.has(orderId));
  const paidIds = orders.filter(({ orderId }) => slips.has(orderId)).map(({ orderId }) => orderId);
  return (
    <PaymentSheet
      title={title}
      orders={owing.map((order) => ({ ...order, ref: order.offline?.ref }))}
      note={paidHereText(orders, slips)}
      canDiscount={canDiscount}
      take={async (asked, changePaise): Promise<PaymentState & { readonly slip?: string }> => {
        setIsRefused(false);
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
        else setIsRefused(true);
        return done.result;
      }}
      paid={({ bill, slip }, changePaise) => (bill ? <Paid bill={bill} changePaise={changePaise} loadSlip={loadSlip} onLeave={onLeave} /> : slip ? <SavedHere slip={slip} changePaise={changePaise} /> : <p role="status">Saved on this device. Don’t take it again.</p>)}
      // Always as high, so nothing moves under someone typing when the internet goes.
      foot={(orderIds, isTaking) => (
        <div className="flex min-h-11 flex-wrap items-center gap-x-4">
          {isRefused && !isTaking && !isCut ? <ShowChanges /> : null}
          {isTaking ? (
            <p role="status" className="font-semibold">
              Recording. Keep this page open.
            </p>
          ) : isCut ? (
            <>
              <strong className="font-semibold">No internet.</strong>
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
        if (isRefused) void reachable().then((can) => can && router.refresh());
      }}
    />
  );
}
