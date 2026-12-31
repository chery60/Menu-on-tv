'use client';

import { TriangleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { aboveTabBar, Busy, Feedback, primary, quiet } from '@/components/owner/ui';
import { closeSheet } from '@/features/menu/components/sheet';
import { withoutLines } from '../../amend';
import type { CounterActions, CounterMenu, CounterOrder as OpenOrder, CounterSent, CounterState } from '../../counter-contract';
import { counterNow, orderSale, orKeep } from '../../offline';
import { plural, priceCart, rupees, toOrder } from '../guest/cart';
import { CarryOn, goTo, useAtWork, useCut } from '../offline/carry-on';
import type { Place } from '../offline/place';
import { saySaved } from '../studio/saved-order';
import { useFresh } from '../studio/use-fresh';
import { useRun } from '../studio/use-run';
import { ClearOrder, OrderDesk } from './order-desk';
import { missingFrom, useOrderDraft } from './use-order-draft';

/** Prices, sold out and the kitchen's state while an order is being taken. */
const MENU_REFRESH_MS = 20_000;

const WARNINGS: Readonly<Record<NonNullable<CounterMenu['warning']>, string>> = {
  'no-display': 'No kitchen display is on. The order is kept and shows when one is opened, so tell the kitchen yourself.',
  full: 'The kitchen is full and guests are asked to hold on. You can still send orders; tell the guest it may take a while.',
};

interface CounterOrderProps {
  readonly menu: CounterMenu;
  readonly order: OpenOrder | null;
  readonly actions: CounterActions;
}

interface Sent extends CounterSent {
  /** An earlier try had already gone through, and staff changed something after it. */
  readonly older: boolean;
}

/** Staff take an order at the counter, or add dishes to one (MT-111). */
export function CounterOrder({ menu, order, actions }: CounterOrderProps) {
  const router = useRouter();
  const { typed, change, startAgain } = useOrderDraft(order === null);
  const { cart, destination, secret, isRestored } = typed;
  const [removed, setRemoved] = useState<readonly string[]>([]);
  /** What to ask before the dishes go, or null. */
  const [clearing, setClearing] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  /** Everything different that was sent with this secret and may have gone through: what the server refused did not. */
  const tries = useRef<ReadonlySet<string>>(new Set());
  /** A try got no answer. */
  const [isLost, setIsLost] = useState(false);
  const { pending, state, run } = useRun();
  /** What was answered about an order that is gone. */
  const [past, setPast] = useState(state);
  const panel = useRef<HTMLDivElement>(null);
  useFresh(pending, MENU_REFRESH_MS);
  const { isCut, canCarryOn } = useCut();
  const place: Place | null = order ? null : { at: 'order', sent: isLost };
  useAtWork(place);

  const priced = priceCart(cart, menu);
  // What the kitchen has started since can't come off any more.
  const takenOff = order ? removed.filter((id) => order.lines.some((line) => line.id === id && line.state === 'waiting')) : [];
  const kept = order ? withoutLines(order.lines, takenOff).filter((line) => line.state !== 'unavailable') : [];
  const totalPaise = priced.totalPaise + kept.reduce((sum, line) => sum + line.paise * line.quantity, 0);
  const missing = !order ? missingFrom(typed, priced.blocked) : priced.blocked ? 'Remove the dishes you can’t sell now.' : cart.length + takenOff.length === 0 ? 'Add or take off a dish first.' : null;

  const reset = (): void => {
    tries.current = new Set();
    setIsLost(false);
    closeSheet(panel.current);
    startAgain();
    setRemoved([]);
    setClearing(null);
    setPast(state);
  };
  const clear = (): void => {
    if (tries.current.size > 0) setClearing('The kitchen may already have this order. Look in Orders before you clear it.');
    else if (priced.dishes > 1) setClearing(`Take all ${priced.dishes} dishes off?`);
    else reset();
  };

  const send = (thenPay = false): void => {
    // As it would be kept on this device if the internet goes before the answer comes.
    const sale = order ? null : orderSale(cart, menu, { secret, service: destination.service, tableId: destination.tableId || null, pickupName: destination.name, now: counterNow() });
    const input = toOrder(cart, { secret, service: destination.service, tableId: destination.service === 'dine-in' ? destination.tableId : null, pickupName: destination.service === 'takeaway' ? destination.name.trim() : '', seenTotalPaise: totalPaise });
    const before = tries.current;
    tries.current = new Set([...before, JSON.stringify([input, takenOff])]);
    run(
      async (): Promise<CounterState> => {
        const act = () => (order ? actions.changeOrderAction({ orderId: order.orderId, key: secret, add: input.lines, remove: takenOff, seenTotalPaise: totalPaise }) : actions.placeCounterOrderAction(input));
        setIsLost(true);
        const done = sale ? await orKeep(act, sale) : { kept: false as const, result: await act() };
        if (done.kept) {
          goTo({ at: 'kept', ref: done.sale.sale.ref, changePaise: 0 });
          return { status: 'ok' };
        }
        const { result } = done;
        // Refused because something changed: show the menu and the order as they are now.
        if (result.status === 'error') {
          tries.current = before;
          setIsLost(before.size > 0);
          router.refresh();
        }
        return result;
      },
      ({ sent: done }) => {
        // Before leaving too: Next keeps this page as it was for when staff come back to it.
        // One brought back by a reload, or in a tab made from another, may have been sent from there with other dishes.
        const older = done?.again === true && (tries.current.size > 1 || (isRestored && done.totalPaise !== totalPaise));
        reset();
        // An earlier try went through instead of this one: stay, and say what is missing.
        if (order && !older) {
          if (done) saySaved({ number: done.number, totalPaise: done.totalPaise });
          return router.push('/studio/orders');
        }
        if (thenPay && done && !older) return router.push(`/studio/orders?pay=${done.orderId}`);
        if (order) router.refresh();
        if (done) setSent({ ...done, older });
        window.scrollTo({ top: 0 });
      },
    );
  };

  return (
    <div className="space-y-5 pb-20 lg:pb-0">
      <div role="status">
        {sent ? (
          <div className="border-l-4 border-chutney bg-telly-soft p-4">
            <p className="text-lg font-bold">
              Order {sent.number} {order ? 'was already changed' : menu.payFirst ? 'is waiting for its payment' : 'is with the kitchen'}, {rupees(sent.totalPaise)}.
            </p>
            {sent.older ? (
              <p className="mt-1">
                Your first try had gone through after all. What you changed after it wasn’t sent.{' '}
                {order ? 'Check the dishes, then add what’s missing.' : 'Open the order in Orders to see it, and send anything that’s missing.'}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      {menu.warning ? (
        <p className="flex items-start gap-3 border-l-4 border-masala bg-masala-soft p-4">
          <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          {WARNINGS[menu.warning]}
        </p>
      ) : null}
      <OrderDesk
        menu={menu}
        cart={cart}
        priced={priced}
        onCart={(next) => {
          setSent(null);
          setClearing(null);
          change({ cart: next });
        }}
        busy={pending}
        order={order}
        removed={takenOff}
        onRemove={(lineId, off) => setRemoved(off ? [...takenOff, lineId] : takenOff.filter((id) => id !== lineId))}
        destination={destination}
        onDestination={(next) => change({ destination: next })}
        totalPaise={totalPaise}
        title={order ? `Order ${order.number}` : 'New order'}
        bar={order ? `Order ${order.number}: ${cart.length + takenOff.length === 0 ? 'see it' : 'check and save'}` : cart.length > 0 ? `Check the order, ${plural(priced.dishes, 'dish', 'dishes')}` : null}
        barClass={aboveTabBar}
        panel={panel}
        clear={order || cart.length === 0 ? null : <ClearOrder asking={clearing} onAsk={clear} onClear={reset} onKeep={() => setClearing(null)} />}
      >
        {/* The same height with and without internet, so nothing moves under someone typing. */}
        {isCut && canCarryOn && !order && !pending ? (
          <CarryOn place={place} className={`${primary} w-full`} />
        ) : (
          <button type="button" className={`${primary} w-full disabled:cursor-not-allowed`} disabled={pending || missing !== null || (isCut && !pending)} onClick={() => send()}>
            <Busy pending={pending}>{order ? 'Save the order' : 'Send to kitchen'}</Busy>
          </button>
        )}
        {order ? null : isCut && !pending ? (
          <p className="mt-2 flex min-h-12 items-center text-sm font-semibold">{canCarryOn ? 'No internet. This order comes along.' : 'No internet. Keep this page open, and send it once it’s back.'}</p>
        ) : (
          <button type="button" className={`${quiet} mt-2 h-12 w-full disabled:cursor-not-allowed`} disabled={pending || missing !== null} onClick={() => send(true)}>
            Send and take payment
          </button>
        )}
        {order ? (
          <p className="mt-2 min-h-10 text-sm text-night-soft">{isCut && !pending ? 'No internet. Save this once it’s back. For food now, take a new order for the same table.' : missing}</p>
        ) : missing && cart.length > 0 ? (
          <p className="mt-2 text-sm text-night-soft">{missing}</p>
        ) : null}
        {menu.payFirst && !order ? <p className="mt-2 text-sm text-night-soft">Pay first is on, so the kitchen starts once it’s paid.</p> : null}
        <Feedback state={state.status === 'error' && state !== past && !isCut ? state : { status: 'idle' }} />
      </OrderDesk>
    </div>
  );
}
