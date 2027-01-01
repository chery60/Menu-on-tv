import { describe, expect, it } from 'vitest';
import { ALLERGENS } from '@/features/menu/allergens';
import { BILINGUAL_ROW_WEIGHT, fitsColumns, menuFrame, paginateMenu, planColumns } from './loop';
import { inHindi } from './language';
import { fitNames, nameWidth } from './name-fit';
import { LAYOUT_IDS, type MenuCategory, type MenuItem, type RowFit } from './types';

const split = menuFrame('split');
const dish = (name: string, extra: Partial<MenuItem> = {}): MenuItem => ({ id: name, name, price: 90, diet: 'veg', emoji: '☕', ...extra });
const menu = (items: readonly MenuItem[]): readonly MenuCategory[] => [{ id: 'c', name: 'Mains', items }];
const fits = (items: readonly MenuItem[], bilingual = false): readonly RowFit[] => fitNames(menu(items), split, bilingual ? 1.9 : 1, bilingual)[0].items.map((item) => item.fit!);
const fit = (name: string, extra?: Partial<MenuItem>, bilingual?: boolean): RowFit => fits([dish(name, extra)], bilingual)[0];

describe('how a dish’s name fits its row', () => {
  it('stays as it is when it fits, and goes narrow before it would be cut', () => {
    expect(fit('Masala chai')).toEqual({ narrow: false, twoLines: false, hindiTwoLines: false, badge: 'beside', rows: 0 });
    expect(fit('Party snack platter').narrow).toBe(false);
    expect(fit('Party snack platter', { price: 1250 })).toMatchObject({ narrow: true, twoLines: false });
    expect(fit('Mutton rogan josh', { soldOut: true })).toMatchObject({ narrow: true, twoLines: false });
  });

  it('takes a second line once narrow isn’t enough', () => {
    expect(fit('Paneer tikka kathi roll with mint chutney')).toMatchObject({ narrow: true, twoLines: true });
    expect(fit('पुदीना चटनी के साथ पनीर टिक्का काठी रोल')).toMatchObject({ narrow: false, twoLines: true });
    expect(fit('Paneer roll', { nameHi: 'पुदीना चटनी के साथ पनीर टिक्का काठी रोल' }, true)).toMatchObject({ twoLines: false, hindiTwoLines: true });
  });

  it('goes narrow to keep its badge beside it, and gives the badge a line of its own only then', () => {
    expect(fit('Mysore masala dosa', { badges: ['new'] })).toMatchObject({ narrow: true, badge: 'beside', rows: 0 });
    expect(fit('Chocolate walnut brownie', { badges: ['bestseller'] })).toMatchObject({ twoLines: false, badge: 'below' });
  });

  it('gives second lines only while the page has room, names before badges, and never pushes a dish off', () => {
    const long = Array.from({ length: 11 }, (_, i) => dish('Paneer tikka kathi roll with mint chutney', { id: `p${i}`, badges: ['bestseller'] }));
    const page = [...menu(long), ...menu(long)];
    expect(paginateMenu(page, split)).toHaveLength(1);
    const fitted = fitNames(page, split, 1, false);
    const all = fitted.flatMap((category) => category.items.map((item) => item.fit!));
    expect(all.some((row) => row.twoLines)).toBe(true);
    expect(all.some((row) => !row.twoLines)).toBe(true);
    // A cut name gets the badge's place.
    for (const row of all) expect(row.badge, JSON.stringify(row)).toBe('none');
    expect(fitsColumns(fitted, { ...split, rows: split.rows + 1 })).toBe(true);
  });

  it('never fills a column past what the TV really has, with sizes, Hindi, badges and allergens together', () => {
    // A column has 0.7 of a row beyond its count on the fullest page. Past that the last dishes go to a column off the screen.
    const names = [['Masala dosa', 'मसाला डोसा'], ['Paneer butter masala with naan', 'पनीर बटर मसाला और नान'], ['Idli', 'इडली'], ['Chicken biryani family pack', 'चिकन बिरयानी']] as const;
    const sizes = [{ label: 'Half', price: 180 }, { label: 'Full', price: 320 }, { label: 'Family', price: 640 }];
    for (let from = 0; from < 7; from += 1) {
      const items = Array.from({ length: 25 }, (_, i) => i + from).map((n) => dish(names[n % 4][0], { id: `d${n}`, nameHi: names[n % 4][1], kcal: 200, badges: n % 5 === 2 ? ['spicy'] : [], ...(n % 7 === 3 || n % 7 === 6 ? { sizes: sizes.slice(0, n % 7 === 3 ? 2 : 3) } : {}) }));
      const frame = menuFrame('split', true);
      for (const page of paginateMenu(menu(items), frame, BILINGUAL_ROW_WEIGHT)) {
        const plan = planColumns(fitNames(page, frame, BILINGUAL_ROW_WEIGHT, true), frame, BILINGUAL_ROW_WEIGHT);
        expect(plan.rows, `from ${from}`).toBeLessThanOrEqual(frame.rows + 0.71);
        expect(plan.starts.length).toBeLessThan(frame.columns);
      }
    }
  });

  it.each(LAYOUT_IDS)('%s: the fullest labels drop no dish, in any language, with and without ready numbers (MT-29, MT-40)', (layout) => {
    const names = [['Masala dosa', 'मसाला डोसा'], ['Paneer tikka kathi roll with mint chutney', 'पुदीना चटनी के साथ पनीर टिक्का काठी रोल'], ['Idli', 'इडली'], ['Chicken biryani family pack', 'चिकन बिरयानी']] as const;
    const sizes = [{ label: 'Half', price: 180 }, { label: 'Full', price: 320 }, { label: 'Family', price: 1640 }];
    const labelled = (n: number) => dish(names[n % 4][0], { id: `d${n}`, nameHi: names[n % 4][1], kcal: 5000, serving: 'Full plate, about 350 g', allergens: ALLERGENS.slice(0, n % 10), badges: n % 3 ? [] : ['bestseller'], ...(n % 5 ? {} : { sizes: sizes.slice(0, 2 + (n % 2)) }) });
    for (const perCategory of [1, 3, 7, 12, 40]) {
      const all = Array.from({ length: 40 }, (_, n) => labelled(n));
      const categories = Array.from({ length: Math.ceil(40 / perCategory) }, (_, c) => ({ id: `c${c}`, name: `Category ${c}`, items: all.slice(c * perCategory, (c + 1) * perCategory) }));
      for (const [language, weight, shown] of [['en', 1, categories], ['en-hi', BILINGUAL_ROW_WEIGHT, categories], ['hi', 1, inHindi({ name: '', tagline: '', ticker: [], ads: [], promos: [], categories }).categories]] as const) {
        for (const readyNumbers of [false, true]) {
          const frame = menuFrame(layout, true, readyNumbers);
          const pages = paginateMenu(shown, frame, weight);
          const where = `${perCategory} in a category, ${language}, ready numbers ${readyNumbers}`;
          expect(pages.flat().flatMap((category) => category.items.map(({ id }) => id)), where).toEqual(all.map(({ id }) => id));
          for (const page of pages) {
            const plan = planColumns(fitNames(page, frame, weight, language === 'en-hi'), frame, weight);
            expect(plan.rows, where).toBeLessThanOrEqual(frame.rows + 0.71);
            expect(plan.starts.length, where).toBeLessThan(frame.columns);
          }
        }
      }
    }
  });

  it('gives a dish that sells out the lines it had, so no other dish moves', () => {
    const items = [
      dish('Paneer tikka kathi roll with mint chutney', { id: 'long' }),
      dish('Chocolate walnut brownie', { id: 'badge', badges: ['bestseller'] }),
      dish('Mutton rogan josh', { id: 'tag' }),
      dish('Idli', { id: 'sizes', sizes: [{ label: 'Half', price: 70 }, { label: 'Full', price: 120 }] }),
      ...Array.from({ length: 13 }, (_, i) => dish('Idli', { id: `d${i}` })),
    ];
    const before = fitNames(menu(items), split, 1, false);
    for (const { id } of items) {
      const after = fitNames(menu(items.map((item) => (item.id === id ? { ...item, soldOut: true } : item))), split, 1, false);
      expect(planColumns(after, split), id).toEqual(planColumns(before, split));
      expect(after[0].items.map((item) => ({ ...item.fit, narrow: null })), id).toEqual(before[0].items.map((item) => ({ ...item.fit, narrow: null })));
    }
  });

  it('leaves every dish on the page it was on', () => {
    const items = Array.from({ length: 30 }, (_, i) => dish(i % 2 ? 'Hakka noodles with vegetables' : 'Idli', { id: `d${i}` }));
    for (const page of paginateMenu(menu(items), split)) expect(fitNames(page, split, 1, false).flatMap((c) => c.items.map((item) => item.id))).toEqual(page.flatMap((c) => c.items.map((item) => item.id)));
  });

  it('guesses letters a little wide, as measured on a 1080p TV, so a name is never cut at full width', () => {
    // Measured in ems of the row's text, in Geist.
    for (const [name, ems] of [['Party snack platter', 9.01], ['Masala chai', 5.59], ['Mutton rogan josh', 8.56]] as const) {
      expect(nameWidth(name) / 3.4, name).toBeGreaterThanOrEqual(ems);
      expect(nameWidth(name) / 3.4, name).toBeLessThan(ems * 1.15);
    }
  });
});
