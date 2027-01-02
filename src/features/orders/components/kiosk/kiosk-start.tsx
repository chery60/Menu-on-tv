'use client';

import { ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { GuestMenu } from '../../contract';
import { cheapestSize } from '../../list-prices';
import { DietMark, Hindi, Photo, PriceNow } from '../guest/parts';
import { showcase, slipPage } from './showcase';

const DISHES_PER_SLIP = 6;
const SLIP_MS = 14_000;

/** Between guests: the restaurant's name, a slip that prints dishes from its own menu, and one way in. */
export function KioskStart({ menu, onStart }: { readonly menu: GuestMenu; readonly onStart: () => void }) {
  const [page, setPage] = useState(0);
  useEffect(() => {
    // Asked for less motion: one slip, already printed.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => setPage((before) => before + 1), SLIP_MS);
    return () => clearInterval(timer);
  }, []);
  const dishes = slipPage(showcase(menu), page, DISHES_PER_SLIP);
  const special = dishes.find((dish) => dish.id === menu.specialId);
  const { ordering } = menu;

  return (
    // The whole screen starts an order; the button is there for keyboards, screen readers and anyone who looks for one.
    <main className="ok-start" onClick={ordering.open ? onStart : undefined}>
      <div className="ok-start-copy">
        <p className="ok-start-name">{menu.restaurant}</p>
        <h1>
          <span>Order here,</span> <span>take it away.</span>
        </h1>
        {ordering.open ? (
          <button type="button" className="od-primary">
            Start your order
            <ArrowRight aria-hidden="true" />
          </button>
        ) : (
          <p className="od-closed">{ordering.message}</p>
        )}
      </div>
      <div className="ok-printer" aria-hidden="true">
        <div className="od-slip-paper ok-print" key={page}>
          {special ? (
            <>
              <Photo dish={special} />
              <p className="od-label">Today’s special</p>
            </>
          ) : null}
          <ul>
            {dishes.map((dish) => {
              const size = cheapestSize(dish, menu);
              return (
                <li key={dish.id} className="od-slip-line">
                  <p className="od-slip-row">
                    <DietMark diet={dish.diet} />
                    <span className="od-slip-name">{dish.name}</span>
                    <span className="od-leader" />
                    <span className="od-price-pair">
                      {size ? <span className="od-size">{size}</span> : null}
                      <PriceNow dish={dish} size={size} menu={menu} />
                    </span>
                  </p>
                  <Hindi text={dish.nameHi} />
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </main>
  );
}
