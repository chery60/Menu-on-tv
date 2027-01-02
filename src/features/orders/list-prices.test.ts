import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { promoSchema, type Promo } from '@/features/promos/schema';
import { localClock } from '@/lib/local-date';
import { DishPicker } from './components/counter/dish-picker';
import { priceCart } from './components/guest/cart';
import { dish, menu } from './components/guest/fixtures';
import { Combos, Prices } from './components/guest/parts';
import { KioskStart } from './components/kiosk/kiosk-start';
import type { Deal } from './deals';
import { cheapestSize, combosWith, listPrice } from './list-prices';
import { dealsOnAir } from './pricing';
import { dish as stored, menuOf } from './test-fixtures';

const chai = dish({ id: 'chai', name: 'Masala chai', prices: [{ size: '', paise: 3_500 }] });
const samosa = dish({ id: 'samosa', name: 'Samosa', prices: [{ size: '', paise: 3_000 }] });
const dosa = dish({ id: 'dosa', name: 'Dosa', prices: [{ size: 'Half', paise: 8_000 }, { size: 'Full', paise: 14_000 }] });
const one = (itemId: string, size = '') => ({ itemId, size });
const happy: Deal = { id: 'happy', name: 'Chai time', dishes: [one('chai')], dealPaise: 2_000, until: '6 pm' };
const combo: Deal = { id: 'combo', name: 'Snack', dishes: [one('chai'), one('samosa')], dealPaise: 5_500 };
const halves: Deal = { id: 'halves', name: 'Half hour', dishes: [one('dosa', 'Half')], dealPaise: 6_000, until: '12:30 pm' };
const plate: Deal = { id: 'plate', name: 'Plate', dishes: [one('dosa', 'Full'), one('samosa'), one('chai')], dealPaise: 16_000 };
const serving = (...deals: readonly Deal[]) => menu([chai, samosa, dosa], { deals });
const text = (element: ReactElement): string => renderToStaticMarkup(element).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const basket = (list: ReturnType<typeof serving>, ...ids: readonly string[]): number => priceCart(ids.map((itemId) => ({ itemId, name: '', size: '', quantity: 1, note: '' })), list).totalPaise;

describe('a dish on the list', () => {
  it('costs what it costs in the basket, in and out of a happy hour', () => {
    for (const list of [serving(happy), serving()]) expect(listPrice(chai, '', list).paise).toBe(basket(list, 'chai'));
    expect(listPrice(chai, '', serving(happy))).toMatchObject({ paise: 2_000, menuPaise: 3_500, deal: { until: '6 pm' } });
  });

  it('takes the lower of two happy hours, and only for the size it is for', () => {
    expect(listPrice(chai, '', serving(happy, { ...happy, id: 'better', dealPaise: 1_500 })).paise).toBe(1_500);
    expect(['Half', 'Full'].map((size) => listPrice(dosa, size, serving(halves)).paise)).toEqual([6_000, 14_000]);
  });

  it('names a combo on each of its dishes, and its size', () => {
    expect(text(createElement(Combos, { dish: chai, menu: serving(combo) }))).toBe('₹55 with Samosa');
    expect(text(createElement(Combos, { dish: samosa, menu: serving(combo) }))).toBe('₹55 with Masala chai');
    expect(text(createElement(Combos, { dish: dosa, menu: serving(plate) }))).toBe('Full: ₹160 with Samosa and Masala chai');
    expect(text(createElement(Combos, { dish: samosa, menu: serving(plate) }))).toBe('₹160 with Dosa (Full) and Masala chai');
  });

  it('doesn’t name a combo the basket wouldn’t charge', () => {
    const both = serving(happy, combo);
    expect(basket(both, 'chai', 'samosa')).toBe(5_000);
    expect(combosWith(chai, both)).toEqual([]);
    // Each happy hour saves less than the combo, but together they're cheaper than it.
    const samosas: Deal = { id: 'samosas', name: 'Samosa hour', dishes: [one('samosa')], dealPaise: 2_500, until: '6 pm' };
    const three = serving({ ...happy, dealPaise: 2_500 }, samosas, combo);
    expect(basket(three, 'chai', 'samosa')).toBe(5_000);
    expect(combosWith(chai, three)).toEqual([]);
  });

  it('says the old price and the end in words too, on the phone and at the counter', () => {
    expect(text(createElement(Prices, { dish: chai, menu: serving(happy) }))).toBe('₹20 instead of ₹35 until 6 pm');
    expect(text(createElement(Prices, { dish: chai, menu: serving() }))).toBe('₹35');
    const counter = text(createElement(DishPicker, { menu: serving(happy, halves), cart: [], onAdd: () => undefined }));
    expect(counter).toContain('₹20 instead of ₹35 until 6 pm');
    expect(counter).toContain('Half ₹60 instead of ₹80 until 12:30 pm');
    // A screen reader drops a space inside the struck price, or one React keeps as a piece of its own.
    const html = renderToStaticMarkup(createElement(DishPicker, { menu: serving(halves), cart: [], onAdd: () => undefined }));
    expect(html).toMatch(/>Half <span.*?> instead of <\/span><s/);
    // The lowest price is said once, and never left out when another size is the one on offer.
    expect(counter).not.toContain('from ₹60');
    const fuller = { ...halves, dishes: halves.dishes.map((entry) => ({ ...entry, size: 'Full' })), dealPaise: 12_000 };
    expect(text(createElement(DishPicker, { menu: serving(fuller), cart: [], onAdd: () => undefined }))).toMatch(/from ₹80Full ₹120 instead of/);
  });
});

describe('any menu and any basket', () => {
  // A fixed seed, so a failure comes back the same.
  const random = (seed: number): (() => number) => () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  const made = (next: () => number) => {
    const between = (from: number, to: number): number => from + Math.floor(next() * (to - from + 1));
    const price = (most: number): number => between(1, most) * (next() < 0.8 ? 100 : 1);
    const dishes = ['a', 'b', 'c', 'd'].map((id) => dish({ id, name: id, prices: id === 'd' ? [{ size: 'Half', paise: price(60) }, { size: 'Full', paise: price(120) }] : [{ size: '', paise: price(100) }] }));
    const any = dishes.flatMap(({ id, prices }) => prices.map(({ size, paise }) => ({ itemId: id, size, paise })));
    const deals = Array.from({ length: between(1, 6) }, (_, index): Deal => {
      const from = between(0, any.length - 1);
      const picked = Array.from({ length: next() < 0.5 ? 1 : between(2, 4) }, (_unused, step) => any[(from + step) % any.length]).filter((entry, at, all) => all.findIndex(({ itemId }) => itemId === entry.itemId) === at);
      const whole = picked.reduce((sum, { paise }) => sum + paise, 0);
      return { id: `deal-${index}`, name: `Deal ${index}`, dishes: picked.map(({ itemId, size }) => one(itemId, size)), dealPaise: Math.max(1, Math.round((whole * between(50, 105)) / 100)) };
    });
    const cart = any.filter(() => next() < 0.7).map(({ itemId, size }) => ({ itemId, name: itemId, size, quantity: between(1, 4), note: '' }));
    return { list: menu(dishes, { deals }), dishes, cart };
  };

  it('never costs more than the prices on the list, and a combo on the list is what its dishes cost', () => {
    const next = random(20_270_101);
    for (let round = 0; round < 3_000; round += 1) {
      const { list, dishes, cart } = made(next);
      const at = (itemId: string, size: string): number => listPrice(dishes.find(({ id }) => id === itemId) ?? dishes[0], size, list).paise;
      const { totalPaise, lines } = priceCart(cart, list);
      const context = JSON.stringify({ deals: list.deals, dishes, cart });
      expect(totalPaise, context).toBeLessThanOrEqual(cart.reduce((sum, { itemId, size, quantity }) => sum + at(itemId, size) * quantity, 0));
      for (const priced of lines) expect(priced.totalPaise, context).toBeLessThanOrEqual(at(priced.itemId, priced.size) * priced.quantity);
      for (const combo of dishes.flatMap((entry) => combosWith(entry, list))) {
        const together = list.deals.find(({ id }) => id === combo.id)?.dishes.map(({ itemId, size }) => ({ itemId, name: '', size, quantity: 1, note: '' })) ?? [];
        expect(priceCart(together, list).totalPaise, context).toBe(combo.paise);
        expect(combo.paise, context).toBeLessThan(together.reduce((sum, { itemId, size }) => sum + at(itemId, size), 0));
      }
    }
  });
});

describe('one price for a dish with sizes, on the kiosk’s first slip', () => {
  const slip = (...deals: readonly Deal[]): string => text(createElement(KioskStart, { menu: serving(...deals), onStart: () => undefined }));
  const onFull: Deal = { ...halves, dishes: [one('dosa', 'Full')], dealPaise: 6_000 };

  it('is the lowest a guest can pay now, with its size named', () => {
    expect(slip()).toContain('DosaHalf₹80');
    expect(slip(halves)).toContain('DosaHalf₹60 instead of ₹80 until 12:30 pm');
    expect(slip(onFull)).toContain('DosaFull₹60 instead of ₹140 until 12:30 pm');
    expect(slip()).toContain('Masala chai₹35');
  });

  it('is the lowest wherever the owner put it, and the first of two equal ones', () => {
    const sized = (...prices: readonly (readonly [string, number])[]) => dish({ id: 'x', name: 'X', prices: prices.map(([size, paise]) => ({ size, paise })) });
    expect(cheapestSize(sized(['Full', 14_000], ['Half', 8_000]), serving())).toBe('Half');
    expect(cheapestSize(sized(['Hot', 8_000], ['Iced', 8_000]), serving())).toBe('Hot');
  });
});

describe('when a happy hour ends', () => {
  const items = [stored('chai', { name: 'Chai', prices: [{ label: '', paise: 3_500 }] }), stored('samosa', { name: 'Samosa', prices: [{ label: '', paise: 3_000 }] })];
  const kitchen = menuOf({ id: 'all', name: 'All day', nameHi: '', items });
  const promo = (changes: Partial<Promo>): Promo =>
    promoSchema.parse({ id: 'p', restaurantId: 'r', template: 'happy-hour', dishes: [one('chai')], dealPaise: 2_000, headline: 'Chai time', line: '', festival: null, link: null, startsAt: null, endsAt: null, daypart: { from: 15 * 60, to: 18 * 60, days: [0, 1, 2, 3, 4, 5, 6] }, countdown: false, paused: false, createdAt: '2026-12-29T00:00:00.000Z', updatedAt: '2026-12-29T00:00:00.000Z', ...changes });
  const at = (time: string, changes: Partial<Promo> = {}) => dealsOnAir([promo(changes)], kitchen, localClock(new Date(`2026-12-29T${time}:00+05:30`), 'Asia/Kolkata'));

  it('says so until its last minute, then it is gone', () => {
    expect(at('17:59')).toMatchObject([{ until: '6 pm' }]);
    expect(at('18:00')).toEqual([]);
  });

  it('gives the sooner end, and the next morning’s for a late one', () => {
    expect(at('16:00', { endsAt: '2026-12-29T16:30' })).toMatchObject([{ until: '4:30 pm' }]);
    expect(at('23:00', { daypart: { from: 22 * 60, to: 60, days: [2] } })).toMatchObject([{ until: '1 am' }]);
  });

  it('gives none for a combo, which may end on another day', () => {
    expect(at('16:00', { template: 'combo', dishes: [one('chai'), one('samosa')], dealPaise: 5_500, daypart: null, endsAt: '2027-01-04T18:00' })[0]).not.toHaveProperty('until');
  });
});
