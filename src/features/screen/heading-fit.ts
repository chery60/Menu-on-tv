import { COLUMN_WIDTH, HEADING_ROWS, type MenuFrame } from './loop';
import { DEVANAGARI, textWidth } from './text-width';
import type { MenuCategory } from './types';

/**
 * How many lines each category heading takes. A heading is never cut: it wraps, and with both languages on the Hindi
 * goes under the English, as it does on the dishes. Pages count these lines, so no dish falls off the foot of a column.
 */

/** Heading text in cqmin (.scr-cat-title), and the Hindi under it as a part of that. */
const HEADING_TEXT = 5.2;
const HINDI_SIZE = 0.8;
/** Its lines under the English. Dishes in two languages are counted a little tall, which covers part of the first. */
const HINDI_FIRST_LINE_ROWS = 0.4;
const HINDI_LINE_ROWS = 0.9;
const GAP = 1.6;
/** Archivo's heavy weight at --scr-narrow against Geist, for the same words. Mukta, the Hindi face, has no narrow width. */
const NARROW = 0.75;
/** Two lines rarely break into equal halves. */
const EVEN_BREAK = 1.12;

const nameWidth = (name: string): number => HEADING_TEXT * textWidth(name) * (DEVANAGARI.test(name) ? 1 : NARROW);

const linesIn = (width: number, column: number): number => (width <= column ? 1 : Math.ceil((width * EVEN_BREAK) / column));

/** What the heading takes beyond its first line, in standard rows of 5.2cqmin. */
function extraRows({ name, nameHi }: MenuCategory, { columns, width: column = COLUMN_WIDTH }: MenuFrame, bilingual: boolean): number {
  const english = nameWidth(name);
  const wrapped = linesIn(english, column) - 1;
  if (!nameHi) return wrapped;
  // One language at a time: the Hindi pass keeps the English pages, so there is room for the longer of the two.
  if (!bilingual) return Math.max(wrapped, linesIn(nameWidth(nameHi), column) - 1);
  const hindi = nameWidth(nameHi) * HINDI_SIZE;
  return columns === 1 && english + GAP + hindi <= column ? 0 : wrapped + HINDI_FIRST_LINE_ROWS + HINDI_LINE_ROWS * (linesIn(hindi, column) - 1);
}

/** The menu with each heading's height counted. */
export function fitHeadings(categories: readonly MenuCategory[], frame: MenuFrame, bilingual: boolean): readonly MenuCategory[] {
  return categories.map((category) => ({ ...category, headingRows: HEADING_ROWS + extraRows(category, frame, bilingual) }));
}
