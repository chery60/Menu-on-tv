import { describe, expect, it } from 'vitest';
import type { GuestCategory } from '../../contract';
import { dish } from './fixtures';
import { filterCategories, hasBothDiets, isFiltering, isLong, NO_FILTER } from './menu-filter';

const categories: readonly GuestCategory[] = [
  { id: 'c1', name: 'Rolls', nameHi: 'रोल', dishes: [dish({ id: 'p', name: 'Paneer roll' }), dish({ id: 'k', name: 'Chicken kathi roll', diet: 'nonveg' })] },
  { id: 'c2', name: 'Chai and coffee', nameHi: '', dishes: [dish({ id: 'm', name: 'Masala chai', nameHi: 'मसाला चाय' }), dish({ id: 'f', name: 'Filter coffee', description: 'Strong and frothy' })] },
];
const ids = (typed: string, vegOnly = false) => filterCategories(categories, { typed, vegOnly }).flatMap((category) => category.dishes.map((entry) => entry.id));

describe('finding a dish', () => {
  it('shows everything until the guest asks for something', () => {
    expect(ids('  ')).toEqual(['p', 'k', 'm', 'f']);
    expect([isFiltering(NO_FILTER), isFiltering({ typed: ' ', vegOnly: false }), isFiltering({ typed: '', vegOnly: true })]).toEqual([false, false, true]);
  });

  it('finds by name in either language, by what it is, and by its category', () => {
    expect(ids('ROLL')).toEqual(['p', 'k']);
    expect(ids('चाय')).toEqual(['m']);
    expect(ids('frothy')).toEqual(['f']);
    expect(ids('coffee')).toEqual(['m', 'f']);
    expect(ids('pizza')).toEqual([]);
  });

  it('never shows a dish with meat or egg under Veg only, whatever was typed', () => {
    expect(ids('', true)).toEqual(['p', 'm', 'f']);
    expect(ids('roll', true)).toEqual(['p']);
    expect(ids('chicken', true)).toEqual([]);
  });

  it('offers Veg only where there is a choice, and the search on a long menu', () => {
    expect([hasBothDiets(categories), hasBothDiets(categories.slice(1)), hasBothDiets([])]).toEqual([true, false, false]);
    expect([isLong(categories), isLong([categories[0], categories[1], categories[0]].map((c) => ({ ...c, dishes: [...c.dishes, ...c.dishes] })))]).toEqual([false, true]);
  });
});
