import { showsAt } from '@/features/menu/dayparts';
import { findItem, isSoldOut } from '@/features/menu/edit';
import type { Menu } from '@/features/menu/schema';
import type { LocalClock } from '@/lib/local-date';
import type { OrderRefusal } from './contract';
import { ORDER_LIMITS, type OrderLine, type PlaceOrderInput } from './schema';

/** A cart priced from the menu as it is now. The phone never sends a price; anything it can't order is refused by name. */

export type PricedCart = { readonly ok: true; readonly lines: readonly OrderLine[]; readonly totalPaise: number } | { readonly ok: false; readonly refusal: OrderRefusal };

const refuse = (itemId: string, message: string): PricedCart => ({ ok: false, refusal: { kind: 'dish', message, itemId } });

/** A line's id starts with its order's, so a tap that names lines finds their orders. */
export const lineIdFor = (orderId: string, index: number): string => `${orderId}:${index + 1}`;
export const orderIdOf = (lineId: string): string => lineId.split(':')[0];

export function priceCart(menu: Menu, cart: PlaceOrderInput['lines'], clock: LocalClock, orderId: string): PricedCart {
  const lines: OrderLine[] = [];
  for (const [index, wanted] of cart.entries()) {
    const found = findItem(menu, wanted.itemId);
    if (!found || found.item.hidden) return refuse(wanted.itemId, 'A dish in your order is no longer on the menu. Remove it to place your order.');
    const { item, category } = found;
    if (isSoldOut(item, clock.today)) return refuse(item.id, `${item.name} just sold out. Remove it to place your order.`);
    if (!showsAt(category.daypart ?? null, clock)) return refuse(item.id, `${item.name} isn’t served right now. Remove it to place your order.`);
    // A dish with one price has no size to pick, even if its price is labelled.
    const price = item.prices.length === 1 && wanted.size === '' ? item.prices[0] : item.prices.find((entry) => entry.label === wanted.size);
    if (!price) return refuse(item.id, `${item.name} doesn’t come in that size any more. Pick another size.`);
    const ordered = cart.filter((entry) => entry.itemId === item.id).reduce((sum, entry) => sum + entry.quantity, 0);
    if (ordered > ORDER_LIMITS.perDish) return refuse(item.id, `You can order up to ${ORDER_LIMITS.perDish} of one dish.`);
    lines.push({
      id: lineIdFor(orderId, index),
      itemId: item.id,
      categoryId: category.id,
      name: item.name,
      nameHi: item.nameHi,
      diet: item.diet,
      size: item.prices.length === 1 ? '' : price.label,
      paise: price.paise,
      quantity: wanted.quantity,
      note: wanted.note,
      state: 'waiting',
      startedAt: null,
      doneAt: null,
    });
  }
  return { ok: true, lines, totalPaise: lines.reduce((sum, line) => sum + line.paise * line.quantity, 0) };
}
