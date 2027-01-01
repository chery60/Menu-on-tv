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

/** Told as it was when the price changed. It stays until the order is sent or cleared, so it can't go by unseen while more dishes are tapped. */
export function usePriceNews(menu: Pick<CounterMenu, 'categories' | 'deals'>, cart: Cart, priced: PricedCart, totalPaise: number): string | null {
  const [seen, setSeen] = useState<{ readonly cart: Cart; readonly priced: PricedCart; readonly news: string | null }>({ cart, priced, news: null });
  if (seen.cart !== cart || seen.priced.totalPaise !== priced.totalPaise) {
    // The dishes from before at today's prices, so a dish tapped as they change neither hides it nor counts in it.
    const then = seen.cart === cart ? priced : priceCart(seen.cart, menu);
    const news = priceNews(seen.priced, then, totalPaise - priced.totalPaise + then.totalPaise);
    setSeen({ cart, priced, news: cart.length === 0 ? null : (news ?? seen.news) });
  }
  return seen.news;
}
