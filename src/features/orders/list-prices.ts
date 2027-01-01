import { joinWords } from '@/lib/words';
import type { GuestDish, GuestMenu } from './contract';
import { applyDeals, type DealDish, type PricedPart } from './deals';

/**
 * What the dish list says about deals, on the phone, the kiosk and the counter (MT-111). Every price comes from
 * `applyDeals`, as in the basket and on the server, so the list never promises what an order wouldn't charge.
 */

type Listed = Pick<GuestMenu, 'categories' | 'deals'>;

/** One of a dish on its own: its happy-hour price, or the menu's with no deal. */
export const listPrice = (dish: GuestDish, size: string, { deals }: Pick<Listed, 'deals'>): PricedPart & { readonly menuPaise: number } => {
  const menuPaise = dish.prices.find((price) => price.size === size)?.paise ?? 0;
  return { ...applyDeals([{ itemId: dish.id, size, paise: menuPaise, quantity: 1 }], deals)[0][0], menuPaise };
};

/** The size a dish costs least in now, for a place with room for one price. Equal prices: the one the owner put first. */
export const cheapestSize = (dish: GuestDish, menu: Pick<Listed, 'deals'>): string =>
  dish.prices.map(({ size }) => ({ size, paise: listPrice(dish, size, menu).paise })).reduce((best, price) => (price.paise < best.paise ? price : best)).size;

export interface Combo {
  readonly id: string;
  /** This dish's size in it; empty when the dish has one price. */
  readonly size: string;
  readonly paise: number;
  /** The other dishes: "Samosa and Coke (Large)". */
  readonly others: string;
}

/** The combos a dish is in, as the basket would charge them. One that loses to a happy hour isn't named. */
export function combosWith(dish: GuestDish, { categories, deals }: Listed): readonly Combo[] {
  const named = ({ itemId, size }: DealDish): { readonly name: string; readonly paise: number } => {
    const found = categories.flatMap(({ dishes }) => dishes).find(({ id }) => id === itemId);
    return { name: `${found?.name ?? ''}${size ? ` (${size})` : ''}`, paise: found?.prices.find((price) => price.size === size)?.paise ?? 0 };
  };
  return deals
    .filter((deal) => deal.dishes.length > 1)
    .flatMap((deal) => {
      const own = deal.dishes.find(({ itemId }) => itemId === dish.id);
      const parts = applyDeals(deal.dishes.map((entry) => ({ ...entry, paise: named(entry).paise, quantity: 1 })), deals).flat();
      if (!own || parts.some((part) => part.deal?.id !== deal.id)) return [];
      return [{ id: deal.id, size: own.size, paise: parts.reduce((sum, part) => sum + part.paise, 0), others: joinWords(deal.dishes.filter((entry) => entry !== own).map((entry) => named(entry).name)) }];
    });
}
