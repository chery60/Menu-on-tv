'use client';

import { Busy, card, Feedback, field, heading, label, primary } from '@/components/owner/ui';
import { BILL_LIMITS, type BillDetails } from '../../bill';
import type { BillingActions } from '../../billing-contract';
import { Toggle } from '../studio/controls';
import { useRun } from '../studio/use-run';

/** What every new bill says, and who may give a discount. */
export function BillSettings({ details, staffDiscounts, actions }: { readonly details: BillDetails; readonly staffDiscounts: boolean; readonly actions: Pick<BillingActions, 'saveBillDetailsAction' | 'setStaffDiscountsAction'> }) {
  const { pending, state, run } = useRun();
  return (
    <section aria-labelledby="bills-title" className={card}>
      <h2 id="bills-title" className={heading}>
        Bills.
      </h2>
      <p className="mt-1 text-night-soft">What new bills say, under your restaurant’s name. Bills don’t show GST details yet.</p>
      <form
        className="mt-4 max-w-sm space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const typed = new FormData(event.currentTarget);
          const text = (name: string): string => String(typed.get(name) ?? '');
          run(() => actions.saveBillDetailsAction({ address: text('address'), phone: text('phone'), footer: text('footer') }));
        }}
      >
        <div>
          <label htmlFor="bill-address" className={label}>
            Address
          </label>
          <textarea id="bill-address" name="address" rows={3} defaultValue={details.address} maxLength={BILL_LIMITS.address} className={`${field} h-auto! py-2`} />
        </div>
        <div>
          <label htmlFor="bill-phone" className={label}>
            Phone number
          </label>
          <input id="bill-phone" name="phone" type="tel" defaultValue={details.phone} maxLength={BILL_LIMITS.phone} className={field} />
        </div>
        <div>
          <label htmlFor="bill-footer" className={label}>
            Last line
          </label>
          <input id="bill-footer" name="footer" defaultValue={details.footer} maxLength={BILL_LIMITS.footer} placeholder="Thank you, come again." className={field} />
        </div>
        <button type="submit" className={primary} disabled={pending}>
          <Busy pending={pending}>Save</Busy>
        </button>
        <Feedback state={state} />
      </form>
      <ul className="mt-5 border-t border-hairline">
        <Toggle name="Staff can give discounts" line="Off, only owners can." on={staffDiscounts} action={actions.setStaffDiscountsAction} />
      </ul>
    </section>
  );
}
