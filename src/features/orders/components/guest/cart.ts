import { formatPaise } from '@/features/menu/money';
import type { GuestDish, GuestMenu } from '../../contract';
import { applyDeals } from '../../deals';
import type { Combo } from '../../list-prices';
import { ORDER_LIMITS, type OrderService, type PlaceOrderInput } from '../../schema';

/**
 * The cart, on the guest's phone and on the kiosk (MT-107). A line never keeps a price: every price comes from the
 * menu as it is now. It keeps the dish's name, so a dish that has left the menu can still be named.
 */
export interface CartLine {
  readonly itemId: string;
  readonly name: string;
  /** Empty when the dish has one price. */
  readonly size: string;
  readonly quantity: number;
  readonly note: string;
}

export type Cart = readonly CartLine[];

/** Sold out today, or no longer on the menu (hidden, outside its hours, or a size that was removed). */
export type LineProblem = 'sold-out' | 'gone';

export interface PricedLine extends CartLine {
  readonly key: string;
  readonly dish: GuestDish | null;
  /** On the menu, for one; 0 while the line can't be ordered. */
  readonly paise: number;
  /** For all of them, with any deal. */
  readonly totalPaise: number;
  /** The deals that lowered it, by name. */
  readonly deals: readonly string[];
  readonly problem: LineProblem | null;
}

export interface PricedCart {
  readonly lines: readonly PricedLine[];
  readonly totalPaise: number;
  readonly dishes: number;
  /** At least one line can't be ordered, so the order can't be placed yet. */
  readonly blocked: boolean;
}

export const lineKey = (line: Pick<CartLine, 'itemId' | 'size' | 'note'>): string => JSON.stringify([line.itemId, line.size, line.note]);

export const quantityOf = (cart: Cart, itemId: string): number => cart.reduce((sum, line) => (line.itemId === itemId ? sum + line.quantity : sum), 0);

/** How many more of a dish fit: the limit counts every size and note of it together. */
export const roomFor = (cart: Cart, itemId: string): number => Math.max(0, ORDER_LIMITS.perDish - quantityOf(cart, itemId));

/** Adds a line, or raises the quantity of the same dish, size and note. What doesn't fit is left out. */
export function addLine(cart: Cart, line: CartLine): Cart {
  const quantity = Math.min(line.quantity, roomFor(cart, line.itemId));
  if (quantity < 1) return cart;
  const key = lineKey(line);
  if (cart.some((existing) => lineKey(existing) === key)) {
    return cart.map((existing) => (lineKey(existing) === key ? { ...existing, quantity: existing.quantity + quantity } : existing));
  }
  return cart.length >= ORDER_LIMITS.lines ? cart : [...cart, { ...line, quantity }];
}

/** Zero removes the line. */
export function setQuantity(cart: Cart, key: string, quantity: number): Cart {
  const line = cart.find((candidate) => lineKey(candidate) === key);
  if (!line) return cart;
  const next = Math.min(quantity, line.quantity + roomFor(cart, line.itemId));
  return next < 1 ? cart.filter((candidate) => candidate !== line) : cart.map((candidate) => (candidate === line ? { ...line, quantity: next } : candidate));
}

/** One fewer of a dish from its row on the menu: the line added last goes first. */
export function takeOne(cart: Cart, itemId: string): Cart {
  const last = cart.findLast((line) => line.itemId === itemId);
  return last ? setQuantity(cart, lineKey(last), last.quantity - 1) : cart;
}

/** Changes a line's note; if another line is now the same, the two become one. */
export function setNote(cart: Cart, key: string, note: string): Cart {
  const line = cart.find((candidate) => lineKey(candidate) === key);
  if (!line || line.note === note) return cart;
  const changed = { ...line, note };
  const twin = cart.find((candidate) => lineKey(candidate) === lineKey(changed));
  if (!twin) return cart.map((candidate) => (candidate === line ? changed : candidate));
  return cart.filter((candidate) => candidate !== line).map((candidate) => (candidate === twin ? { ...twin, quantity: twin.quantity + line.quantity } : candidate));
}

export function priceCart(cart: Cart, menu: Pick<GuestMenu, 'categories' | 'deals'>): PricedCart {
  const dishes = new Map(menu.categories.flatMap((category) => category.dishes.map((dish) => [dish.id, dish] as const)));
  const found = cart.map((line) => {
    const dish = dishes.get(line.itemId) ?? null;
    const price = dish?.prices.find((candidate) => candidate.size === line.size);
    const problem: LineProblem | null = !dish || !price ? 'gone' : dish.soldOut ? 'sold-out' : null;
    return { ...line, key: lineKey(line), dish, paise: problem || !price ? 0 : price.paise, problem };
  });
  const parts = applyDeals(found.map((line) => (line.problem ? { ...line, quantity: 0 } : line)), menu.deals);
  const lines = found.map((line, index): PricedLine => ({
    ...line,
    totalPaise: parts[index].reduce((sum, part) => sum + part.paise * part.quantity, 0),
    deals: parts[index].flatMap((part) => part.deal?.name ?? []),
  }));
  return {
    lines,
    totalPaise: lines.reduce((sum, line) => sum + line.totalPaise, 0),
    dishes: lines.reduce((sum, line) => sum + line.quantity, 0),
    blocked: lines.some((line) => line.problem !== null),
  };
}

export const removeProblems = (cart: Cart, priced: PricedCart): Cart => cart.filter((_, index) => !priced.lines[index]?.problem);

export interface OrderDetails {
  readonly secret: string;
  readonly service: OrderService;
  readonly tableId: string | null;
  readonly pickupName: string;
  readonly seenTotalPaise: number;
}

export const toOrder = (cart: Cart, details: OrderDetails): PlaceOrderInput => ({
  ...details,
  lines: cart.map(({ itemId, size, quantity, note }) => ({ itemId, size, quantity, note })),
});

/** "₹1,240" or "₹49.50": Indian digit grouping, and paise only when there are some. */
export function rupees(paise: number): string {
  if (paise < 0) return `−${rupees(-paise)}`;
  const [whole, part] = formatPaise(paise).split('.');
  return `₹${Number(whole).toLocaleString('en-IN')}${part ? `.${part}` : ''}`;
}

/** "₹59 with Samosa", or "Half: ₹99 with Coke" when it is for one size. */
export const comboText = ({ size, paise, others }: Combo): string => `${size ? `${size}: ` : ''}${rupees(paise)} with ${others}`;

export const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;
