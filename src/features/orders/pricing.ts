import { clockTime, showsAt } from '@/features/menu/dayparts';
import { findItem, isSoldOut } from '@/features/menu/edit';
import type { Menu } from '@/features/menu/schema';
import type { LocalClock } from '@/lib/local-date';
import { clockAt, playingUntil } from '@/features/promos/schedule';
import { promoDishes, promoStatus } from '@/features/promos/status';
import type { Promo } from '@/features/promos/schema';
import type { OrderRefusal } from './contract';
import { MOST_PAISE } from './bill';
import { applyDeals, listedAt, type Deal } from './deals';
import { ORDER_LIMITS, type OrderLine, type PlaceOrderInput } from './schema';

/** A cart priced from the menu as it is now. The phone never sends a price; anything it can't order is refused by name. */

export type PricedCart = { readonly ok: true; readonly lines: readonly OrderLine[]; readonly totalPaise: number } | { readonly ok: false; readonly refusal: OrderRefusal };

const refuse = (itemId: string, message: string): PricedCart => ({ ok: false, refusal: { kind: 'dish', message, itemId } });

/** The promos on the TV at this moment that have their own price, with each dish's size as an order names it. */
export function dealsOnAir(promos: readonly Promo[], menu: Menu, clock: LocalClock): readonly Deal[] {
  return promos.filter((promo) => promoStatus(promo, menu, clock).state === 'on-air').flatMap((promo) => dealOf(promo, menu).map((deal) => ({ ...deal, ...untilOf(promo, clock) })));
}

/** Only a happy hour's: a combo can end on another day, and then the time alone would be wrong. */
function untilOf(promo: Promo, clock: LocalClock): Pick<Deal, 'until'> {
  const until = promo.template === 'happy-hour' ? playingUntil(promo, clock) : null;
  return until ? { until: clockTime(clockAt(until).minute) } : {};
}

/** What a promo offers at its own price, whether or not it is on now. Empty when it has none, or its dishes left the menu. */
function dealOf(promo: Promo, menu: Menu): readonly Deal[] {
  const found = promoDishes(promo, menu);
  if (promo.dealPaise === null || !found.ok) return [];
  const dishes = found.dishes.map(({ item, size }) => ({ itemId: item.id, size: item.prices.length === 1 ? '' : size }));
  return [{ id: promo.id, name: promo.headline, dishes, dealPaise: promo.dealPaise }];
}

const aloneAs = (happy: Deal | null | undefined): Pick<NonNullable<OrderLine['deal']>, 'alone'> => (happy ? { alone: { id: happy.id, name: happy.name, paise: happy.dealPaise } } : {});

/**
 * Lines sold without internet, with what each dish in a combo would have cost alone by our own promos. The device isn't
 * asked: staff could make a price up, then take a dish off to get it. `promos` are the ones that were on then.
 */
export function withAlone<L extends Pick<OrderLine, 'itemId' | 'size' | 'deal'>>(sold: readonly L[], menu: Menu, promos: readonly Promo[]): readonly L[] {
  const combos = new Set(promos.filter(({ dishes }) => dishes.length > 1).map(({ id }) => id));
  const deals = promos.flatMap((promo) => dealOf(promo, menu));
  return sold.map((line) => (line.deal && combos.has(line.deal.id) ? { ...line, deal: { ...line.deal, ...aloneAs(listedAt({ ...line, paise: line.deal.menuPaise }, deals).deal) } } : line));
}

/** A line's id starts with its order's, so a tap that names lines finds their orders. */
export const orderIdOf = (lineId: string): string => lineId.split(':')[0];

/** `group` sets lines added later apart from the ones already on the order. */
export function priceCart(menu: Menu, cart: PlaceOrderInput['lines'], clock: LocalClock, orderId: string, deals: readonly Deal[] = [], group = ''): PricedCart {
  const lines: Omit<OrderLine, 'id'>[] = [];
  for (const wanted of cart) {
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
      itemId: item.id,
      categoryId: category.id,
      categoryName: category.name,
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
  const parts = applyDeals(lines, deals);
  const priced = lines
    .flatMap((line, index) => parts[index].map(({ paise, quantity, deal, alone }) => ({ ...line, paise, quantity, ...(deal ? { deal: { id: deal.id, name: deal.name, menuPaise: line.paise, ...aloneAs(alone) } } : {}) })))
    .map((line, index): OrderLine => ({ id: `${orderId}:${group}${index + 1}`, ...line }));
  const totalPaise = priced.reduce((sum, line) => sum + line.paise * line.quantity, 0);
  if (totalPaise > MOST_PAISE) return refuse(priced[priced.length - 1].itemId, 'Your order comes to too much for one order. Remove some dishes to place it.');
  return { ok: true, lines: priced, totalPaise };
}

/** Whether dishes sold earlier have another name on the menu as it is now, or would cost anything else by it and the same deals (MT-115). `promos` are the ones that count. A line without a Hindi name hides nothing: the owner may have added it since. */
export function pricesDiffer(sold: readonly Pick<OrderLine, 'itemId' | 'name' | 'nameHi' | 'size' | 'quantity' | 'paise' | 'deal'>[], menu: Menu, promos: readonly Promo[]): boolean {
  const now = sold.map(({ itemId, size, quantity }) => {
    const item = findItem(menu, itemId)?.item;
    const prices = item?.prices ?? [];
    return { itemId, name: item?.name, nameHi: item?.nameHi, size, quantity, paise: (size === '' && prices.length === 1 ? prices[0] : prices.find((price) => price.label === size))?.paise ?? null };
  });
  const deals = promos.filter((promo) => sold.some((line) => line.deal?.id === promo.id)).flatMap((promo) => dealOf(promo, menu));
  const total = applyDeals(now.map((line) => ({ ...line, paise: line.paise ?? 0 })), deals)
    .flat()
    .reduce((sum, part) => sum + part.paise * part.quantity, 0);
  const isOther = (line: (typeof sold)[number], { name, nameHi, paise }: (typeof now)[number]): boolean => line.name !== name || (line.nameHi !== '' && line.nameHi !== nameHi) || (line.deal?.menuPaise ?? line.paise) !== paise;
  return sold.some((line, index) => isOther(line, now[index])) || sold.reduce((sum, line) => sum + line.paise * line.quantity, 0) !== total;
}
