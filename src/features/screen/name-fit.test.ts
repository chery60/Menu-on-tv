import { describe, expect, it } from 'vitest';
import { fitsColumns, menuFrame, paginateMenu } from './loop';
import { fitNames, nameWidth } from './name-fit';
import type { MenuCategory, MenuItem, RowFit } from './types';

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
