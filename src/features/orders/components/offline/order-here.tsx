'use client';

import { useEffect, useRef, useState } from 'react';
import { Busy, Feedback, primary, quiet, textLink } from '@/components/owner/ui';
import { closeSheet } from '@/features/menu/components/sheet';
import type { CounterMenu, CounterState } from '../../counter-contract';
import { counterNow, orderSale, saveSale, type KeptSale } from '../../offline';
import { ClearOrder, OrderDesk } from '../counter/order-desk';
import { missingFrom, useOrderDraft } from '../counter/use-order-draft';
import { plural, priceCart } from '../guest/cart';
import { useRun } from '../studio/use-run';
import { settle } from './use-place';
import { unsavedText } from './words';

/** The table's payment, or the order's own: by its reference, as its secret is never in an address. */
const payPlace = ({ sale }: KeptSale) => ({ at: 'pay', id: sale.kind === 'order' && sale.table ? sale.table.id : sale.ref }) as const;

/** The counter in a cut (MT-115): the live one's desk, and the order is kept on this device. `wasSent`: it went out once and got no answer. */
export function OrderHere({ menu, wasSent }: { readonly menu: CounterMenu; readonly wasSent: boolean }) {
  const { typed, change, startAgain } = useOrderDraft(true);
  const { cart, destination, secret } = typed;
  const [clearing, setClearing] = useState<string | null>(null);
  const { pending, state, run } = useRun();
  const panel = useRef<HTMLDivElement>(null);
  const priced = priceCart(cart, menu);
  const missing = missingFrom(typed, priced.blocked);
  useEffect(() => {
    // In braces: newer browsers give back a promise, which React would take for a clean-up.
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const save = (thenPay: boolean): void =>
    run(async (): Promise<CounterState> => {
      const sale = orderSale(cart, menu, { secret, service: destination.service, tableId: destination.tableId || null, pickupName: destination.name, now: counterNow() });
      if (!sale) return { status: 'error', message: 'This order isn’t saved. Check the dishes and the table, then try again.' };
      const saved = await saveSale(sale, { tried: wasSent });
      // Everything typed stays, so nobody can take it for saved.
      if (!saved.ok) return { status: 'error', message: unsavedText(saved.message) };
      closeSheet(panel.current);
      startAgain();
      settle(thenPay ? payPlace(saved.sale) : { at: 'kept', ref: saved.sale.sale.ref, changePaise: 0 });
      return { status: 'ok' };
    });

  const clear = (): void => {
    if (wasSent) setClearing('The kitchen may already have this order. Look in Orders before you clear it.');
    else if (priced.dishes > 1) setClearing(`Take all ${priced.dishes} dishes off?`);
    else startAgain();
  };

  return (
    <div className="pb-20 lg:pb-0">
      <button type="button" className={`${textLink} -mt-2 min-h-11 text-sm`} onClick={() => settle(null)}>
        Back
      </button>
      <h1 className="mb-4 font-display text-[2rem] leading-tight sm:text-[2.4rem]">New order.</h1>
      {wasSent ? <p className="mb-4 border-l-4 border-masala bg-masala-soft p-4 font-semibold">This order was sent once and got no answer, so the kitchen may already have it. Save it as it is. For more dishes, take another order.</p> : null}
      <OrderDesk
        menu={menu}
        cart={cart}
        priced={priced}
        onCart={(next) => {
          setClearing(null);
          change({ cart: next });
        }}
        busy={pending}
        destination={destination}
        onDestination={(next) => change({ destination: next })}
        totalPaise={priced.totalPaise}
        title="New order"
        bar={cart.length > 0 ? `Check the order, ${plural(priced.dishes, 'dish', 'dishes')}` : null}
        barClass="bottom-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))]!"
        panel={panel}
        clear={
          cart.length === 0 ? null : (
            <ClearOrder
              asking={clearing}
              onAsk={clear}
              onClear={() => {
                setClearing(null);
                closeSheet(panel.current);
                startAgain();
              }}
              onKeep={() => setClearing(null)}
            />
          )
        }
      >
        <button type="button" className={`${primary} w-full disabled:cursor-not-allowed`} disabled={pending || missing !== null} onClick={() => save(false)}>
          <Busy pending={pending}>Save the order</Busy>
        </button>
        <button type="button" className={`${quiet} mt-2 h-12! w-full disabled:cursor-not-allowed`} disabled={pending || missing !== null} onClick={() => save(true)}>
          Save and take payment
        </button>
        {missing && cart.length > 0 ? <p className="mt-2 text-sm text-night-soft">{missing}</p> : null}
        <Feedback state={state} />
      </OrderDesk>
    </div>
  );
}
