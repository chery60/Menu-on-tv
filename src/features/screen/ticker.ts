import { formatRupees } from './loop';
import type { Promo, Restaurant } from './types';

/** "Combo: Chai and samosa, ₹45", or each dish's price on a festival with two: the ticker is the only place Ticker shows a promo. */
function tickerLine({ label, headline, price, size, dishPrices = [] }: Promo): string {
  const prices = price !== undefined ? [`₹${formatRupees(price)}`] : dishPrices.map((dish) => `${dish.label} ₹${formatRupees(dish.price)}`);
  return [`${label}: ${headline}${size ? ` (${size})` : ''}`, ...prices].join(', ');
}

/** The moving line: every promo, or the restaurant's name when there is none. */
export function tickerLines(promos: readonly Promo[], { name, tagline }: Pick<Restaurant, 'name' | 'tagline'>): readonly string[] {
  return promos.length > 0 ? promos.map(tickerLine) : [name, tagline].filter(Boolean);
}

/** The line at `nowMs`: a promo and its price leave it at the promo's end, even with no network, as they leave the slides (loop.ts). */
export function tickerAt(restaurant: Restaurant, nowMs: number): readonly string[] {
  const left = restaurant.promos.filter(({ endsAt = Infinity }) => endsAt > nowMs);
  if (left.length === restaurant.promos.length) return restaurant.ticker;
  return tickerLines(left.length > 0 ? left : (restaurant.featured ?? []), restaurant);
}
