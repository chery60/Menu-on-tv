import { useState } from 'react';
import type { CounterMenu } from '../../counter-contract';
import { priceCart, rupees, type Cart, type PricedCart } from '../guest/cart';
import { dishText } from '../order-name';

/** What a menu change did to an order being taken, in one line; null when it costs the same. `totalPaise`: with what it already had. */
export function priceNews(before: PricedCart, now: PricedCart, totalPaise: number): string | null {
  const changed = now.lines
    .map((line, index) => ({ line, wasPaise: before.lines[index].totalPaise, isSold: !line.problem && !before.lines[index].problem }))
    .filter(({ line, wasPaise, isSold }) => isSold && line.totalPaise !== wasPaise);
  const wasPaise = totalPaise - changed.reduce((sum, { line, wasPaise: was }) => sum + line.totalPaise - was, 0);
  if (wasPaise === totalPaise) return null;
  const [only, ...others] = changed;
  if (others.length > 0) return `Prices changed. The total went from ${rupees(wasPaise)} to ${rupees(totalPaise)}.`;
  return `The price changed. ${dishText(only.line)} went from ${rupees(only.wasPaise)} to ${rupees(only.line.totalPaise)}.`;
}

/** Since its first dish: it stays until the order is sent or cleared, so it can't go by unseen while more dishes are tapped. */
export function usePriceNews(menu: CounterMenu, cart: Cart, now: PricedCart, totalPaise: number | null): string | null {
  const [first, setFirst] = useState<CounterMenu | null>(null);
  const isStarted = cart.length > 0;
  if (isStarted !== (first !== null)) setFirst(isStarted ? menu : null);
  return first && totalPaise !== null ? priceNews(priceCart(cart, first), now, totalPaise) : null;
}
