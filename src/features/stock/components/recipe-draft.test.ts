import { describe, expect, it } from 'vitest';
import type { RecipeUse, StockDish } from '../contract';
import { draftText, toDraft } from './amount-box';
import { saysIngredient } from './common';
import { amountOf, changesIn, draftFrom, partsOf, setOwn, smallerGuess, tick } from './recipe-draft';

const uses = (amount: number | null): readonly RecipeUse[] => [{ ingredientId: 'bread', amount: 1 }, ...(amount === null ? [] : [{ ingredientId: 'paneer', amount }])];
const dish = (itemId: string, sizes: Readonly<Record<string, number | null>>): StockDish => ({
  itemId,
  name: itemId,
  nameHi: '',
  category: 'Snacks',
  lost: [],
  sizes: Object.entries(sizes).map(([size, amount]) => ({ size, pricePaise: 10_000, uses: uses(amount), cost: null })),
});
const MENU = partsOf([dish('roll', { '': 100 }), dish('tikka', { Half: 100, Full: 250 }), dish('chai', { '': null })]);

describe('how much of an ingredient goes in each dish', () => {
  it('opens with the amount most dishes have in the one box, and the others as their own', () => {
    const draft = draftFrom(MENU, 'paneer', 'kg');
    expect([...draft.ticked]).toEqual(['roll/', 'tikka/Half', 'tikka/Full']);
    expect(draftText(draft.each, 'kg')).toBe('100 g');
    expect(draftText(amountOf(draft, 'tikka/Full'), 'kg')).toBe('250 g');
    expect(changesIn(draft, MENU, 'paneer', 'kg')).toEqual([]);
  });

  it('starts empty in grams', () => {
    expect(draftFrom(MENU, 'milk', 'litre')).toMatchObject({ each: { typed: '', small: true }, own: {} });
  });

  it('sends only what changed: the one amount, a dish that lost it, and never the rest of the menu', () => {
    const opened = draftFrom(MENU, 'paneer', 'kg');
    const changed = tick({ ...opened, each: { typed: '120', small: true } }, ['roll/'], false);
    expect(changesIn(changed, MENU, 'paneer', 'kg')).toEqual([
      { itemId: 'roll', size: '', ingredientId: 'paneer', amount: null },
      { itemId: 'tikka', size: 'Half', ingredientId: 'paneer', amount: '120 g' },
    ]);
  });

  it('keeps a dish’s own amount when the one box changes, until it is unticked', () => {
    const own = setOwn(tick(draftFrom(MENU, 'milk', 'litre'), ['chai/', 'roll/'], true), 'chai/', { typed: '150', small: true });
    const filled = { ...own, each: { typed: '80', small: true } };
    expect(['chai/', 'roll/'].map((key) => draftText(amountOf(filled, key), 'litre'))).toEqual(['150 ml', '80 ml']);
    expect(tick(filled, ['chai/'], false).own).toEqual({});
  });
});

describe('the amount box', () => {
  it('sends the number with the side of the switch, or as it was typed', () => {
    expect(draftText({ typed: ' 1.2 ', small: false }, 'kg')).toBe('1.2 kg');
    expect(draftText({ typed: '400', small: true }, 'litre')).toBe('400 ml');
    expect(draftText({ typed: '12', small: false }, 'piece')).toBe('12');
    expect(draftText({ typed: '400g', small: false }, 'kg')).toBe('400g');
    expect(draftText({ typed: '  ', small: false }, 'kg')).toBe('');
  });

  it('puts a kept amount back as it would be typed', () => {
    expect([toDraft(1_200, 'kg'), toDraft(400, 'kg'), toDraft(12_345_000, 'kg'), toDraft(12, 'piece')]).toEqual([
      { typed: '1.2', small: false },
      { typed: '400', small: true },
      { typed: '12345', small: false },
      { typed: '12', small: false },
    ]);
  });
});

it('finds dishes that say the ingredient, in English, Hindi and the ways a menu writes it', () => {
  const says = (name: string, ingredient: string, nameHi = ''): boolean => saysIngredient({ name, nameHi }, ingredient);
  expect([says('Paneer roll', 'Paneer'), says('Aloo tikki', 'Potato'), says('Egg puff', 'Eggs'), says('Roll', 'Paneer', 'पनीर रोल'), says('Butter naan', 'Amul butter')]).toEqual([true, true, true, true, false]);
  expect(says('Masala chai', 'Milk')).toBe(false);
});

describe('an amount too big for one dish', () => {
  const on = (typed: string, small = false) => ({ typed, small });

  it('is probably the same number on the small unit', () => {
    expect(smallerGuess(on('120'), 'litre', [])).toEqual(on('120', true));
    expect(smallerGuess(on('100'), 'kg', [])).toEqual(on('100', true));
  });

  it('is left alone when it is ordinary, was said to be right, or has no small unit', () => {
    expect(smallerGuess(on('5'), 'kg', [])).toBeNull();
    expect(smallerGuess(on('120', true), 'litre', [])).toBeNull();
    expect(smallerGuess(on('8'), 'kg', ['8 kg'])).toBeNull();
    expect(smallerGuess(on('7.5'), 'kg', [])).toBeNull();
    expect(smallerGuess(on('6000'), 'piece', [])).toBeNull();
  });
});
