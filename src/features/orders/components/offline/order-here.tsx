'use client';

import { useEffect, useRef, useState } from 'react';
import { Busy, Feedback, primary, quiet, textLink } from '@/components/owner/ui';
import { closeSheet } from '@/features/menu/components/sheet';
import type { CounterMenu, CounterState } from '../../counter-contract';
import { counterNow, orderSale, saveSale, useInternet, type KeptSale } from '../../offline';
import { ClearOrder, OrderDesk } from '../counter/order-desk';
import { missingFrom, useOrderDraft } from '../counter/use-order-draft';
import { plural, priceCart } from '../guest/cart';
import { useRun } from '../studio/use-run';
import { useCutWords } from './cut-words';
import { settle } from './use-place';
import { unsavedText } from './words';

/** The table's payment, or the order's own: by its reference, as its secret is never in an address. */
const payPlace = ({ sale }: KeptSale) => ({ at: 'pay', id: sale.kind === 'order' && sale.table ? sale.table.id : sale.ref }) as const;

/** The counter in a cut (MT-115): the live one's desk, and the order is kept on this device. */
export function OrderHere({ menu }: { readonly menu: CounterMenu }) {
  const online = useInternet();
  const words = useCutWords();
  const { typed, change, startAgain } = useOrderDraft(null);
  const { cart, destination, secret, maybeSent } = typed;
  const [clearing, setClearing] = useState<string | null>(null);
  const { pending, state, run } = useRun();
  const panel = useRef<HTMLDivElement>(null);
  const priced = priceCart(cart, menu);
  const missing = missingFrom(typed, priced.blocked);
  /** It may be with us, so it is kept as it was sent or not at all. */
  const mustWait = maybeSent && missing !== null;
  useEffect(() => {
    // In braces: newer browsers give back a promise, which React would take for a clean-up.
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const save = (thenPay: boolean): void =>
    run(async (): Promise<CounterState> => {
      const sale = orderSale(cart, menu, { secret, service: destination.service, tableId: destination.tableId || null, pickupName: destination.name, now: counterNow() });
      if (!sale) return { status: 'error', message: 'This order isn’t saved. Check the dishes and the table, then try again.' };
      const saved = await saveSale(sale, { tried: maybeSent });
      // Everything typed stays, so nobody can take it for saved.
      if (!saved.ok) return { status: 'error', message: unsavedText(saved.message) };
      closeSheet(panel.current);
      startAgain();
      settle(thenPay ? payPlace(saved.sale) : { at: 'kept', ref: saved.sale.sale.ref, changePaise: 0 });
      return { status: 'ok' };
    });

  const clear = (): void => {
    if (maybeSent) setClearing('The kitchen may already have this order. Ask them before you clear it.');
    else if (priced.dishes > 1) setClearing(`Take all ${priced.dishes} dishes off?`);
    else startAgain();
  };

  return (
    <div className="pb-20 lg:pb-0">
      <button type="button" className={`${textLink} -mt-2 min-h-11 text-sm`} onClick={() => settle(null)}>
        Back
      </button>
      <h1 className="mb-4 font-display text-[2rem] leading-tight outline-none sm:text-[2.4rem]">New order.</h1>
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
        totalPaise={maybeSent && priced.blocked ? null : priced.totalPaise}
        lock={!maybeSent ? null : mustWait ? `This order may already be with the kitchen. ${priced.blocked ? 'A dish in it' : 'Its table'} isn’t on this device’s menu now, so it has to wait for ${words.waitsFor}.` : 'This order may already be with the kitchen, so save it as it is. For more dishes, take another order.'}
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
        {mustWait ? (
          online ? (
            // A plain link: the live page brings the order back from this tab.
            <a href="/studio/orders/new" className={`${primary} w-full`}>
              Send it in Orders
            </a>
          ) : (
            <p className="font-semibold">It stays here. Send it again in Orders once {words.isBack}.</p>
          )
        ) : (
          <>
            <button type="button" className={`${primary} w-full disabled:cursor-not-allowed`} disabled={pending || missing !== null} onClick={() => save(false)}>
              <Busy pending={pending}>Save the order</Busy>
            </button>
            <button type="button" className={`${quiet} mt-2 h-12! w-full disabled:cursor-not-allowed`} disabled={pending || missing !== null} onClick={() => save(true)}>
              Save and take payment
            </button>
          </>
        )}
        {missing && !maybeSent && cart.length > 0 ? <p className="mt-2 text-sm text-night-soft">{missing}</p> : null}
        <Feedback state={state} />
      </OrderDesk>
    </div>
  );
}
