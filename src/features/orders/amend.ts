import { MOST_PAISE } from './bill';
import { OrderingError, rupeesText, totalOf, withLines } from './lifecycle';
import type { DoneBy } from './done-by';
import { isOver, type Order, type OrderLine } from './schema';

/** Staff changing an order that is already placed (MT-111). Pure; the page uses `withoutLines` to show the new total first. */

/** Every line an order may hold after dishes are added to it. */
const MOST_LINES = 100;
/** Enough to know a change that is sent again after a lost reply. */
const KEYS_KEPT = 20;

export interface Amendment {
  /** Made by the page for this one change, so sending it twice makes it once. */
  readonly key: string;
  readonly add: readonly OrderLine[];
  readonly remove: readonly string[];
  /** What staff saw the order come to after the change. */
  readonly seenTotalPaise: number;
}

type DealtLine = Pick<OrderLine, 'id' | 'itemId' | 'size' | 'quantity' | 'paise' | 'state' | 'deal'>;

const dishOf = (line: Pick<OrderLine, 'itemId' | 'size'>): string => `${line.itemId}/${line.size}`;
const unitsOf = (lines: readonly Pick<OrderLine, 'quantity'>[]): number => lines.reduce((sum, line) => sum + line.quantity, 0);

/** How many of each line no longer have their whole combo. What the kitchen ran out of still counts, and is matched last. */
function brokenUnits<L extends DealtLine>(before: readonly L[], left: readonly L[], dealId: string): ReadonlyMap<string, number> {
  const inDeal = left.filter((line) => line.deal?.id === dealId);
  const dishes = [...new Set(before.filter((line) => line.deal?.id === dealId).map(dishOf))];
  const whole = Math.min(...dishes.map((dish) => unitsOf(inDeal.filter((line) => dishOf(line) === dish))));
  const broken = new Map<string, number>();
  for (const dish of dishes) {
    const lines = inDeal.filter((line) => dishOf(line) === dish);
    let extra = unitsOf(lines) - whole;
    for (const line of [...lines.filter((entry) => entry.state === 'unavailable'), ...lines.filter((entry) => entry.state !== 'unavailable')]) {
      const units = Math.min(extra, line.quantity);
      if (units > 0) broken.set(line.id, units);
      extra -= units;
    }
  }
  return broken;
}

/**
 * The lines left after taking some off. A combo with a dish gone isn't a combo: as many of its other dishes cost
 * what they did alone when they were ordered, and combos that are still whole keep theirs. (When the kitchen runs out instead, the guest keeps the deal.)
 */
export function withoutLines<L extends DealtLine>(lines: readonly L[], remove: readonly string[]): readonly L[] {
  const gone = lines.filter((line) => remove.includes(line.id));
  const deals = new Set(gone.flatMap((line) => (line.deal ? [line.deal.id] : [])));
  return [...deals].reduce<readonly L[]>(
    (left, dealId) => {
      const broken = brokenUnits(lines, left, dealId);
      return left.flatMap((line): readonly L[] => {
        const units = broken.get(line.id) ?? 0;
        if (!line.deal || units === 0) return [line];
        const { menuPaise, alone } = line.deal;
        const onItsOwn = { ...line, quantity: units, paise: alone?.paise ?? menuPaise, deal: alone && { id: alone.id, name: alone.name, menuPaise } };
        if (units === line.quantity) return [onItsOwn];
        let copy = 2;
        while (lines.some((other) => other.id === `${line.id}+${copy}`)) copy += 1;
        return [{ ...line, quantity: line.quantity - units }, { ...onItsOwn, id: `${line.id}+${copy}` }];
      });
    },
    lines.filter((line) => !gone.includes(line)),
  );
}

export function amendOrder(order: Order, { key, add, remove, seenTotalPaise }: Amendment, now: Date, by?: DoneBy): Order {
  if (order.changeKeys?.includes(key)) return order;
  if (isOver(order.state)) throw new OrderingError(`Order ${order.number} has finished. Start a new order instead.`);
  if (order.paidAt) throw new OrderingError(`Order ${order.number} is already paid. Start a new order for more dishes.`);
  const started = order.lines.find((line) => remove.includes(line.id) && line.state !== 'waiting');
  if (started) throw new OrderingError(`The kitchen has already started ${started.name}, so it stays on the order.`);
  const at = now.toISOString();
  const lines = [...withoutLines(order.lines, remove), ...add.map((line) => ({ ...line, addedAt: at }))];
  if (!lines.some((line) => line.state !== 'unavailable')) throw new OrderingError('That takes everything off. Cancel the order instead.');
  if (lines.length > MOST_LINES) throw new OrderingError(`Order ${order.number} is full. Start a new order for more dishes.`);
  const totalPaise = totalOf(lines.filter((line) => line.state !== 'unavailable'));
  if (totalPaise > MOST_PAISE) throw new OrderingError(`One order can’t come to more than ${rupeesText(MOST_PAISE)}. Start a new order for more dishes.`);
  if (totalPaise !== seenTotalPaise) throw new OrderingError('This order or its prices just changed. Check the new total, then send it again.');
  const takenOff = order.lines.filter((line) => remove.includes(line.id)).map(({ name, size, quantity }) => ({ name, size, quantity, at, by }));
  return { ...withLines(order, lines, at), ...(takenOff.length > 0 ? { takenOff: [...(order.takenOff ?? []), ...takenOff] } : {}), changeKeys: [...(order.changeKeys ?? []), key].slice(-KEYS_KEPT) };
}
