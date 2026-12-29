'use client';

import { plural, rupees } from './cart';
import type { Ordering } from './use-ordering';

/** Stays at the bottom of the menu: the way to the order, or why it can't be placed any more. */
export function OrderBar({ ordering, onOpen, className = '' }: { readonly ordering: Ordering; readonly onOpen: () => void; readonly className?: string }) {
  const { menu, priced } = ordering;
  if (!menu.ordering.open) {
    return (
      <p className={`od-bar is-closed ${className}`} role="status">
        {menu.ordering.message}
      </p>
    );
  }
  return (
    <button type="button" className={`od-bar ${className}`} onClick={onOpen}>
      <span className="od-bar-count" key={priced.dishes} aria-label={plural(priced.dishes, 'dish', 'dishes')}>
        {priced.dishes}
      </span>
      <span>See your order</span>
      <span className="od-price">{rupees(priced.totalPaise)}</span>
    </button>
  );
}
