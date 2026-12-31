import { describe, expect, it } from 'vitest';
import { ALLERGENS } from '@/features/menu/allergens';
import { allergenKey, ALLERGEN_MARKS, caloriesText } from './fssai';

describe('calories and allergens in words (MT-29)', () => {
  it('says the calories, then the serving', () => {
    expect(caloriesText({ kcal: 320, serving: '250 ml' })).toBe('320 kcal, 250 ml');
    expect(caloriesText({ kcal: 0 })).toBe('0 kcal');
    expect(caloriesText({ kcal: 1240 })).toBe('1,240 kcal');
    expect(caloriesText({ serving: '250 ml' })).toBe('');
  });

  it('explains only the marks on the slide, each once, in one order', () => {
    expect(allergenKey([{ allergens: ['milk'] }, {}, { allergens: ['milk', 'gluten'] }])).toEqual([
      { mark: 'Gl', name: 'Gluten' },
      { mark: 'Mi', name: 'Milk' },
    ]);
    expect(allergenKey([{}])).toEqual([]);
  });

  it('gives every allergen its own mark', () => {
    expect(new Set(ALLERGENS.map((allergen) => ALLERGEN_MARKS[allergen])).size).toBe(ALLERGENS.length);
  });
});
