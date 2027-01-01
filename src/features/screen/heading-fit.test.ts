import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEMO_RESTAURANT } from '@/content/demo-restaurant';
import { MenuColumns } from './components/parts';
import { fitHeadings } from './heading-fit';
import { inHindi, pagesInHindi } from './language';
import { BILINGUAL_ROW_WEIGHT, fitsColumns, HEADING_ROWS, MENU_FRAMES, paginateMenu } from './loop';
import { fitNames } from './name-fit';
import type { LayoutId, MenuCategory } from './types';

const [dish] = DEMO_RESTAURANT.categories[0].items;
const category = (name: string, nameHi?: string, dishes = 3): MenuCategory => ({ id: name, name, nameHi, items: Array.from({ length: dishes }, (_, i) => ({ ...dish, id: `${name}-${i}`, badges: [] })) });
const rowsOf = (layout: LayoutId, bilingual: boolean, name: string, nameHi?: string) => fitHeadings([category(name, nameHi)], MENU_FRAMES[layout], bilingual)[0].headingRows;

const LONG = { en: 'Mughlai main course with rice and breads', hi: 'मुग़लई मुख्य व्यंजन, चावल और रोटी के साथ' };

describe('category headings on the TV', () => {
  it('put the Hindi under the English in a column, and beside it on Portrait where both fit', () => {
    const draw = (layout: LayoutId) =>
      renderToStaticMarkup(createElement(MenuColumns, { categories: DEMO_RESTAURANT.categories.slice(0, 1), frame: MENU_FRAMES[layout], bilingual: true, rowWeight: BILINGUAL_ROW_WEIGHT }));
    for (const layout of ['board', 'split', 'lbar', 'ticker'] as const) expect(draw(layout), layout).toContain('scr-cat-title is-stacked');
    expect(draw('portrait')).not.toContain('is-stacked');
  });

  it('count every line they take, so no dish falls off the page', () => {
    for (const layout of ['board', 'split', 'lbar', 'ticker'] as const) {
      expect(rowsOf(layout, false, 'Chai and coffee', 'चाय और कॉफ़ी'), layout).toBe(HEADING_ROWS);
      expect(rowsOf(layout, true, 'Chai and coffee', 'चाय और कॉफ़ी'), layout).toBe(HEADING_ROWS + 0.4);
      expect(rowsOf(layout, true, 'Chai and coffee'), layout).toBe(HEADING_ROWS);
      expect(rowsOf(layout, true, LONG.en, LONG.hi), layout).toBeCloseTo(HEADING_ROWS + 1 + 0.4 + 0.9);
    }
    expect(rowsOf('portrait', true, 'Chai and coffee', 'चाय और कॉफ़ी')).toBe(HEADING_ROWS);
    expect(rowsOf('portrait', true, LONG.en, LONG.hi)).toBe(HEADING_ROWS + 0.4);
  });

  it('add no page to our own menu in both languages', () => {
    const pages = (layout: LayoutId) => paginateMenu(DEMO_RESTAURANT.categories, MENU_FRAMES[layout], BILINGUAL_ROW_WEIGHT).length;
    expect((['board', 'split', 'lbar', 'ticker', 'portrait'] as const).map(pages)).toEqual([2, 3, 4, 3, 3]);
  });

  it('cost a dish none of its badges on our own menu', () => {
    for (const layout of ['board', 'split'] as const) {
      const [page] = paginateMenu(DEMO_RESTAURANT.categories, MENU_FRAMES[layout], BILINGUAL_ROW_WEIGHT);
      const dishes = fitNames(page, MENU_FRAMES[layout], BILINGUAL_ROW_WEIGHT, true).flatMap((c) => c.items);
      expect(dishes.filter((item) => item.fit?.badge === 'none').map((item) => item.name), layout).toEqual([]);
    }
  });

  it('keep every column inside the page with the longest names an owner can type', () => {
    const menu = Array.from({ length: 11 }, (_, i) => ({ ...category(LONG.en, LONG.hi, 2 + (i % 4)), id: `c${i}` }));
    for (const layout of ['board', 'split', 'lbar', 'ticker', 'portrait'] as const) {
      for (const weight of [1, BILINGUAL_ROW_WEIGHT]) {
        const pages = paginateMenu(menu, MENU_FRAMES[layout], weight);
        expect(pages.flat().reduce((dishes, c) => dishes + c.items.length, 0)).toBe(menu.reduce((dishes, c) => dishes + c.items.length, 0));
        for (const page of pages) {
          expect(fitsColumns(page, MENU_FRAMES[layout], weight), `${layout} ${weight}`).toBe(true);
        }
      }
    }
  });

  it('leave room for the Hindi pass, so a longer Hindi heading moves no dish', () => {
    const restaurant = { ...DEMO_RESTAURANT, categories: [category('Snacks', LONG.hi, 5), category('Thalis', 'थाली', 5), category('Chaat', 'चाट', 4)] };
    const pages = paginateMenu(restaurant.categories, MENU_FRAMES.split);
    expect(pages[0][0].headingRows).toBeGreaterThan(HEADING_ROWS);
    const hindi = pagesInHindi(pages);
    expect(hindi[0][0].name).toBe(LONG.hi);
    const places = (all: readonly (readonly MenuCategory[])[]) => all.map((page) => page.map((c) => [c.id, c.headingRows, c.items.map((item) => item.id)]));
    expect(places(hindi)).toEqual(places(pages));
    expect(hindi.flat().map((c) => c.name)).toEqual(inHindi(restaurant).categories.map((c) => c.name));
  });
});
