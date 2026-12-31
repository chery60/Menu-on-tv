'use client';

import { TriangleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { aboveTabBar, Busy, card, Feedback, primary, quiet, textLink } from '@/components/owner/ui';
import { closeSheet, Sheet } from '@/features/menu/components/sheet';
import { withoutLines } from '../../amend';
import type { CounterActions, CounterMenu, CounterOrder as OpenOrder, CounterSent } from '../../counter-contract';
import { addLine, plural, priceCart, rupees, toOrder, type Cart } from '../guest/cart';
import { newOrderSecret } from '../guest/order-api';
import { saySaved } from '../studio/saved-order';
import { useFresh } from '../studio/use-fresh';
import { useRun } from '../studio/use-run';
import { DishPicker } from './dish-picker';
import { OrderPanel, showLine, type Destination } from './order-panel';

const TAKEAWAY: Destination = { service: 'takeaway', tableId: '', name: '' };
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

const PANEL_TOP_PX = 80;

/** Ends the panel at the window's foot wherever the page has put its top, so its buttons are never below the fold. */
function useFitPanel() {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const fit = (): void => panel.current?.style.setProperty('--panel-top', `${Math.max(PANEL_TOP_PX, panel.current.getBoundingClientRect().top)}px`);
    fit();
    window.addEventListener('scroll', fit, { passive: true });
    window.addEventListener('resize', fit);
    return () => {
      window.removeEventListener('scroll', fit);
      window.removeEventListener('resize', fit);
    };
  });
  return panel;
}

/** Staff take an order at the counter, or add dishes to one (MT-111). */
export function CounterOrder({ menu, order, actions }: CounterOrderProps) {
  const router = useRouter();
  const [cart, setCart] = useState<Cart>([]);
  const [removed, setRemoved] = useState<readonly string[]>([]);
  const [destination, setDestination] = useState(TAKEAWAY);
  const [reviewing, setReviewing] = useState(false);
  /** What to ask before the dishes go, or null. */
  const [clearing, setClearing] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  // Kept until the order goes through, so sending it again after a lost reply never makes a second one.
  const [secret, setSecret] = useState(newOrderSecret);
  /** Everything different that was sent with this secret and may have gone through: what the server refused did not. */
  const tries = useRef<ReadonlySet<string>>(new Set());
  const { pending, state, run } = useRun();
  /** What was answered about an order that is gone. */
  const [past, setPast] = useState(state);
  const panel = useRef<HTMLDivElement>(null);
  const aside = useFitPanel();
  useFresh(pending, MENU_REFRESH_MS);

  const priced = priceCart(cart, menu);
  // What the kitchen has started since can't come off any more.
  const takenOff = order ? removed.filter((id) => order.lines.some((line) => line.id === id && line.state === 'waiting')) : [];
  const kept = order ? withoutLines(order.lines, takenOff).filter((line) => line.state !== 'unavailable') : [];
  const totalPaise = priced.totalPaise + kept.reduce((sum, line) => sum + line.paise * line.quantity, 0);
  const missing = priced.blocked
    ? 'Remove the dishes you can’t sell now.'
    : order
      ? cart.length + takenOff.length === 0
        ? 'Add or take off a dish first.'
        : null
      : cart.length === 0
        ? 'Add a dish first.'
        : destination.service === 'dine-in' && destination.tableId === ''
          ? 'Pick the guest’s table.'
          : null;

  /** Ready for the next guest. A new secret too: with the old one, their order could be taken for this one. */
  const reset = (): void => {
    tries.current = new Set();
    closeSheet(panel.current);
    setCart([]);
    setRemoved([]);
    setDestination(TAKEAWAY);
    setSecret(newOrderSecret());
    setClearing(null);
    setPast(state);
  };
  const clear = (): void => {
    if (tries.current.size > 0) setClearing('The kitchen may already have this order. Look in Orders before you clear it.');
    else if (priced.dishes > 1) setClearing(`Take all ${priced.dishes} dishes off?`);
    else reset();
  };

  const send = (thenPay = false): void => {
    const input = toOrder(cart, { secret, service: destination.service, tableId: destination.service === 'dine-in' ? destination.tableId : null, pickupName: destination.service === 'takeaway' ? destination.name.trim() : '', seenTotalPaise: totalPaise });
    const before = tries.current;
    tries.current = new Set([...before, JSON.stringify([input, takenOff])]);
    run(
      async () => {
        const result = await (order ? actions.changeOrderAction({ orderId: order.orderId, key: secret, add: input.lines, remove: takenOff, seenTotalPaise: totalPaise }) : actions.placeCounterOrderAction(input));
        // Refused because something changed: show the menu and the order as they are now.
        if (result.status === 'error') {
          tries.current = before;
          router.refresh();
        }
        return result;
      },
      ({ sent: done }) => {
        // Before leaving too: Next keeps this page as it was for when staff come back to it.
        const older = done?.again === true && tries.current.size > 1;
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

  const contents = (
    <OrderPanel
      menu={menu}
      cart={cart}
      priced={priced}
      onCart={(next) => {
        setSent(null);
        setClearing(null);
        setCart(next);
      }}
      busy={pending}
      order={order}
      removed={takenOff}
      onRemove={(lineId, off) => setRemoved(off ? [...takenOff, lineId] : takenOff.filter((id) => id !== lineId))}
      destination={destination}
      onDestination={setDestination}
      totalPaise={totalPaise}
      clear={
        order || cart.length === 0 ? null : clearing ? (
          <div ref={showLine} className="border-l-4 border-chilli bg-masala-soft p-4">
            <p role="status" className="font-semibold">
              {clearing}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={quiet} onClick={reset}>
                Clear it
              </button>
              <button type="button" autoFocus className={quiet} onClick={() => setClearing(null)}>
                Keep them
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className={`${textLink} -mt-2 -mb-1 block min-h-11 text-sm`} onClick={clear}>
            Clear this order
          </button>
        )
      }
    >
      <div>
        <button type="button" className={`${primary} w-full disabled:cursor-not-allowed`} disabled={pending || missing !== null} onClick={() => send()}>
          <Busy pending={pending}>{order ? 'Save the order' : 'Send to kitchen'}</Busy>
        </button>
        {order ? null : (
          <button type="button" className={`${quiet} mt-2 h-12 w-full disabled:cursor-not-allowed`} disabled={pending || missing !== null} onClick={() => send(true)}>
            Send and take payment
          </button>
        )}
        {missing && (cart.length > 0 || order) ? <p className="mt-2 text-sm text-night-soft">{missing}</p> : null}
        {menu.payFirst && !order ? <p className="mt-2 text-sm text-night-soft">Pay first is on, so the kitchen starts once it’s paid.</p> : null}
        <Feedback state={state.status === 'error' && state !== past ? state : { status: 'idle' }} />
      </div>
    </OrderPanel>
  );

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
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* What is tapped while an order is on its way isn't on it, and would be cleared with it. */}
        <div inert={pending}>
          <DishPicker
            categories={menu.categories}
            cart={cart}
            onAdd={(dish, size) => {
              setSent(null);
              setClearing(null);
              setCart(addLine(cart, { itemId: dish.id, name: dish.name, size, quantity: 1, note: '' }));
            }}
          />
        </div>
        <aside ref={aside} aria-label="This order" className={`${card} sticky top-20 hidden max-h-[calc(100dvh-var(--panel-top,5rem)-1rem)] overflow-y-auto p-0! lg:block`}>
          <div className="px-5 pt-5 pb-6">{contents}</div>
        </aside>
      </div>
      {order || cart.length > 0 ? (
        <div className={`fixed inset-x-0 z-20 border-t border-night bg-page p-3 lg:hidden ${aboveTabBar}`}>
          <button type="button" className={`${primary} w-full justify-between!`} onClick={() => setReviewing(true)}>
            <span>{order ? `Order ${order.number}: ${cart.length + takenOff.length === 0 ? 'see it' : 'check and save'}` : `Check the order, ${plural(priced.dishes, 'dish', 'dishes')}`}</span>
            <span className="tabular">{rupees(totalPaise)}</span>
          </button>
        </div>
      ) : null}
      {reviewing ? (
        <Sheet title={order ? `Order ${order.number}` : 'New order'} held={pending} onClose={() => setReviewing(false)}>
          <div ref={panel}>{contents}</div>
        </Sheet>
      ) : null}
    </div>
  );
}
