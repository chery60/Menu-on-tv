import { fitsColumns, formatRupees, type MenuFrame } from './loop';
import type { Badge, MenuCategory, MenuItem, RowFit } from './types';

/**
 * How each dish's name fits its row. A guest must be able to read it, so a name goes narrow before it is ever cut,
 * then takes a second line where the page has room, and is cut only after that. The TV can't measure text while it
 * lays a page out, so widths are estimated from the letters, a little wide: a guess that is off sets a name narrow
 * early, it never cuts one. Extra lines never move a dish to another page or push one off this page.
 */

export const BADGE_LABEL: Readonly<Record<Badge, string>> = {
  bestseller: 'Bestseller',
  new: 'New',
  chef: 'Chef’s pick',
  spicy: 'Spicy',
  jain: 'Jain option',
};

/** Row text in cqmin (.scr-row), and the narrowest menu column on a landscape TV: Split's. */
const ROW_TEXT = 3.4;
const COLUMN_WIDTH = 48.8;
/** The veg mark, the shortest dotted leader and the gap on each side of the name. */
const ROW_FURNITURE = 2.3 + 1.4 + 1.4 + 2;
const GAP = 1.4;
const BADGE_GAP = 1.2;
/** Archivo at --scr-narrow against Geist, for the same words. */
const NARROW = 0.75;
/** Two lines rarely break into equal halves. */
const EVEN_BREAK = 1.12;

/** What an extra line adds, in standard rows of 5.2cqmin. Devanagari lines are taller (.scr-hi). */
const LINE_ROWS = 0.75;
const HINDI_LINE_ROWS = 0.9;
/** What a column really has beyond the rows loop.ts counts, measured on the fullest page: Split with nine allergen marks in the key. */
const SPARE_ROWS = 0.7;

const DEVANAGARI = /\p{Script=Devanagari}/u;
export const isHindi = (name: string): boolean => DEVANAGARI.test(name);

/** Letter widths in ems of the row's text. */
function letterWidth(letter: string): number {
  if (letter === '\u094d') return -0.25; // Joins two consonants into one shape.
  if (/\p{Mn}/u.test(letter)) return 0;
  if (/\p{Mc}/u.test(letter)) return 0.3;
  if (DEVANAGARI.test(letter)) return 0.66;
  if (/[ilIj .,'’:]/.test(letter)) return 0.28;
  if (/[frt()/1-]/.test(letter)) return 0.42;
  if (/[mwMW&]/.test(letter)) return 0.88;
  return /[A-Z]/.test(letter) ? 0.7 : 0.6;
}

/** About how wide a name runs in a menu row, in cqmin. */
export const nameWidth = (name: string): number => ROW_TEXT * [...name].reduce((width, letter) => width + letterWidth(letter), 0);

const badgeWidth = (badge: Badge): number => ROW_TEXT * (0.65 + 0.312 * BADGE_LABEL[badge].length);

const priceWidth = (price: number): number => ROW_TEXT * (0.45 + [...formatRupees(price)].reduce((width, digit) => width + (digit === ',' ? 0.27 : 0.54), 0));

function priceSlot(item: MenuItem): number {
  const tag = item.soldOut ? ROW_TEXT * 3.6 + GAP : 0;
  if (item.sizes) return Math.max(tag, ...item.sizes.map((size) => ROW_TEXT * 0.336 * size.label.length + 0.6 + priceWidth(size.price) + GAP));
  return item.unpriced ? tag : Math.max(tag, priceWidth(item.price) + GAP);
}

/** The lines a dish would like beyond its first, most important first. */
interface Wish {
  readonly line: 'name' | 'hindi' | 'badge';
  readonly category: number;
  readonly item: number;
}

const WISH_ORDER: readonly Wish['line'][] = ['name', 'hindi', 'badge'];

const wishKey = ({ line, category, item }: Wish): string => `${line}:${category}:${item}`;

interface Measured {
  readonly narrow: boolean;
  readonly wishes: readonly Wish['line'][];
}

function measure(item: MenuItem, width: number, bilingual: boolean): Measured {
  const room = width - ROW_FURNITURE - priceSlot(item);
  const full = nameWidth(item.name);
  const badge = !item.soldOut && item.badges?.[0] ? BADGE_GAP + badgeWidth(item.badges[0]) : 0;
  // Mukta, the Hindi face, has no narrow width.
  const narrow = full + badge > room && !isHindi(item.name);
  const name = narrow ? full * NARROW : full;
  const twoLines = name > room;
  const beside = twoLines ? name * EVEN_BREAK <= 2 * (room - badge) : name + badge <= room;
  const wishes = [twoLines ? 'name' : null, bilingual && item.nameHi && nameWidth(item.nameHi) > room ? 'hindi' : null, badge > 0 && !beside ? 'badge' : null] as const;
  return { narrow, wishes: wishes.filter((wish) => wish !== null) };
}

function rowFit(item: MenuItem, { narrow, wishes }: Measured, has: (line: Wish['line']) => boolean): RowFit {
  const nameLine = has('name') ? (isHindi(item.name) ? HINDI_LINE_ROWS : LINE_ROWS) : 0;
  // A name that is cut needs the badge's place more than the badge does.
  const crowded = wishes.includes('badge') || (wishes.includes('name') && !has('name'));
  const badge = has('badge') ? 'below' : crowded ? 'none' : 'beside';
  return { narrow, twoLines: has('name'), hindiTwoLines: has('hindi'), badge, rows: nameLine + (has('hindi') ? HINDI_LINE_ROWS : 0) + (badge === 'below' ? LINE_ROWS : 0) };
}

/**
 * A page with every name set as wide as it fits, and second lines for as many dishes as the page has room for.
 * Lines are given as if every dish were for sale, so one that sells out keeps its height and no dish moves.
 */
export function fitNames(page: readonly MenuCategory[], frame: MenuFrame, rowWeight: number, bilingual: boolean): readonly MenuCategory[] {
  const width = frame.width ?? COLUMN_WIDTH;
  const forSale = page.map((category) => ({ ...category, items: category.items.map((item) => ({ ...item, soldOut: false })) }));
  return fitForSale(forSale, frame, rowWeight, bilingual).map((category, c) => ({
    ...category,
    items: page[c].items.map((item, i) => {
      const fit = category.items[i].fit!;
      return { ...item, fit: item.soldOut ? { ...fit, narrow: measure(item, width, bilingual).narrow } : fit };
    }),
  }));
}

function fitForSale(page: readonly MenuCategory[], frame: MenuFrame, rowWeight: number, bilingual: boolean): readonly MenuCategory[] {
  const measured = page.map((category) => category.items.map((item) => measure(item, frame.width ?? COLUMN_WIDTH, bilingual)));
  const fitted = (granted: ReadonlySet<string>): readonly MenuCategory[] =>
    page.map((category, c) => ({ ...category, items: category.items.map((item, i) => ({ ...item, fit: rowFit(item, measured[c][i], (line) => granted.has(wishKey({ line, category: c, item: i }))) })) }));
  const wishes = WISH_ORDER.flatMap((line) => measured.flatMap((items, category) => items.flatMap((m, item) => (m.wishes.includes(line) ? [{ line, category, item }] : []))));
  const roomy = { ...frame, rows: frame.rows + SPARE_ROWS };
  return fitted(
    wishes.reduce<ReadonlySet<string>>((granted, wish) => {
      const more = new Set([...granted, wishKey(wish)]);
      return fitsColumns(fitted(more), roomy, rowWeight) ? more : granted;
    }, new Set()),
  );
}
