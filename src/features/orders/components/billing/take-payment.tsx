'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Busy, Feedback, primary, quiet, textLink } from '@/components/owner/ui';
import { closeSheet } from '@/features/menu/components/sheet';
import type { BillingActions, PaymentState } from '../../billing-contract';
import { counterNow, orKeep, paymentSale } from '../../offline';
import { usePrinter } from '../../print/printer';
import { billRows } from '../../print/slip';
import type { OrderRow } from '../../setup-contract';
import { rupees } from '../guest/cart';
import { CarryOn, goTo, useCut } from '../offline/carry-on';
import { tabIdOf } from '../studio/order-groups';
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

interface TakePaymentProps {
  readonly title: string;
  /** What is still unpaid here, kept current by the page. */
  readonly orders: readonly OrderRow[];
  readonly canDiscount: boolean;
  readonly take: BillingActions['takePaymentAction'];
  readonly loadSlip: BillingActions['billSlipAction'];
  readonly onClose: () => void;
  /** Paid, and going to another page: this one stays behind it, so it lets go of the payment. */
  readonly onLeave: () => void;
}

/** Takes a payment on the live pages and makes the bill (MT-103, MT-113). One that gets no answer in a cut is kept on this device (MT-115). */
export function TakePayment({ title, orders, canDiscount, take, loadSlip, onClose, onLeave }: TakePaymentProps) {
  const router = useRouter();
  const { isCut, canCarryOn } = useCut();
  return (
    <PaymentSheet
      title={title}
      orders={orders.map((order) => ({ ...order, ref: order.offline?.ref }))}
      canDiscount={canDiscount}
      take={async (request, changePaise): Promise<PaymentState> => {
        const done = await orKeep(() => take(request), paymentSale(request, orders, counterNow()));
        if (done.kept) {
          goTo({ at: 'kept', ref: done.sale.sale.ref, changePaise });
          return { status: 'ok' };
        }
        // Recorded or refused, show what there is to pay now.
        router.refresh();
        return done.result;
      }}
      paid={({ bill }, changePaise) => (bill ? <Paid bill={bill} changePaise={changePaise} loadSlip={loadSlip} onLeave={onLeave} /> : <p role="status">Saved on this device. Don’t take it again.</p>)}
      // Always as high, so nothing moves under someone typing when the internet goes.
      foot={(orderIds) => (
        <div className="flex min-h-11 flex-wrap items-center gap-x-2">
          {isCut ? (
            <>
              <strong className="font-semibold">No internet.</strong>
              {canCarryOn && orders.length > 0 ? <CarryOn place={{ at: 'pay', id: tabIdOf(orders[0]) }} className={`${textLink} inline-flex min-h-11 items-center`} /> : <span>Record it once it’s back.</span>}
            </>
          ) : orderIds ? (
            <Link href={`/studio/bills/amount?orders=${orderIds.join(',')}`} className={`${textLink} inline-flex min-h-11 items-center`}>
              Show or print the amount first
            </Link>
          ) : null}
        </div>
      )}
      onClose={onClose}
    />
  );
}
