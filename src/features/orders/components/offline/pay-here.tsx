'use client';

import type { ActionState } from '@/app/studio/action-state';
import { Feedback, textLink } from '@/components/owner/ui';
import { amountSlip, counterNow, paymentSale, saveSale, useSales, useSnapshot, type TabHere } from '../../offline';
import { billRows } from '../../print/slip';
import { PaymentSheet } from '../billing/payment-sheet';
import { settle } from './use-place';
import { usePaper } from './use-paper';
import { unsavedText, withRefs } from './words';

/** The counter's payment sheet, with the payment kept on this device (MT-115). */
export function PayHere({ tab }: { readonly tab: TabHere }) {
  const snapshot = useSnapshot();
  const { all } = useSales();
  const { pending, state, paper, print } = usePaper();
  return (
    <PaymentSheet
      title={`Payment, ${tab.title}`}
      orders={tab.orders}
      canDiscount={snapshot?.canDiscount ?? false}
      payTo={snapshot?.upi ? { upi: snapshot.upi, timeZone: snapshot.timeZone } : null}
      take={async (request, changePaise): Promise<ActionState> => {
        const saved = await saveSale(paymentSale(request, tab.orders, counterNow()));
        if (!saved.ok) return { status: 'error', message: unsavedText(saved.message) };
        settle({ at: 'kept', ref: saved.sale.sale.ref, changePaise });
        return { status: 'ok' };
      }}
      // It is said on the page, with its slip.
      paid={() => null}
      foot={(orderIds) => (
        <div className="min-h-11">
          {orderIds && snapshot ? (
            <button type="button" className={`${textLink} min-h-11`} disabled={pending} onClick={() => void print([billRows(withRefs(amountSlip(snapshot, tab.orders.filter(({ orderId }) => orderIds.includes(orderId)), counterNow()), snapshot, all))])}>
              Print the amount first
            </button>
          ) : null}
          <Feedback state={state} />
          {paper}
        </div>
      )}
      onClose={() => settle(null)}
    />
  );
}
