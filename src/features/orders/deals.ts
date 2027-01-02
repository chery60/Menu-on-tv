/**
 * Combo and happy-hour prices in an order (MT-111). One function for the guest's phone, the kiosk, the counter and the
 * server, so they always agree. The saving goes into the dishes' own prices: totals, refunds and bills then add up from
 * the lines alone. Pure, and safe to import in the browser.
 */

export interface DealDish {
  readonly itemId: string;
  /** Empty when the dish has one price. */
  readonly size: string;
}

/** A promo on the TV now that has its own price. */
export interface Deal {
  readonly id: string;
  /** The promo's headline. */
  readonly name: string;
  readonly dishes: readonly DealDish[];
  readonly dealPaise: number;
  /** When a happy hour stops, in the guest's words: "6 pm". */
  readonly until?: string;
}

export interface DealLine extends DealDish {
  readonly paise: number;
  readonly quantity: number;
}

/** Some of a line's quantity at one price: the deal's, or the menu's. */
export interface PricedPart {
  readonly paise: number;
  readonly quantity: number;
  readonly deal: Deal | null;
  /** In a combo: the happy hour it would have been in on its own. */
  readonly alone?: Deal;
}

const RUPEE = 100;
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const isSame = (a: DealDish, b: DealDish): boolean => a.itemId === b.itemId && a.size === b.size;

/** The deal's price split over its dishes by what each costs without it, in whole rupees when every price is. */
export function shareDeal(prices: readonly number[], dealPaise: number): readonly number[] {
  const step = [...prices, dealPaise].every((paise) => paise % RUPEE === 0) ? RUPEE : 1;
  const whole = sum(prices);
  const shares = prices.map((paise) => Math.floor((dealPaise * paise) / whole / step) * step);
  // What rounding left over goes one step at a time to the first dishes that are still under that price.
  return shares.reduce<{ readonly left: number; readonly out: readonly number[] }>(
    ({ left, out }, share, index) => (left > 0 && share + step <= prices[index] ? { left: left - step, out: [...out, share + step] } : { left, out: [...out, share] }),
    { left: dealPaise - sum(shares), out: [] },
  ).out;
}

/** What the list says a line's dish costs: the lowest happy hour on it, or the menu's price. */
export function listedAt(line: Omit<DealLine, 'quantity'>, deals: readonly Deal[]): Pick<PricedPart, 'paise' | 'deal'> {
  const [happy] = deals
    .filter(({ dishes, dealPaise }) => dishes.length === 1 && isSame(dishes[0], line) && dealPaise < line.paise)
    .sort((a, b) => a.dealPaise - b.dealPaise || a.id.localeCompare(b.id));
  return happy ? { paise: happy.dealPaise, deal: happy } : { paise: line.paise, deal: null };
}

/**
 * Each line split into what a combo covers and what it doesn't. Happy hours count first. A combo counts only when it's
 * cheaper than its dishes at those prices, and the one that saves the most goes first, as many times as it fits. So no
 * dish ever costs more than the list says.
 */
export function applyDeals(lines: readonly DealLine[], deals: readonly Deal[]): readonly (readonly PricedPart[])[] {
  const left = lines.map((line) => line.quantity);
  const parts = lines.map((): PricedPart[] => []);
  const listed = lines.map((line) => listedAt(line, deals));
  const combos = deals
    .filter(({ dishes }) => dishes.length > 1)
    .map((deal) => ({ deal, prices: deal.dishes.map((dish) => listed[lines.findIndex((line) => isSame(line, dish))]?.paise ?? 0) }))
    .filter(({ deal, prices }) => prices.every((paise) => paise > 0) && sum(prices) > deal.dealPaise)
    .sort((a, b) => sum(b.prices) - b.deal.dealPaise - (sum(a.prices) - a.deal.dealPaise) || a.deal.id.localeCompare(b.deal.id));
  for (const { deal, prices } of combos) {
    const times = Math.min(...deal.dishes.map((dish) => sum(left.filter((_, index) => isSame(lines[index], dish)))));
    const shares = shareDeal(prices, deal.dealPaise);
    deal.dishes.forEach((dish, at) => {
      let wanted = times;
      lines.forEach((line, index) => {
        const taken = isSame(line, dish) ? Math.min(left[index], wanted) : 0;
        if (taken === 0) return;
        left[index] -= taken;
        wanted -= taken;
        parts[index].push({ paise: shares[at], quantity: taken, deal, alone: listed[index].deal ?? undefined });
      });
    });
  }
  return parts.map((covered, index) => (left[index] > 0 ? [...covered, { ...listed[index], quantity: left[index] }] : covered));
}
