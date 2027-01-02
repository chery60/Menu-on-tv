'use client';

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { card, primary, quiet, textLink } from '@/components/owner/ui';
import { Sheet } from '@/features/menu/components/sheet';
import type { CounterMenu, CounterOrder as OpenOrder } from '../../counter-contract';
import { addLine, rupees, type Cart, type PricedCart } from '../guest/cart';
import { DishPicker } from './dish-picker';
import { lockBox, OrderPanel, showLine, type Destination } from './order-panel';
import { usePriceNews } from './price-news';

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

/** The way to start again, above the dishes. `question` is asked first; null starts again at once. */
export function ClearOrder({ asking, onAsk, onClear, onKeep }: { readonly asking: string | null; readonly onAsk: () => void; readonly onClear: () => void; readonly onKeep: () => void }) {
  if (!asking) {
    return (
      <button type="button" className={`${textLink} -mt-2 -mb-1 block min-h-11 text-sm`} onClick={onAsk}>
        Clear this order
      </button>
    );
  }
  return (
    <div ref={showLine} className="border-l-4 border-chilli bg-masala-soft p-4">
      <p role="status" className="font-semibold">
        {asking}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={quiet} onClick={onClear}>
          Clear it
        </button>
        <button type="button" autoFocus className={quiet} onClick={onKeep}>
          Keep them
        </button>
      </div>
    </div>
  );
}

interface OrderDeskProps {
  readonly menu: CounterMenu;
  readonly cart: Cart;
  readonly priced: PricedCart;
  readonly onCart: (cart: Cart) => void;
  readonly busy: boolean;
  readonly order?: OpenOrder | null;
  readonly removed?: readonly string[];
  readonly onRemove?: (lineId: string, off: boolean) => void;
  readonly destination: Destination;
  readonly onDestination: (value: Destination) => void;
  readonly totalPaise: number | null;
  readonly lock?: string | null;
  /** The answer above the buttons already says what the new total is. */
  readonly isTotalTold?: boolean;
  /** On a phone the order is a sheet, opened from the bar at the foot. */
  readonly title: string;
  /** What the bar says; null hides it. */
  readonly bar: string | null;
  /** Where that bar sits: above the owner app's tabs, or at the window's foot. */
  readonly barClass: string;
  /** What is in the sheet, to close it from. */
  readonly panel: RefObject<HTMLDivElement | null>;
  readonly clear: ReactNode;
  /** The buttons that send or save it, and what they answered. */
  readonly children: ReactNode;
}

/** The counter: every dish on one side, the order on the other. The live page and the page for a cut both take orders here (MT-111, MT-115). */
export function OrderDesk({ menu, cart, priced, onCart, busy, order = null, removed = [], onRemove = () => undefined, destination, onDestination, totalPaise, lock = null, isTotalTold = false, title, bar, barClass, panel, clear, children }: OrderDeskProps) {
  const [reviewing, setReviewing] = useState(false);
  const aside = useFitPanel();
  const news = usePriceNews(menu, cart, priced, totalPaise ?? priced.totalPaise);
  const contents = (
    <OrderPanel menu={menu} cart={cart} priced={priced} onCart={onCart} busy={busy} order={order} removed={removed} onRemove={onRemove} destination={destination} onDestination={onDestination} totalPaise={totalPaise} news={lock || isTotalTold ? null : news} lock={lock} clear={clear}>
      {children}
    </OrderPanel>
  );
  return (
    <>
      {/* On a computer the order is beside the dishes, and says it there. */}
      {lock ? <p className={`${lockBox} lg:hidden`}>{lock}</p> : null}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* What is tapped while an order is on its way isn't on it, and would be cleared with it. */}
        <div inert={busy || lock !== null} className={lock ? 'opacity-50' : ''}>
          <DishPicker menu={menu} cart={cart} onAdd={(dish, size) => onCart(addLine(cart, { itemId: dish.id, name: dish.name, size, quantity: 1, note: '' }))} />
        </div>
        <aside ref={aside} aria-label="This order" className={`${card} sticky top-20 hidden max-h-[calc(100dvh-var(--panel-top,5rem)-1rem)] overflow-y-auto p-0! lg:block`}>
          <div className="px-5 pt-5 pb-6">{contents}</div>
        </aside>
      </div>
      {bar ? (
        <div className={`fixed inset-x-0 z-20 border-t border-night bg-page p-3 lg:hidden ${barClass}`}>
          <button type="button" className={`${primary} w-full justify-between!`} onClick={() => setReviewing(true)}>
            <span>{bar}</span>
            {totalPaise === null ? null : <span className="tabular">{rupees(totalPaise)}</span>}
          </button>
        </div>
      ) : null}
      {reviewing ? (
        <Sheet title={title} held={busy} onClose={() => setReviewing(false)}>
          <div ref={panel}>{contents}</div>
        </Sheet>
      ) : null}
    </>
  );
}
