import { describe, expect, it } from 'vitest';
import { DEMO_RESTAURANT } from '@/content/demo-restaurant';
import { cafeRestaurant, findDish, pageOf, withDish } from './menu';

describe('withDish', () => {
  it('changes only the dish asked for and leaves the original menu alone', () => {
    const next = withDish(DEMO_RESTAURANT, 'masala-chai', { price: 35 });

    expect(findDish(next, 'masala-chai')?.price).toBe(35);
    expect(findDish(DEMO_RESTAURANT, 'masala-chai')?.price).toBe(30);
    expect(findDish(next, 'samosa')).toEqual(findDish(DEMO_RESTAURANT, 'samosa'));
  });

  it('keeps a price between 5 and 995 rupees', () => {
    expect(findDish(withDish(DEMO_RESTAURANT, 'samosa', { price: 0 }), 'samosa')?.price).toBe(5);
    expect(findDish(withDish(DEMO_RESTAURANT, 'samosa', { price: 2000 }), 'samosa')?.price).toBe(995);
  });

  it('marks a dish sold out without touching its price', () => {
    expect(findDish(withDish(DEMO_RESTAURANT, 'samosa', { soldOut: true }), 'samosa')).toMatchObject({ price: 40, soldOut: true });
  });
});

describe('cafeRestaurant', () => {
  it('plays only the combo, with the true total of the two dishes struck through', () => {
    const { promos, ads } = cafeRestaurant(withDish(DEMO_RESTAURANT, 'masala-chai', { price: 35 }));

    expect(promos).toEqual([expect.objectContaining({ kind: 'combo', price: 59, wasPrice: 75 })]);
    expect(ads).toEqual([]);
  });

  it('drops the combo when a dish in it is sold out', () => {
    expect(cafeRestaurant(withDish(DEMO_RESTAURANT, 'samosa', { soldOut: true })).promos).toEqual([]);
    expect(cafeRestaurant(withDish(DEMO_RESTAURANT, 'masala-chai', { soldOut: true })).promos).toEqual([]);
  });

  it('drops the combo once buying the two apart costs no more', () => {
    expect(cafeRestaurant(withDish(DEMO_RESTAURANT, 'samosa', { price: 25 })).promos).toEqual([]);
  });
});

describe('pageOf', () => {
  it('finds the menu page a dish is on, and the first page for an unknown dish', () => {
    expect(pageOf(DEMO_RESTAURANT, 'masala-chai')).toBe(0);
    expect(pageOf(DEMO_RESTAURANT, 'mojito')).toBeGreaterThan(0);
    expect(pageOf(DEMO_RESTAURANT, 'no-such-dish')).toBe(0);
  });
});
