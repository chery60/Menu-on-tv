import { describe, expect, it } from 'vitest';
import type { Order, OrderLine } from '@/features/orders/schema';
import { later, line, NOW, order } from '@/features/orders/test-fixtures';
import { book, compareOrders, isSameRecord, newerCounts, type Level, type Levels, type MadeMovement, type RecordMovement } from './movements';
import type { Recipe } from './schema';

const at = (minutes: number): string => later(minutes).toISOString();
const LONG_AGO = at(-1_000);
const recipe = (amounts: Record<string, number>, change: Partial<Recipe> & { readonly since?: string } = {}): Recipe => ({ itemId: change.itemId ?? 'roll', size: change.size ?? '', uses: Object.entries(amounts).map(([ingredientId, amount]) => ({ ingredientId, amount, since: change.since ?? LONG_AGO })) });
const rolls = (change: Partial<OrderLine> = {}): OrderLine => line({ itemId: 'roll', quantity: 2, ...change });
const started = (minutes: number): Partial<OrderLine> => ({ state: 'cooking', startedAt: at(minutes) });
const dayOf = (time: string): string => time.slice(0, 10);

/** Keeps comparing one order as it changes, as storage does. */
function kitchen(recipes: readonly Recipe[] = [recipe({ paneer: 100 })], levels: Levels = new Map([['paneer', { level: 1_000, counted: { amount: 1_000, at: LONG_AGO } }]])) {
  let state = { recipes, levels, movements: [] as readonly MadeMovement[] };
  const add = (changes: Parameters<typeof book>[0]): void => {
    const booked = book(changes, state.levels);
    state = { ...state, levels: new Map([...state.levels, ...booked.levels]), movements: [...state.movements, ...booked.movements.filter((entry) => entry.kind === 'made')] };
  };
  return {
    /** What is left of it once stock has seen these orders, twice. */
    after(...orders: readonly Order[]): number | null | undefined {
      add(compareOrders(orders, state.movements, state.recipes, dayOf));
      expect(compareOrders(orders, state.movements, state.recipes, dayOf)).toEqual([]);
      return state.levels.get('paneer')?.level;
    },
    teach: (...changed: readonly Recipe[]): void => void (state = { ...state, recipes: changed }),
    enter: (kind: RecordMovement['kind'], amount: number, minutes: number): void => add([{ kind, ingredientId: 'paneer', amount, at: at(minutes), day: '2026-12-29', key: `k${minutes}`, by: { userId: 'u', role: 'owner' } }]),
    movements: () => state.movements,
  };
}

const waiting = order({ lines: [rolls()] });
const cooking = order({ lines: [rolls(started(1))], state: 'preparing' });
const cancelled = (from: Order): Order => ({ ...from, state: 'cancelled', endedAt: at(9) });

describe('what an order takes', () => {
  it('is nothing until it is started, and then once, through done, paid and completed', () => {
    const stock = kitchen();
    expect(stock.after(waiting)).toBe(1_000);
    expect(stock.after(cooking)).toBe(800);
    const done = { ...cooking, lines: [rolls({ ...started(1), state: 'done', doneAt: at(5) })], state: 'ready' as const };
    expect(stock.after(done)).toBe(800);
    expect(stock.after({ ...done, paidAt: at(6) })).toBe(800);
    expect(stock.after({ ...done, paidAt: at(6), state: 'completed', endedAt: at(7) })).toBe(800);
    expect(stock.movements()).toEqual([{ kind: 'made', ingredientId: 'paneer', orderId: 'o1', lineId: 'o1:1', portions: 2, amount: -200, at: at(1), day: '2026-12-29', settled: false }]);
  });

  it('comes back when a start is undone, and goes again with the next start', () => {
    const stock = kitchen();
    stock.after(cooking);
    expect(stock.after({ ...waiting, startedAt: at(1), state: 'preparing' })).toBe(1_000);
    expect(stock.after(order({ lines: [rolls(started(4))], state: 'preparing' }))).toBe(800);
    expect(stock.after(waiting)).toBe(1_000);
  });

  it('stays gone when a paid order’s start is undone, and comes back when it is cancelled before anyone starts it', () => {
    const stock = kitchen();
    expect(stock.after({ ...waiting, paidAt: at(2) })).toBe(800);
    expect(stock.after({ ...cooking, paidAt: at(2) })).toBe(800);
    expect(stock.after({ ...waiting, paidAt: at(2) })).toBe(800);
    expect(stock.after(cancelled({ ...waiting, paidAt: at(2) }))).toBe(1_000);
  });

  it('is only what was started, once it is cancelled or closed unpaid', () => {
    const one = order({ lines: [rolls(started(1)), rolls({ id: 'o1:2', quantity: 1 })], state: 'preparing' });
    for (const over of [cancelled(one), { ...one, state: 'closed' as const, endedAt: at(360) }, cancelled({ ...one, paidAt: at(2) })]) {
      const stock = kitchen();
      stock.after(one);
      stock.after({ ...one, paidAt: over.paidAt });
      expect(stock.after(over)).toBe(800);
    }
    expect(kitchen().after(cancelled(waiting))).toBe(1_000);
  });

  it('comes back for a dish that ran out or was taken off, and not for the others', () => {
    const both = order({ lines: [rolls(started(1)), rolls({ id: 'o1:2', quantity: 3, ...started(2) })], state: 'preparing' });
    const stock = kitchen();
    expect(stock.after(both)).toBe(500);
    expect(stock.after({ ...both, lines: [rolls(started(1)), rolls({ id: 'o1:2', quantity: 3, ...started(2), state: 'unavailable', doneAt: at(3) })] })).toBe(800);
    expect(stock.after({ ...both, lines: [rolls({ id: 'o1:2', quantity: 3, ...started(2) })] })).toBe(700);
  });

  it('follows a quantity that changes, and a dish added later', () => {
    const stock = kitchen();
    stock.after(cooking);
    expect(stock.after({ ...cooking, lines: [rolls({ ...started(1), quantity: 5 })] })).toBe(500);
    expect(stock.after({ ...cooking, lines: [rolls({ ...started(1), quantity: 1 })] })).toBe(900);
    expect(stock.after({ ...cooking, lines: [rolls({ ...started(1), quantity: 1 }), rolls({ id: 'o1:new-1', ...started(8) })] })).toBe(700);
  });

  it('counts a line that a broken combo split as the one that was ordered', () => {
    const stock = kitchen();
    stock.after(cooking);
    expect(stock.after({ ...cooking, lines: [rolls({ ...started(1), quantity: 1 }), rolls({ id: 'o1:1+2', ...started(1), quantity: 1 })] })).toBe(800);
    expect(stock.after({ ...cooking, lines: [rolls({ ...started(1), quantity: 1 })] })).toBe(900);
  });

  it('is nothing for a test order, a dish without a recipe or another size', () => {
    expect(kitchen().after({ ...cooking, test: true })).toBe(1_000);
    expect(kitchen([recipe({ paneer: 100 }, { itemId: 'tikka' })]).after(cooking)).toBe(1_000);
    expect(kitchen([recipe({ paneer: 100 }, { size: 'Half' })]).after(cooking)).toBe(1_000);
  });
});

describe('a recipe', () => {
  it('counts from when it was saved: nothing for what was made before', () => {
    const stock = kitchen([recipe({ paneer: 100 }, { since: at(2) })]);
    expect(stock.after(cooking)).toBe(1_000);
    expect(stock.after({ ...cooking, id: 'o2', lines: [rolls({ id: 'o2:1', ...started(3) })] })).toBe(800);
  });

  it('that changes gives back what was taken, and takes the new amount next', () => {
    const stock = kitchen();
    stock.after(cooking);
    stock.teach(recipe({ paneer: 150 }, { since: at(3) }));
    expect(stock.after(cooking)).toBe(800);
    expect(stock.after({ ...cooking, lines: [rolls({ ...started(1), quantity: 1 })] })).toBe(900);
    expect(stock.after(waiting)).toBe(1_000);
    expect(stock.after({ ...cooking, lines: [rolls(started(5))] })).toBe(700);
  });

  it('that is gone still gives back what it took, of every ingredient', () => {
    const stock = kitchen([recipe({ paneer: 100, bread: 1 })]);
    stock.after(cooking);
    stock.teach();
    expect(stock.after(waiting)).toBe(1_000);
    expect(stock.movements().map(({ ingredientId, portions, amount }) => [ingredientId, portions, amount])).toEqual([['paneer', 2, -200], ['bread', 2, -2], ['paneer', -2, 200], ['bread', -2, 2]]);
  });
});

describe('a count', () => {
  it('settles what was made before it, whenever we hear of it, and not what was made after', () => {
    const stock = kitchen();
    stock.enter('counted', 3_000, 30);
    expect(stock.after(cooking)).toBe(3_000);
    expect(stock.movements()).toMatchObject([{ amount: -200, settled: true }]);
    expect(stock.after(waiting)).toBe(3_000);
    expect(stock.after({ ...cooking, id: 'o2', lines: [rolls({ id: 'o2:1', quantity: 1, ...started(60) })] })).toBe(2_900);
  });

  it('leaves alone what is put back of a dish made before it', () => {
    const stock = kitchen();
    stock.after(cooking);
    stock.enter('counted', 500, 30);
    expect(stock.after(waiting)).toBe(500);
  });

  it('starts the number: nothing before it does', () => {
    const stock = kitchen(undefined, new Map());
    stock.enter('bought', 2_000, 0);
    expect(stock.after(cooking)).toBeNull();
    stock.enter('counted', 700, 30);
    stock.enter('bought', 1_000, 31);
    stock.enter('wasted', -50, 32);
    expect(stock.after(cooking)).toBe(1_650);
  });

  it('goes below zero when more was used than we know of', () => {
    const stock = kitchen(undefined, new Map([['paneer', { level: 100, counted: { amount: 100, at: LONG_AGO } }]]));
    expect(stock.after(cooking)).toBe(-100);
  });
});

describe('a count or a purchase that is sent', () => {
  const entry = (kind: RecordMovement['kind'], amount: number): RecordMovement => ({ kind, ingredientId: 'paneer', amount, at: NOW.toISOString(), day: '2026-12-29', key: 'k', by: { userId: 'u', role: 'staff' } });
  const counted: Level = { level: 3_000, counted: { amount: 3_000, at: at(5) } };
  const levels: Levels = new Map([['paneer', counted]]);

  it('meets a newer count unless it was seen, and only counts can', () => {
    const newer = [{ ingredientId: 'paneer', amount: 3_000, at: at(5) }];
    const seen = (time: string | null) => newerCounts({ movements: [entry('counted', 2_500)], seenCounts: new Map([['paneer', time]]) }, levels);
    expect([seen(null), seen(at(1)), seen(at(5))]).toEqual([newer, newer, []]);
    expect(newerCounts({ movements: [entry('bought', 1)], seenCounts: new Map() }, levels)).toEqual([]);
  });

  it('is the same one again only with the same numbers', () => {
    expect(isSameRecord([entry('bought', 5)], [{ ...entry('bought', 5), at: at(3) }])).toBe(true);
    expect(isSameRecord([entry('bought', 5)], [entry('bought', 6)])).toBe(false);
    expect(isSameRecord([entry('bought', 5)], [entry('bought', 5), { ...entry('bought', 5), ingredientId: 'bread' }])).toBe(false);
  });
});
