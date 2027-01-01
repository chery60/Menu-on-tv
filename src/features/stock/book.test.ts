import { describe, expect, it } from 'vitest';
import type { Menu } from '@/features/menu/schema';
import { dish, later, menuOf, NOW } from '@/features/orders/test-fixtures';
import { addIngredient, changeIngredient, copyRecipe, recipeFor, saveUses, StockError, stopTracking } from './book';
import type { UseChange } from './contract';
import type { Level, Levels } from './movements';
import type { StockBook } from './schema';
import { costOf, lowStock, stockDishes, stockIngredients, withPrice } from './view';

const sizes = (...labels: readonly string[]) => ({ prices: labels.map((label, index) => ({ label, paise: 10_000 * (index + 1) })) });
const menuWith = (...labels: readonly string[]): Menu => menuOf({ id: 'mains', name: 'Mains', nameHi: '', items: [dish('roll', { name: 'Paneer roll' }), dish('thali', { name: 'Thali', ...sizes(...labels) })] } as unknown as Menu['categories'][number]);
const menu = menuWith('Half', 'Full');
const three = (['paneer', 'bread', 'milk'] as const).reduce<StockBook>((book, id) => addIngredient(book, { name: id === 'paneer' ? 'Paneer' : id, unit: id === 'bread' ? 'piece' : id === 'milk' ? 'litre' : 'kg' }, id), { ingredients: [], recipes: [] });
const put = (itemId: string, size: string, amount: string | null, ingredientId = 'paneer'): UseChange => ({ itemId, size, ingredientId, amount });
const taught = saveUses(three, menu, [put('roll', '', '100 g'), put('thali', 'Half', '50 g'), put('roll', '', '1', 'bread')], NOW);
const refusal = (run: () => unknown): StockError => {
  try {
    run();
  } catch (error) {
    if (error instanceof StockError) return error;
    throw error;
  }
  throw new Error('Expected a refusal.');
};

describe('ingredients', () => {
  it('never have the same name twice, however it is typed, and stop at 100', () => {
    expect(refusal(() => addIngredient(three, { name: ' pANEER ', unit: 'kg' }, 'x'))).toMatchObject({ message: 'You already track Paneer.', details: { ingredientId: 'paneer' } });
    expect(refusal(() => changeIngredient(three, { ingredientId: 'milk', name: 'paneer' }, false)).details).toEqual({ ingredientId: 'paneer' });
    expect(changeIngredient(three, { ingredientId: 'paneer', name: 'PANEER' }, false).ingredients[0].name).toBe('PANEER');
    const full = { ...three, ingredients: Array.from({ length: 100 }, (_, index) => ({ ...three.ingredients[0], id: `i${index}`, name: `n${index}` })) };
    expect(refusal(() => addIngredient(full, { name: 'one more', unit: 'kg' }, 'x')).message).toContain('100');
  });

  it('change only what is given, and an empty box takes a mark or a price away', () => {
    const set = changeIngredient(three, { ingredientId: 'paneer', warnAt: '500 g', price: '400' }, true);
    expect(set.ingredients[0]).toEqual({ id: 'paneer', name: 'Paneer', unit: 'kg', warnAt: 500, pricePaise: 40_000 });
    expect(changeIngredient(set, { ingredientId: 'paneer', warnAt: ' ' }, true).ingredients[0]).toMatchObject({ warnAt: null, pricePaise: 40_000 });
    expect(changeIngredient(set, { ingredientId: 'paneer', price: null }, true).ingredients[0]).toMatchObject({ warnAt: 500, pricePaise: null });
    for (const wrong of [{ warnAt: '0.5 g' }, { price: 'cheap' }, { price: '8.505' }]) expect(refusal(() => changeIngredient(three, { ingredientId: 'paneer', ...wrong }, false)).message).not.toBe('');
    expect(refusal(() => changeIngredient(three, { ingredientId: 'gone', name: 'x' }, false)).message).toContain('isn’t tracked');
  });

  it('keep their unit once they are in a recipe or have moved, and lose what was in the old one', () => {
    const marked = changeIngredient(three, { ingredientId: 'milk', warnAt: '2', price: '60' }, false);
    expect(changeIngredient(marked, { ingredientId: 'milk', unit: 'kg' }, false).ingredients[2]).toEqual({ id: 'milk', name: 'milk', unit: 'kg', warnAt: null, pricePaise: null });
    expect(changeIngredient(marked, { ingredientId: 'milk', unit: 'litre' }, true)).toEqual(marked);
    expect(refusal(() => changeIngredient(marked, { ingredientId: 'milk', unit: 'kg' }, true)).message).toContain('already in use');
    expect(refusal(() => changeIngredient(taught, { ingredientId: 'paneer', unit: 'litre' }, false)).message).toContain('already in use');
  });

  it('leave every recipe when they aren’t tracked any more', () => {
    const left = stopTracking(taught, 'paneer');
    expect(left.recipes).toMatchObject([{ itemId: 'roll', uses: [{ ingredientId: 'bread' }] }]);
    expect(left.ingredients.map(({ id }) => id)).toEqual(['bread', 'milk']);
  });
});

describe('recipes', () => {
  it('keep the time of an amount that stays the same, and nothing else', () => {
    const again = saveUses(taught, menu, [put('roll', '', '0.1 kg'), put('roll', '', '2', 'bread')], later(5));
    expect(recipeFor(again, { itemId: 'roll', size: '' })?.uses).toEqual([
      { ingredientId: 'paneer', amount: 100, since: NOW.toISOString() },
      { ingredientId: 'bread', amount: 2, since: later(5).toISOString() },
    ]);
    expect(saveUses(taught, menu, [put('thali', 'Half', null)], NOW).recipes.map(({ itemId }) => itemId)).toEqual(['roll']);
  });

  it('save all or nothing, and only for what is on the menu, with 15 ingredients at most', () => {
    expect(refusal(() => saveUses(three, menu, [put('roll', '', '100 g'), put('thali', 'Half', 'some')], NOW)).details.problems).toHaveProperty('paneer');
    for (const gone of [put('pizza', '', '1 kg'), put('thali', '', '1 kg'), put('roll', 'Half', '1 kg')]) expect(refusal(() => saveUses(three, menu, [gone], NOW)).message).toContain('menu has changed');
    const many = { ...three, ingredients: Array.from({ length: 16 }, (_, index) => ({ ...three.ingredients[0], id: `i${index}`, name: `n${index}` })) };
    const uses = many.ingredients.map(({ id }) => put('roll', '', '1 g', id));
    expect(saveUses(many, menu, uses.slice(0, 15), NOW).recipes[0].uses).toHaveLength(15);
    expect(refusal(() => saveUses(many, menu, uses, NOW)).message).toContain('Paneer roll already has 15');
  });

  it('of a renamed size are asked about until one answer, and what was ordered before still has its own', () => {
    const renamed = menuWith('Small', 'Full');
    expect(stockDishes(taught, renamed)[1]).toMatchObject({ sizes: [{ size: 'Small', uses: [], cost: null }, { size: 'Full' }], lost: [{ size: 'Half', uses: [{ ingredientId: 'paneer', amount: 50 }], couldBeFor: ['Small', 'Full'] }] });
    const answered = copyRecipe(taught, renamed, { itemId: 'thali', size: 'Half' }, { itemId: 'thali', size: 'Small' }, later(9));
    expect(stockDishes(answered, renamed)[1]).toMatchObject({ sizes: [{ size: 'Small', uses: [{ ingredientId: 'paneer', amount: 50 }] }, { size: 'Full', uses: [] }], lost: [] });
    expect(recipeFor(answered, { itemId: 'thali', size: 'Half' })?.uses[0].since).toBe(NOW.toISOString());
    expect(recipeFor(answered, { itemId: 'thali', size: 'Small' })?.uses[0].since).toBe(later(9).toISOString());
  });

  it('copy from one size or dish to another, taking the place of what was there', () => {
    const copied = copyRecipe(taught, menu, { itemId: 'roll', size: '' }, { itemId: 'thali', size: 'Half' }, NOW);
    expect(recipeFor(copied, { itemId: 'thali', size: 'Half' })?.uses.map(({ amount }) => amount)).toEqual([100, 1]);
    expect(recipeFor(copied, { itemId: 'roll', size: '' })).toEqual(recipeFor(taught, { itemId: 'roll', size: '' }));
    expect(refusal(() => copyRecipe(taught, menu, { itemId: 'thali', size: 'Full' }, { itemId: 'roll', size: '' }, NOW)).message).toContain('menu has changed');
  });
});

describe('what people see', () => {
  const priced = changeIngredient(changeIngredient(taught, { ingredientId: 'paneer', price: '400', warnAt: '500 g' }, true), { ingredientId: 'bread', price: '8.50', warnAt: '10' }, true);
  const level = (amount: number) => ({ level: amount, counted: { amount, at: NOW.toISOString() } });

  it('costs 100 g at ₹400 a kg and a bun at ₹8.50 at ₹48.50, and asks for a price that is missing', () => {
    const uses = recipeFor(priced, { itemId: 'roll', size: '' })?.uses ?? [];
    expect(costOf(priced, uses)).toEqual({ kind: 'cost', paise: 4_850 });
    expect(costOf(changeIngredient(priced, { ingredientId: 'bread', price: '' }, true), uses)).toEqual({ kind: 'needs-price', ingredients: ['bread'] });
    expect(stockDishes(priced, menu)[1].sizes.map(({ cost }) => cost)).toEqual([{ kind: 'cost', paise: 2_000 }, null]);
  });

  it('lists the low ones first, then by name, and never warns before a count or without a mark', () => {
    const levels: Levels = new Map<string, Level>([['paneer', level(500)], ['bread', { level: null, counted: null }]]);
    expect(stockIngredients(priced, menu, levels).map(({ id, isLow, level: left }) => [id, isLow, left])).toEqual([['paneer', true, 500], ['bread', false, null], ['milk', false, null]]);
    expect(stockIngredients(priced, menu, new Map([['milk', level(0)], ['paneer', level(501)]])).some(({ isLow }) => isLow)).toBe(false);
    expect(stockIngredients(priced, menu, levels)[0].dishes).toEqual([{ itemId: 'roll', name: 'Paneer roll' }, { itemId: 'thali', name: 'Thali' }]);
  });

  it('keeps prices out of what everyone reads', () => {
    const [ingredient] = stockIngredients(priced, menu, new Map());
    expect(Object.keys(ingredient).sort()).toEqual(['dishes', 'id', 'isLow', 'lastCount', 'level', 'name', 'unit', 'warnAt']);
    expect(withPrice(priced, stockIngredients(priced, menu, new Map()).find(({ id }) => id === 'paneer') ?? ingredient).pricePaise).toBe(40_000);
  });

  it('puts the most urgent first on Today, with which dishes are sold out already', () => {
    const soldOut: Menu = { ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.map((item) => (item.id === 'thali' ? { ...item, soldOutOn: '2026-12-29' } : item)) })) };
    const low = lowStock(priced, soldOut, new Map([['paneer', level(400)], ['bread', level(-1)], ['milk', level(0)]]), '2026-12-29');
    expect(low).toEqual([
      { id: 'bread', name: 'bread', unit: 'piece', level: -1, dishes: [{ itemId: 'roll', name: 'Paneer roll', soldOut: false }] },
      { id: 'paneer', name: 'Paneer', unit: 'kg', level: 400, dishes: [{ itemId: 'roll', name: 'Paneer roll', soldOut: false }, { itemId: 'thali', name: 'Thali', soldOut: true }] },
    ]);
  });
});
