import type { StoredRole } from '@/features/accounts/roles';
import type { Order, OrderLine } from '@/features/orders/schema';
import type { LastCount, NewerCount, RecordKind } from './contract';
import type { Recipe } from './schema';

/** How stock moves (ADR-016), as pure functions that both kinds of storage run while they hold the restaurant's stock. */

/** What a dish took, or gave back. */
export interface MadeMovement {
  readonly kind: 'made';
  readonly ingredientId: string;
  readonly orderId: string;
  /** The line as it was ordered: one that was split later still counts as itself. */
  readonly lineId: string;
  /** Below zero when they were put back. */
  readonly portions: number;
  /** Below zero for what was taken. */
  readonly amount: number;
  /** When the dish was made. What is put back has the time of what it returns. */
  readonly at: string;
  readonly day: string;
  /** It was counted after the dish was made, so the level stayed as it was. */
  readonly settled: boolean;
}

/** What someone entered. */
export interface RecordMovement {
  readonly kind: RecordKind;
  readonly ingredientId: string;
  /** Below zero for what was wasted. For a count, what was left. */
  readonly amount: number;
  readonly at: string;
  readonly day: string;
  readonly key: string;
  readonly by: { readonly userId: string; readonly role: StoredRole };
}

export type Movement = MadeMovement | RecordMovement;
type Change = Omit<MadeMovement, 'settled'>;

/** Null until the first count. */
export interface Level {
  readonly level: number | null;
  readonly counted: LastCount | null;
}

export type Levels = ReadonlyMap<string, Level>;

const NOT_COUNTED: Level = { level: null, counted: null };

/* ---- What dishes take ---- */

/** Portions of one line that stock is taken for. */
function portionsMade(order: Order, line: OrderLine): number {
  if (order.test || line.state === 'unavailable') return 0;
  if (line.startedAt !== null) return line.quantity;
  if (order.state === 'cancelled') return 0;
  return order.paidAt !== null || order.state === 'completed' ? line.quantity : 0;
}

const madeAt = (order: Order, line: OrderLine): string => line.startedAt ?? order.paidAt ?? order.endedAt ?? order.updatedAt;

/** The line a guest ordered. A combo that broke splits one in two, as "…:1" and "…:1+2" (see `withoutLines`). */
const orderedLine = (lineId: string): string => lineId.split('+')[0];

/** Portions made at one time, and all they took. */
interface Taken {
  readonly at: string;
  readonly day: string;
  readonly portions: number;
  readonly amounts: ReadonlyMap<string, number>;
}

/** What one line has taken and not given back, oldest first. */
function stillTaken(movements: readonly MadeMovement[]): readonly Taken[] {
  const times = [...Map.groupBy(movements, (movement) => movement.at)].sort(([a], [b]) => a.localeCompare(b));
  return times.flatMap(([at, then]): readonly Taken[] => {
    const ingredients = [...Map.groupBy(then, (movement) => movement.ingredientId)];
    const portions = Math.max(...ingredients.map(([, moved]) => moved.reduce((sum, movement) => sum + movement.portions, 0)));
    const amounts = new Map(ingredients.map(([id, moved]) => [id, moved.reduce((sum, movement) => sum - movement.amount, 0)]));
    return portions > 0 ? [{ at, day: then[0].day, portions, amounts }] : [];
  });
}

/** Gives back so many portions, the last ones made first: exactly what they took, whatever the recipe says now. */
function putBack(line: Pick<Change, 'orderId' | 'lineId'>, taken: readonly Taken[], count: number): readonly Change[] {
  let left = count;
  return taken.toReversed().flatMap(({ at, day, portions, amounts }) => {
    const back = Math.min(left, portions);
    left -= back;
    if (back === 0) return [];
    return [...amounts].filter(([, amount]) => amount > 0).map(([ingredientId, amount]): Change => ({ kind: 'made', ...line, ingredientId, portions: -back, amount: Math.round((amount * back) / portions), at, day }));
  });
}

/** `parts` is everything one ordered line became. */
function compareLine(order: Order, lineId: string, parts: readonly OrderLine[], movements: readonly MadeMovement[], recipes: readonly Recipe[], dayOf: (at: string) => string): readonly Change[] {
  const line = { orderId: order.id, lineId };
  const taken = stillTaken(movements);
  const made = parts.filter((part) => portionsMade(order, part) > 0);
  const more = made.reduce((sum, part) => sum + part.quantity, 0) - taken.reduce((sum, { portions }) => sum + portions, 0);
  if (more <= 0) return putBack(line, taken, -more);
  const [{ itemId, size }] = made;
  const at = made.map((part) => madeAt(order, part)).sort().at(-1) as string;
  const uses = recipes.find((recipe) => recipe.itemId === itemId && recipe.size === size)?.uses ?? [];
  // An amount counts from when it was saved: a dish made before that takes none of it.
  return uses.filter((use) => use.since <= at).map(({ ingredientId, amount }): Change => ({ kind: 'made', ...line, ingredientId, portions: more, amount: -amount * more, at, day: dayOf(at) }));
}

/**
 * What to write down so that stock agrees with what was made of these orders. It compares portions, never amounts, so a
 * new recipe changes nothing already taken, and running it again gives nothing. `movements` are all of these orders' own.
 */
export function compareOrders(orders: readonly Order[], movements: readonly MadeMovement[], recipes: readonly Recipe[], dayOf: (at: string) => string): readonly Change[] {
  const byOrder = Map.groupBy(movements, (movement) => movement.orderId);
  return orders.flatMap((order) => {
    const parts = Map.groupBy(order.lines, (line) => orderedLine(line.id));
    const taken = Map.groupBy(byOrder.get(order.id) ?? [], (movement) => movement.lineId);
    // A line that was taken off the order is only in what was taken.
    const lineIds = [...new Set([...parts.keys(), ...taken.keys()])];
    return lineIds.flatMap((lineId) => compareLine(order, lineId, parts.get(lineId) ?? [], taken.get(lineId) ?? [], recipes, dayOf));
  });
}

/* ---- What it does to the level ---- */

export interface Booked {
  readonly movements: readonly Movement[];
  /** Only those that moved. */
  readonly levels: Levels;
}

/** A count settles every dish made before it, whenever we hear of that dish. */
const isSettled = (counted: LastCount | null, { kind, at }: Change | RecordMovement): boolean => kind === 'made' && counted !== null && counted.at > at;

function afterwards({ level, counted }: Level, change: Change | RecordMovement): Level {
  if (change.kind === 'counted') return { level: change.amount, counted: { amount: change.amount, at: change.at } };
  return { level: level === null || isSettled(counted, change) ? level : level + change.amount, counted };
}

/** Writes these down one after another, with what they leave. */
export function book(changes: readonly (Change | RecordMovement)[], before: Levels): Booked {
  return changes.reduce<Booked>(
    ({ movements, levels }, change) => {
      const level = levels.get(change.ingredientId) ?? before.get(change.ingredientId) ?? NOT_COUNTED;
      const movement: Movement = change.kind === 'made' ? { ...change, settled: isSettled(level.counted, change) } : change;
      return { movements: [...movements, movement], levels: new Map([...levels, [change.ingredientId, afterwards(level, change)]]) };
    },
    { movements: [], levels: new Map() },
  );
}

/* ---- What people enter ---- */

export interface RecordRequest {
  /** One for each ingredient, all with one key. */
  readonly movements: readonly RecordMovement[];
  /** For a count: when each ingredient was last counted as far as the person saw, null for never. */
  readonly seenCounts: ReadonlyMap<string, string | null>;
}

/** Counts made since the person looked. */
export function newerCounts({ movements, seenCounts }: RecordRequest, levels: Levels): readonly NewerCount[] {
  return movements.flatMap(({ kind, ingredientId }) => {
    const counted = levels.get(ingredientId)?.counted ?? null;
    return kind === 'counted' && counted !== null && counted.at !== (seenCounts.get(ingredientId) ?? null) ? [{ ingredientId, ...counted }] : [];
  });
}

/** Whether an earlier try with the same key wrote down these same numbers. */
export const isSameRecord = (before: readonly RecordMovement[], now: readonly RecordMovement[]): boolean =>
  before.length === now.length && now.every(({ kind, ingredientId, amount }) => before.some((saved) => saved.kind === kind && saved.ingredientId === ingredientId && saved.amount === amount));
