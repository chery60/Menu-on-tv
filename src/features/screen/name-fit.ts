import { factsLines } from './fssai';
import { COLUMN_WIDTH, fitsColumns, formatRupees, HEADING_ROWS, type MenuFrame } from './loop';
import { DEVANAGARI, textWidth } from './text-width';
import type { Badge, MenuCategory, MenuItem, RowFit, WideRow } from './types';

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

/** Row text in cqmin (.scr-row). */
const ROW_TEXT = 3.4;
/** The veg mark, the shortest dotted leader and the gap on each side of the name. */
const ROW_FURNITURE = 2.3 + 1.4 + 1.4 + 2;
const GAP = 1.4;
const BADGE_GAP = 1.2;
const SIZES_GAP = 2.4;
/** Side by side, sizes may take this much of a wide row; more of them stack, so the name keeps its place. */
const MAX_SIZES_WIDTH = 44;
/** Between a name and the Hindi beside it. */
const HINDI_GAP = 1.6;
/** Archivo at --scr-narrow against Geist, for the same words. */
const NARROW = 0.75;
/** Two lines rarely break into equal halves. */
const EVEN_BREAK = 1.12;

/** What an extra line adds, in standard rows of 5.2cqmin. Devanagari lines are taller (.scr-hi). */
const LINE_ROWS = 0.75;
const HINDI_LINE_ROWS = 0.9;
/** What a column really has beyond the rows loop.ts counts, as measured on the fullest layout: plain, and with all nine allergen marks in the key. */
const SPARE_ROWS = { landscape: { plain: 1, facts: 0.55 }, portrait: { plain: 0.8, facts: 0.35 } } as const;

/** What a heading with its Hindi under it takes beyond its count, and what each dish in two languages gives back of that, as measured. */
const HINDI_HEADING_ROWS = 0.45;
const HINDI_DISH_ROWS = 0.09;

/** A category as tall as it is drawn. Many short ones in a column would otherwise spend the spare room twice. */
function asDrawn(category: MenuCategory, bilingual: boolean): MenuCategory {
  const headingRows = category.headingRows ?? HEADING_ROWS;
  if (!bilingual || !category.nameHi || headingRows <= HEADING_ROWS) return category;
  return { ...category, headingRows: headingRows + Math.max(0, HINDI_HEADING_ROWS - HINDI_DISH_ROWS * category.items.length) };
}

export const isHindi = (name: string): boolean => DEVANAGARI.test(name);

/** About how wide a name runs in a menu row, in cqmin. */
export const nameWidth = (name: string): number => ROW_TEXT * textWidth(name);

const badgeWidth = (badge: Badge): number => ROW_TEXT * (0.65 + 0.312 * BADGE_LABEL[badge].length);

const priceWidth = (price: number): number => ROW_TEXT * (0.45 + [...formatRupees(price)].reduce((width, digit) => width + (digit === ',' ? 0.27 : 0.54), 0));

const SOLD_OUT_TAG = ROW_TEXT * 3.6 + GAP;

type Sizes = NonNullable<MenuItem['sizes']>;
const sizeWidth = ({ label, price }: Sizes[number]): number => ROW_TEXT * 0.336 * label.length + 0.6 + priceWidth(price);
/** Sizes side by side (.scr-sizes.is-beside), with the gap between them. */
const sizesWidth = (sizes: Sizes): number => sizes.reduce((width, size) => width + sizeWidth(size) + SIZES_GAP, -SIZES_GAP);

function priceSlot(item: MenuItem): number {
  const tag = item.soldOut ? SOLD_OUT_TAG : 0;
  if (item.sizes) return Math.max(tag, (item.wide?.sizesBeside ? sizesWidth(item.sizes) : Math.max(...item.sizes.map(sizeWidth))) + GAP);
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

/** Whether both names, the badge and the price, or "Sold out" in its place, go on one line with no name narrowed. */
function fitsBeside(item: MenuItem, hindi: string, width: number): boolean {
  const badge = item.badges?.[0] ? BADGE_GAP + badgeWidth(item.badges[0]) : 0;
  return nameWidth(item.name) + HINDI_GAP + nameWidth(hindi) + badge <= width - ROW_FURNITURE - Math.max(SOLD_OUT_TAG, priceSlot(item));
}

/** The menu with each dish set for a wide column: its sizes, and its Hindi name, go beside what they'd stand under where they fit. As it was for any other. */
export function fitWideRows(categories: readonly MenuCategory[], { width }: MenuFrame, bilingual: boolean): readonly MenuCategory[] {
  if (width === undefined) return categories;
  const wideRow = (item: MenuItem): WideRow => {
    const sizesBeside = item.sizes !== undefined && sizesWidth(item.sizes) <= MAX_SIZES_WIDTH;
    if (!bilingual || !item.nameHi) return { hindi: 'none', sizesBeside };
    if (fitsBeside({ ...item, wide: { hindi: 'beside', sizesBeside } }, item.nameHi, width)) return { hindi: 'beside', sizesBeside };
    // Two sizes stand no taller than two names, so stacked they leave the names more width.
    return { hindi: 'below', sizesBeside: sizesBeside && item.sizes?.length !== 2 };
  };
  return categories.map((category) => ({ ...category, items: category.items.map((item) => ({ ...item, wide: wideRow(item) })) }));
}

function measure(item: MenuItem, width: number, bilingual: boolean): Measured {
  if (item.wide?.hindi === 'beside') return { narrow: false, wishes: [] };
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
  const hasFacts = page.some((category) => category.items.some((item) => factsLines(item) > 0));
  const spare = SPARE_ROWS[frame.width === undefined ? 'landscape' : 'portrait'];
  const roomy = { ...frame, rows: frame.rows + (hasFacts ? spare.facts : spare.plain) };
  return fitted(
    wishes.reduce<ReadonlySet<string>>((granted, wish) => {
      const more = new Set([...granted, wishKey(wish)]);
      return fitsColumns(fitted(more).map((category) => asDrawn(category, bilingual)), roomy, rowWeight) ? more : granted;
    }, new Set()),
  );
}
