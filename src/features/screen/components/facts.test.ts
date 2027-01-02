import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ALLERGENS } from '@/features/menu/allergens';
import { sampleMenu } from '@/features/menu/sample';
import { screenRestaurant } from '@/features/menu/to-screen';
import { factsLines, REFERENCE_LINE } from '../fssai';
import { LAYOUT_IDS, type LayoutId, type MenuItem, type Restaurant, type ScreenLanguage } from '../types';
import { ScreenStage } from './screen-stage';

const dish = (id: string, more: Partial<MenuItem> = {}): MenuItem => ({ id, name: `Dish ${id}`, nameHi: 'मसाला चाय', price: 30, diet: 'veg', emoji: '☕', ...more });
const cafe: Restaurant = {
  name: 'Chai Point',
  tagline: '',
  ticker: ['Fresh chai all day'],
  ads: [],
  promos: [{ id: 'p', kind: 'special', label: 'New', headline: 'New: Samosa', line: '', emoji: '🥟' }],
  fssai: true,
  categories: [{ id: 'c', name: 'Chai', items: [dish('a', { kcal: 1240, serving: '250 ml', allergens: ['milk', 'gluten'] }), dish('b', { allergens: ['soy'], soldOut: true }), dish('d')] }],
};

const stage = (layout: LayoutId, restaurant = cafe, language: ScreenLanguage = 'en'): string =>
  renderToStaticMarkup(createElement(ScreenStage, { restaurant, layout, theme: 'paper', language, still: true }));
const text = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('calories and allergens on the TV (MT-29 slice 3)', () => {
  it.each(LAYOUT_IDS.flatMap((layout) => [[layout, 'en'], [layout, 'en-hi']] as const))('%s, %s: calories, marks, their key and FSSAI’s line, word for word', (layout, language) => {
    const said = text(stage(layout, cafe, language));
    expect(said).toContain('1,240 kcal, 250 ml');
    expect(said).toContain('Gl Gluten');
    expect(said).toContain('Mi Milk');
    expect(said.split(REFERENCE_LINE)).toHaveLength(2);
    // The key explains only what is on this slide.
    expect(said).not.toContain('Peanuts');
  });

  it.each(LAYOUT_IDS)('%s: with the switch off, none of it is drawn', (layout) => {
    const plain: Restaurant = { ...cafe, fssai: undefined, categories: [{ id: 'c', name: 'Chai', items: [dish('a'), dish('b')] }] };
    expect(stage(layout, plain)).not.toMatch(/scr-facts|scr-mark|kcal/);
  });

  it.each(LAYOUT_IDS)('%s: a menu full of calories looks exactly as it did before they were typed, until the switch is on', (layout) => {
    const now = new Date('2026-11-15T04:30:00.000Z');
    let next = 0;
    const plain = sampleMenu(now, () => `id-${(next += 1)}`);
    const filled = { ...plain, categories: plain.categories.map((category) => ({ ...category, items: category.items.map((item) => ({ ...item, kcal: 320, serving: '250 ml', allergens: ['milk' as const, 'gluten' as const] })) })) };
    const bare = { ...plain, categories: plain.categories.map((category) => ({ ...category, items: category.items.map((item) => ({ ...item, kcal: null, serving: '', allergens: [] })) })) };
    const shown = (menu: typeof plain, fssai: boolean, language: ScreenLanguage) => stage(layout, screenRestaurant({ name: 'Chai Point', tagline: '', fssai }, menu, { today: '2026-11-15', weekday: 0, minute: 600 }), language);
    for (const language of ['en', 'en-hi', 'en-then-hi'] as const) {
      expect(shown(filled, false, language)).toBe(shown(bare, false, language));
      expect(shown(filled, true, language)).not.toBe(shown(bare, false, language));
    }
  });

  it('draws nothing under a dish with nothing to say, and keeps the marks of a sold-out one', () => {
    const rows = stage('split').match(/<li class="scr-row.*?<\/li>/g)!;
    expect(rows[1]).toMatch(/is-sold-out has-facts-1.*So</);
    expect(rows[2]).not.toContain('scr-facts');
  });

  it('gives the marks their own line when a long serving and many allergens don’t fit on one', () => {
    expect(factsLines({})).toBe(0);
    expect(factsLines({ kcal: 320, serving: '250 ml', allergens: ['milk', 'gluten'] })).toBe(1);
    expect(factsLines({ kcal: 1240, serving: '2 pieces with chutney', allergens: ['milk', 'gluten', 'egg', 'soy'] })).toBe(2);
    // Measured: these ran past the column on Split and L-bar.
    expect(factsLines({ kcal: 1240, serving: '250 ml', allergens: ALLERGENS.slice(0, 6) })).toBe(2);
    expect(factsLines({ kcal: 90, serving: '250 ml', allergens: ALLERGENS.slice(0, 7) })).toBe(2);
    expect(factsLines({ kcal: 90, serving: '250 ml', allergens: ALLERGENS.slice(0, 6) })).toBe(1);
  });
});

it('a long name goes narrow sooner beside a long price', () => {
  const label = (name: string, price: number) => stage('split', { ...cafe, categories: [{ id: 'c', name: 'Chai', items: [dish('a', { name, price })] }] }).includes('scr-row-label is-long');
  expect(label('Party snack platter', 90)).toBe(false);
  expect(label('Party snack platter', 1250)).toBe(true);
});

it('Spotlight sets a long name narrow, so it stays on two lines above the price', () => {
  const hero = (name: string) => stage('spotlight', { ...cafe, categories: [{ id: 'c', name: 'Chai', items: [dish('a', { name })] }] });
  expect(hero('Paneer tikka kathi roll with mint chutney')).toContain('scr-spotlight-name is-long');
  expect(hero('Masala chai')).not.toContain('is-long');
});

it('Spotlight offers fewer pairs when names and calories fill it, and its key explains only the ones shown', () => {
  const hero = dish('a', { name: 'Paneer tikka kathi roll with mint chutney', nameHi: 'पनीर टिक्का काठी रोल पुदीना चटनी', kcal: 320, allergens: ['milk'], badges: ['new'] });
  const items = [hero, dish('b', { allergens: ['soy'] }), dish('d', { allergens: ['fish'] }), dish('e', { allergens: ['egg'] })];
  const slide = (fssai: true | undefined) => text(stage('spotlight', { ...cafe, fssai, categories: [{ id: 'c', name: 'Chai', items }] }, 'en-hi'));
  expect(slide(true)).toContain('So Soy');
  expect(slide(true)).not.toMatch(/Fi Fish|Eg Egg|Dish d/);
  expect(slide(undefined)).toContain('Dish e');
});
