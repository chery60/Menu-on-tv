import { cellDiet, headingAfter, headingDiet, picturedDiet, readDiet, withDetails, writtenMark, type DietReading } from './diet';
import { formatPaise, parseRupees } from './money';
import { itemInputSchema, MENU_LIMITS, type ItemInput } from './schema';

/**
 * Reads a menu the owner already has (a WhatsApp message, a billing export, cells copied from a spreadsheet)
 * into dishes they check before saving. It never guesses a price: a line it can't read cleanly is flagged.
 */

export interface ImportedPrice {
  readonly label: string;
  readonly paise: number;
}

/** A part of a dish a reader may be unsure of, so the preview can mark that field. */
export type ImportedField = 'name' | 'price' | 'category' | 'diet';

export interface ImportedItem extends DietReading {
  /** Where the dish was in what the owner pasted, counting from 1. */
  readonly line: number;
  /** The heading or category column above it; empty when there was none. */
  readonly category: string;
  readonly name: string;
  readonly nameHi: string;
  readonly prices: readonly ImportedPrice[];
  /** Why the owner should look at this dish before saving it; null when it read cleanly. */
  readonly flag: string | null;
  /** The fields a photo reader was unsure of; the paste reader leaves this out. */
  readonly unsure?: readonly ImportedField[];
}

export type Cells = readonly string[];

/** One dish above this is more likely a phone number or a year than a price. */
const HIGH_PAISE = 10_000 * 100;
/** A number below this inside a name mostly counts something. */
const SMALL_PAISE = 10 * 100;
const HEADER_ROWS = 10;

const NO_PRICE = 'No price found. Type the price.';
const NO_NAME = 'No dish name found. Type the name.';
const NAME_SIZES = 'Name each size, like Half and Full.';
const GUESSED_SIZES = 'Two prices. We called them Half and Full. Check the names.';
/** "Chicken 65" is a dish, so a price after it leaves nothing to ask. */
const FOODS_65 = '(?:chicken|mutton|fish|prawns?|egg|paneer|gobh?i|cauliflower|mushroom|corn|aloo|soya|veg|चिकन|मटन|फिश|पनीर|गोभी|मशरूम|सोया|वेज)';
const DISH_65 = new RegExp(`${FOODS_65}\\s65$`, 'iu');
/** Nothing but the dish, once or in both languages: "Butter chicken 65" with no other price costs ₹65. */
const JUST_65 = new RegExp(`^(?:${FOODS_65}\\s65\\s)*${FOODS_65}\\s65$`, 'iu');
/** The same as the owner typed it: in "Chicken - 65", or with 65 in a cell of its own, it is the price. */
const TYPED_65 = new RegExp(`${FOODS_65}(?:[^\\S\\t]+|-)65(?![\\d.])`, 'iu');
const ONLY_65 = 'We read 65 as part of the name. Type the price.';
const numberInName = (number: string, name: string): string | null => (DISH_65.test(name) ? null : `Is “${number}” part of the name? We read it that way. Check the name and the price.`);
const LOOSE_SIZE = 'A size has no price next to it. Check the prices.';
const TOO_MANY = `More than ${MENU_LIMITS.sizes} prices. Keep up to ${MENU_LIMITS.sizes}.`;
const TWO_DISHES = 'This line may hold more than one dish. Check it.';
const TWICE = 'Listed twice. Remove one, or name its sizes.';
const LONG_NAME = `Shorten the name to ${MENU_LIMITS.name} characters.`;

/** Size words owners write next to prices, including short forms, Hinglish and Hindi. */
const SIZE_WORDS: Readonly<Record<string, string>> = {
  half: 'Half', h: 'Half', hf: 'Half', adha: 'Half', aadha: 'Half', हाफ: 'Half', आधा: 'Half',
  full: 'Full', f: 'Full', fl: 'Full', pura: 'Full', poora: 'Full', फुल: 'Full', पूरा: 'Full',
  quarter: 'Quarter', qtr: 'Quarter', q: 'Quarter',
  small: 'Small', sm: 'Small', s: 'Small',
  medium: 'Medium', med: 'Medium', m: 'Medium',
  large: 'Large', lg: 'Large', l: 'Large',
  regular: 'Regular', reg: 'Regular',
  single: 'Single', double: 'Double', mini: 'Mini', jumbo: 'Jumbo',
};
const UNITS = 'ml|ltrs?|lit(?:re|er)s?|kgs?|gms?|grams?|pcs?|pieces?|inch(?:es)?|पीस|मिली|लीटर|ग्राम|किलो|इंच';
/** A pack size, like "500ml" or "2 pieces". */
const UNIT = new RegExp(`^\\d+(?:\\.\\d+)?\\s?(?:${UNITS})$`, 'i');
/** Between words, but not inside a pack size like "2 pieces": that is read, and kept, as one word. */
const WORD_BREAK = new RegExp(`\\s+(?!(?<=(?:^|[\\s(])\\d+(?:\\.\\d+)?\\s+)(?:${UNITS})(?![\\p{L}\\p{M}]))`, 'iu');
/** After a number in a name, these say it counts something: "Idli 10 nos". */
const COUNTED = /^(?:nos?|plates?|cups?|glass|bottles?|people|persons?|pax)$/i;
const DEVANAGARI = /[ऀ-ॿ]/;
/** Where "Samosa(समोसा)" or "Samosa/समोसा" goes from one script to the other with no space. */
const SCRIPT_CHANGE = /(?<=[^\s\d([ऀ-ॿ\u200b-\u200d])(?=[([]?[ऀ-ॿ])|(?<=[ऀ-ॿ][)\]]?)(?=[a-z])/gi;
/** Phone numbers and links: footers like "Call 98765 43210 to order", never dishes. */
const SKIP = /https?:\/\/|www\.|(?:\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/i;
/** "[19/10/26, 10:15 am] Ramesh: " in front of messages copied from a WhatsApp chat. */
const CHAT_PREFIX = /^\[\d[^\]]{3,30}\]\s*[^:]{1,40}:\s*/;
const HEADING_MARK = /:\s*$|^\s*[*_]+[^*_]+[*_]+\s*:?\s*$|^\s*[-=#~]{2,}|[-=#~]{2,}\s*$|^\s*#/;
/**
 * Words menus use for their sections. A line made only of these (and "and", "&", "hot", "cold"...) is a
 * heading even between dishes: "Snacks" or "Chai and coffee" is, "Masala dosa" with its price missing is not.
 */
const SECTION_WORD = /^(?:and|&|\/|n|our|hot|cold|fresh|veg|non(?:-*veg)?|seafood|वेज|नॉन(?:-*वेज)?|शाकाहारी|मांसाहारी|today's|todays|special|specials|snacks?|starters?|appetizers?|mains?|main|course|beverages?|drinks?|chai|tea|teas|coffees?|bakes?|bakery|cakes?|desserts?|sweets?|mithai|combos?|meals?|thalis?|rolls?|wraps?|breads?|rotis?|rice|biryanis?|chinese|south|north|indian|chaat|coolers?|shakes?|juices?|soups?|salads?|sandwich(?:es)?|burgers?|pizzas?|pastas?|breakfast|lunch|dinner|sides?|add-ons?|addons?|extras?|tiffins?)$/;
const isSectionName = (name: string): boolean => {
  const words = name.toLowerCase().replace(/[\u2010-\u2015]/g, '-').split(/[\s,]+/).filter(Boolean);
  return words.length > 0 && words.length <= 4 && words.every((word) => SECTION_WORD.test(word));
};
/** Commas, semicolons and bars between dishes on one line; a comma before three digits is part of a price. */
const DISH_BREAK = /\s*[;|]\s*|,(?!\d{3}(?!\d))\s*/;
/** "180/320" or "180 / ₹320": two prices joined by a slash are sizes. ("80/-" is one price.) */
const SLASHED_PRICES = /\d\s*\/\s*₹?\d/;

const NAME_HEAD = /^(?:item|items|item name|name|dish|dishes|dish name|product|product name|menu item|particulars)$/;
const PRICE_HEAD = /\b(?:price|rate|mrp|amount|cost|rs)\b/;
const CATEGORY_HEAD = /\b(?:category|group|section|course)\b/;
const SIZE_HEAD = /\b(?:size|variant|variation|portion)\b/;
const DIET_HEAD = /\b(?:non|n)?veg(?:etarian)?\b|\bdiet|\begg\b|वेज|शाकाहारी/;
const TYPE_HEAD = /\btype$/;
const HINDI_HEAD = /\bhindi\b|हिंदी|हिन्दी/;

type SizeToken = { readonly kind: 'size'; readonly raw: string; readonly label: string; readonly unit: boolean };
type Token = { readonly kind: 'price'; readonly raw: string; readonly paise: number | null; readonly marked: boolean } | SizeToken | { readonly kind: 'word'; readonly raw: string };

interface Size {
  readonly label: string;
  /** A pack size like "500ml", which belongs in the name when it is the only price. */
  readonly unit: string;
  readonly paise: number | null;
  readonly raw: string;
}

interface Read {
  readonly name: string;
  readonly nameHi: string;
  readonly prices: readonly ImportedPrice[];
  readonly flag: string | null;
  readonly priced: boolean;
  /** Some number on the line looked like a price, so it isn't a heading. */
  readonly numbers: boolean;
}

const isShouting = (text: string): boolean => /\p{Lu}.*\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text);
/** A note in brackets, like "MITHAI (per kg)" or "Sweets (fresh daily)", doesn't change whether a line is a heading. */
const withoutNote = (text: string): string => text.replace(/\s*\([^)]*\)\s*/g, ' ').trim();

function tidy(text: string): string {
  const name = text.replace(/\s+/g, ' ').replace(/^[\s\-–—:.,|/=#]+|[\s\-–—:.,|/=#]+$/g, '');
  return isShouting(withoutNote(name)) ? name.charAt(0) + name.slice(1).toLowerCase() : name;
}

/** A word without the brackets and stops around it. */
const bareWord = (word: string): string => word.replace(/^[([]+|[)\].!]+$/g, '');

/** The English and Hindi names on a line. A number or pack size stays in the name it was written in. */
function names(text: string): { readonly name: string; readonly nameHi: string } {
  const words = text.replace(SCRIPT_CHANGE, ' ').trim().split(WORD_BREAK);
  const scripts = words.map((word) => (DEVANAGARI.test(word) ? 'hindi' : /\p{L}/u.test(word) && !UNIT.test(bareWord(word)) ? 'latin' : null));
  if (!scripts.includes('latin') || !scripts.includes('hindi')) return { name: tidy(words.join(' ')), nameHi: '' };
  const isHindi = words.map((word, index) => {
    if (scripts[index]) return scripts[index] === 'hindi';
    const besides = [scripts.slice(0, index).findLast(Boolean), scripts.slice(index).find(Boolean)];
    // Between Hindi words, or said again in Hindi: "Chicken 65 चिकन 65".
    return besides.every((script) => script === 'hindi') || (besides.includes('hindi') && words.indexOf(word) < index);
  });
  const named = (hindi: boolean): string => tidy(words.filter((_, index) => isHindi[index] === hindi).join(' '));
  return { name: named(false), nameHi: named(true).replace(/^\(([^()]*)\)$/, '$1') };
}

/** Puts every way of writing rupees ("Rs. 80", "80/-", "₹ 1,200") as "₹80" and drops the decoration around a line. */
function normalize(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}️⃣"*_~]|(?<![\u0900-\u0dff])\u200d/gu, ' ')
    .replace(/\(\s*(?:non[\s\u2010-\u2015-]*veg|nv|veg|v)\s*\)/gi, ' ')
    .replace(/^\s*(?:[-•·▪◦➤►>+]+|\d{1,3}[.)])\s+/, '')
    .replace(/(?:(?:₹|\brs\.?|\binr)\s*)+(?=\d)/gi, '₹')
    .replace(/₹?(\d[\d,.]*)\s*(?:\/-|₹|\brs\b\.?|\binr\b)(?=\s|$)/gi, '₹$1')
    .replace(/\.{2,}|…/g, ' ')
    .replace(/(\d)\s*\/\s*(?=₹?\d)/g, '$1 ')
    .replace(/\b(half|full|quarter|qtr)\s+plate\b/gi, '$1')
    .replace(/\d{1,3}(?:,\d{2})*,\d{3}(?!\d)/g, (amount) => amount.replace(/,/g, ''))
    .replace(/\s[-–—=|:@]+(?=\s)|[-–—=:@|,;]+(?=\s*₹?\d)|,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classify(raw: string): Token {
  const bare = bareWord(raw);
  if (/^₹?\d+(?:\.\d{1,2})?$/.test(bare)) return { kind: 'price', raw, paise: parseRupees(bare), marked: bare.startsWith('₹') };
  const size = SIZE_WORDS[bare.toLowerCase()];
  if (size) return { kind: 'size', raw, label: size, unit: false };
  if (UNIT.test(bare)) return { kind: 'size', raw, label: bare.replace(/^([\d.]+)\s*/, '$1 ').toLowerCase(), unit: true };
  return { kind: 'word', raw };
}

/** Pairs sizes with prices, whether the owner wrote "half 180 full 320" or "180 half 320 full". */
function pairUp(tail: readonly Token[]): { readonly sizes: readonly Size[]; readonly loose: boolean } {
  const labelFirst = tail[0]?.kind === 'size';
  const sizes: Size[] = [];
  let pending: SizeToken | null = null;
  for (const token of tail) {
    if (token.kind === 'price') {
      sizes.push({ label: pending?.label ?? '', unit: pending?.unit ? pending.raw : '', paise: token.paise, raw: token.raw });
      pending = null;
    } else if (token.kind === 'size' && labelFirst) {
      pending = token;
    } else if (token.kind === 'size') {
      const last = sizes.at(-1);
      if (!last || last.label) return { sizes, loose: true };
      sizes[sizes.length - 1] = { ...last, label: token.label, unit: token.unit ? token.raw : '' };
    }
  }
  return { sizes, loose: pending !== null };
}

const rawOf = (tokens: readonly Token[]): string => tokens.map((token) => token.raw).join(' ');

/**
 * "Roti 12 butter roti 15": a number inside the name that may be another dish's price. Small ones mostly count
 * ("4 roti 2 sabzi"), unless the line's own price is small too. With a ₹ on the price, the others aren't prices.
 */
function hasInnerPrice(tokens: readonly Token[], start: number): boolean {
  const own = tokens.slice(start).flatMap((token) => (token.kind === 'price' ? [token] : []));
  if (own.some((token) => token.marked)) return false;
  return tokens.some((token, at) => {
    if (at === 0 || at >= start - 1 || token.kind !== 'price' || token.paise === null) return false;
    if (COUNTED.test(bareWord(tokens[at + 1].raw)) || DISH_65.test(rawOf(tokens.slice(0, at + 1)))) return false;
    return token.paise >= SMALL_PAISE || token.paise * 3 >= (own[0]?.paise ?? 0);
  });
}

/** One dish: the name, then its prices and sizes at the end of the line. `typed` is the line before normalize(). */
function readDish(text: string, typed: string): Read {
  // normalize() turns "180/320" into two prices; the slash says they are sizes, not a number in the name.
  const slashed = SLASHED_PRICES.test(typed);
  const tokens = text.split(WORD_BREAK).filter(Boolean).map(classify);
  const numbers = tokens.some((token) => token.kind === 'price');
  let start = tokens.length;
  while (start > 0 && tokens[start - 1].kind !== 'word') start -= 1;
  // "Chicken 65 (6 pcs) 240", or "Chicken 65" alone: 65 isn't the price. Next to "half" or "full" it may be one.
  const dish65 = tokens.slice(start + 1).some((token) => token.kind === 'price') ? DISH_65 : JUST_65;
  const is65 = tokens[start]?.raw === '65' && dish65.test(rawOf(tokens.slice(0, start + 1))) && TYPED_65.test(typed) && tokens.slice(start).every((token) => token.kind !== 'size' || token.unit);
  if (is65) start += 1;
  const tail = tokens.slice(start);
  if (is65 && !tail.some((token) => token.kind === 'price')) return { ...names(text), prices: [], flag: ONLY_65, priced: true, numbers };
  if (!tail.some((token) => token.kind === 'price')) return { ...names(text), prices: [], flag: null, priced: false, numbers };
  // "Chicken 65 ₹220": with a ₹ on the line, an unmarked number before it belongs to the name.
  if (tail.some((token) => token.kind === 'price' && token.marked)) start += tail.findIndex((token) => token.kind === 'size' || (token.kind === 'price' && token.marked));

  // "Chicken 65 half 180 full 320": every size after the number has its own price, so the number is the name's.
  const firstSize = tail.findIndex((token) => token.kind === 'size');
  const pairs = tail.slice(firstSize);
  const inName = firstSize > 0 && start === tokens.length - tail.length && pairs.length >= 4 && pairs.length % 2 === 0 && pairs.every((token, index) => token.kind === (index % 2 === 0 ? 'size' : 'price'));
  if (inName) start += firstSize;

  const { sizes, loose } = pairUp(tokens.slice(start));
  const unit = sizes.length === 1 ? sizes[0].unit : '';
  const named = names(`${rawOf(tokens.slice(0, start))} ${unit}`);
  const unreadable = sizes.find((size) => size.paise === null);
  const prices = sizes.flatMap((size) => (size.paise === null ? [] : [{ label: unit ? '' : size.label, paise: size.paise }]));
  const guessed = prices.length === 2 && !prices[0].label && !prices[1].label && prices[0].paise < prices[1].paise;
  // "Chicken 90 220": with only a space between them, the first number may belong to the name. Never guess a price: ask.
  if (guessed && !slashed && !unreadable && !loose) {
    const withNumber = rawOf(tokens.slice(0, start + 1));
    return { ...names(withNumber), prices: [{ label: '', paise: prices[1].paise }], flag: numberInName(tokens[start].raw, withNumber) ?? (hasInnerPrice(tokens, start) ? TWO_DISHES : null), priced: true, numbers };
  }
  const asked = unreadable ? `Check the price “${unreadable.raw}”.` : loose ? LOOSE_SIZE : guessed ? GUESSED_SIZES : inName ? numberInName(tail[firstSize - 1].raw, rawOf(tokens.slice(0, start))) : named.name.includes('₹') ? TWO_DISHES : null;
  const flag = asked ?? (hasInnerPrice(tokens, start) ? TWO_DISHES : null);
  return { ...named, prices: guessed ? [{ label: 'Half', paise: prices[0].paise }, { label: 'Full', paise: prices[1].paise }] : prices, flag, priced: true, numbers };
}

function readDishes(line: string): readonly Read[] {
  const read = (text: string): Read => readDish(normalize(text), text);
  const isNameless = ({ name, priced }: Read): boolean => priced && (!name || UNIT.test(name));
  // "2 pieces 60" or "full 320" after a comma is a size of the dish before it, not another dish.
  const parts = line
    .split(DISH_BREAK)
    .filter((part) => part.trim())
    .reduce<readonly string[]>((joined, part) => (joined.length > 0 && isNameless(read(part)) ? [...joined.slice(0, -1), `${joined.at(-1)} ${part}`] : [...joined, part]), []);
  const whole = read(line);
  if (parts.length < 2) return [whole];
  const reads = parts.map(read);
  const dishes = reads.filter((dish) => dish.priced && dish.name);
  if (dishes.length === reads.length) return reads;
  // "Lassi sweet, salted 60, Chai 20": a comma in a name, or between two dishes? Two prices, so ask.
  return [dishes.length > 1 ? { ...whole, flag: whole.flag ?? TWO_DISHES } : whole];
}

/** Text, a line at a time. A line without a price is a heading when it starts a block or looks like one. */
function readLines(rows: readonly Cells[]): ImportedItem[] {
  const items: ImportedItem[] = [];
  let category = '';
  let categorySays: DietReading | null = null;
  let blank = true;
  // A line that read as a heading only because it is section words ("Special thali"), until a dish comes under it.
  let unsure: ImportedItem | null = null;
  rows.forEach((cells, index) => {
    const raw = cells.map((cell) => cell.trim()).filter(Boolean).join('\t').replace(CHAT_PREFIX, '');
    const startsBlock = blank;
    blank = raw === '';
    if (blank) return;
    if (SKIP.test(raw)) {
      categorySays = headingAfter(categorySays, raw, false);
      return;
    }
    const reads = readDishes(raw);
    const [first] = reads;
    if (!first.priced && !first.name) {
      blank = true; // a line of dashes or stars separates blocks
      if (items.at(-1)?.category === category) categorySays = headingAfter(categorySays, raw, false);
      return;
    }
    const looksLikeHeading = startsBlock || HEADING_MARK.test(raw) || isShouting(withoutNote(raw));
    if (!first.priced && !first.numbers && first.name.length <= MENU_LIMITS.categoryName && (looksLikeHeading || isSectionName(withoutNote(first.name)))) {
      unsure = looksLikeHeading ? null : { line: index + 1, category, name: first.name, nameHi: first.nameHi, prices: [], ...readDiet(writtenMark(raw), `${first.name} ${first.nameHi}`, categorySays), flag: null };
      category = first.name;
      categorySays = headingDiet(raw);
      return;
    }
    unsure = null;
    const diet = writtenMark(raw);
    const says = picturedDiet(raw) ?? (first.priced ? categorySays : headingAfter(categorySays, raw, false));
    // The line as typed keeps the commas and dashes between its dishes, which the name has lost.
    const typed = (read: Read): string => (reads.length === 1 ? raw : `${read.name} ${read.nameHi}`);
    items.push(...reads.map((read) => ({ line: index + 1, category, name: read.name, nameHi: read.nameHi, prices: read.prices, ...readDiet(diet, typed(read), says), flag: read.flag })));
    categorySays = headingAfter(categorySays, raw, first.priced);
  });
  // Nothing came under it, so it was an unpriced dish: keep it, flagged for a price, rather than drop it unseen.
  return unsure ? [...items, unsure] : items;
}

interface Columns {
  readonly name: number;
  readonly nameHi: number;
  readonly price: number;
  readonly category: number;
  readonly size: number;
  /** Columns on veg, non-veg or egg, with their headings, as "No" under "Veg" is non-veg. */
  readonly diets: readonly { readonly index: number; readonly head: string }[];
  /** Every column read for one of these; the others hold details, like a description. */
  readonly read: readonly number[];
  /** Columns headed by a size, like "Half" and "Full", holding that size's price. */
  readonly sizes: readonly { readonly index: number; readonly label: string }[];
}

function findHeader(rows: readonly Cells[]): { readonly at: number; readonly columns: Columns } | null {
  for (let at = 0; at < Math.min(rows.length, HEADER_ROWS); at += 1) {
    const heads = rows[at].map((cell) => cell.replace(/^\s*is[\s_]*(?=(?:non)?[\s_-]*veg)/i, 'is ').toLowerCase().replace(/[^\p{L}\p{M}\s]/gu, ' ').replace(/\s+/g, ' ').trim());
    const find = (pattern: RegExp, not?: RegExp) => heads.findIndex((head) => pattern.test(head) && !not?.test(head));
    const sizes = heads.flatMap((head, index) => (head.length > 1 && SIZE_WORDS[head] ? [{ index, label: SIZE_WORDS[head] }] : []));
    const headed = (pattern: RegExp) => heads.flatMap((head, index) => (pattern.test(head) && !PRICE_HEAD.test(head) ? [{ index, head }] : []));
    const diets = headed(DIET_HEAD).length > 0 ? headed(DIET_HEAD) : headed(TYPE_HEAD);
    const found = { name: find(NAME_HEAD), nameHi: find(HINDI_HEAD), price: find(PRICE_HEAD), category: find(CATEGORY_HEAD), size: find(SIZE_HEAD, PRICE_HEAD), diets, sizes };
    const columns = { ...found, read: [found.name, found.nameHi, found.price, found.category, found.size, ...diets.map(({ index }) => index), ...sizes.map(({ index }) => index)] };
    if (columns.name >= 0 && (columns.price >= 0 || sizes.length > 0)) return { at, columns };
  }
  return null;
}

/** A sheet with a header row: each column is read by what its header says it holds. */
function readTable(rows: readonly Cells[], { at, columns }: { readonly at: number; readonly columns: Columns }): ImportedItem[] {
  const items: ImportedItem[] = [];
  let category = '';
  let categorySays: DietReading | null = null;
  rows.slice(at + 1).forEach((row, offset) => {
    const cell = (index: number): string => (index >= 0 ? (row[index] ?? '').trim() : '');
    const size = cell(columns.size);
    const priceCells = [
      ...(columns.price >= 0 ? [{ label: SIZE_WORDS[size.toLowerCase()] ?? tidy(size).slice(0, MENU_LIMITS.sizeLabel), text: cell(columns.price) }] : []),
      ...columns.sizes.map((column) => ({ label: column.label, text: cell(column.index) })),
    ].filter((price) => price.text);
    const both = names(cell(columns.name));
    const hindi = tidy(cell(columns.nameHi));
    const named = both.name ? { name: both.name, nameHi: both.nameHi || hindi } : { name: hindi, nameHi: '' };
    if (!named.name && priceCells.length === 0) {
      if (row.some((value) => value.trim())) categorySays = headingAfter(categorySays, row.join(' '), false);
      return;
    }
    if (priceCells.length === 0 && columns.category < 0 && row.filter((value) => value.trim()).length === 1) {
      category = named.name;
      categorySays = headingDiet(cell(columns.name));
      return;
    }
    // A row with a price but no name is another size of the dish above it.
    const name = named.name || (items.at(-1)?.name ?? '');
    const ownCategory = tidy(cell(columns.category));
    const marks = columns.diets.map(({ index, head }) => cellDiet(cell(index), head));
    const marked = marks.find((mark) => mark === 'nonveg') ?? marks.find(Boolean) ?? null;
    // "Both" in a veg column says something, but not which. A "Type" may be about something else, unless it isn't a section's name.
    const unclear = !marked && columns.diets.some(({ index, head }) => cell(index) !== '' && !/\begg\b/.test(head) && (!TYPE_HEAD.test(head) || /veg|वेज/i.test(cell(index)) || !isSectionName(cell(index))));
    const details = row.filter((_, index) => !columns.read.includes(index));
    const priced = priceCells.some((price) => parseRupees(price.text) !== null);
    const says = priced ? categorySays : headingAfter(categorySays, name, false);
    const reading = withDetails(readDiet(marked, `${name} ${named.nameHi}`, ownCategory ? headingDiet(ownCategory) : says), marked, details);
    categorySays = headingAfter(says, name, true);
    const unreadable = priceCells.find((price) => parseRupees(price.text) === null);
    items.push({
      line: at + offset + 2,
      category: ownCategory || category,
      name,
      nameHi: named.nameHi,
      prices: priceCells.flatMap((price) => {
        const paise = parseRupees(price.text);
        return paise === null ? [] : [{ label: price.label, paise }];
      }),
      ...reading,
      ...(unclear ? { dietGuessed: true } : {}),
      flag: unreadable ? `Check the price “${unreadable.text}”.` : null,
    });
  });
  return items;
}

/** Joins a dish listed once per size ("Biryani, Half, 180" then "Biryani, Full, 320") into one dish. */
function joinSizes(items: readonly ImportedItem[]): ImportedItem[] {
  return items.reduce<ImportedItem[]>((joined, item) => {
    const at = joined.findIndex((other) => item.name !== '' && other.category === item.category && other.name.toLowerCase() === item.name.toLowerCase());
    if (at < 0) return [...joined, item];
    const first = joined[at];
    const labels = [...first.prices, ...item.prices].map((price) => price.label.toLowerCase());
    if (!labels.every(Boolean) || new Set(labels).size !== labels.length) return [...joined, { ...item, flag: item.flag ?? TWICE }];
    const differs: Partial<DietReading> = first.diet === item.diet ? (item.dietGuessed ? { dietGuessed: true } : {}) : { diet: 'nonveg', dietGuessed: true };
    return joined.map((other, index) => (index === at ? { ...first, ...differs, prices: [...first.prices, ...item.prices], flag: first.flag ?? item.flag } : other));
  }, []);
}

function flagFor(item: ImportedItem): string | null {
  if (item.flag) return item.flag;
  if (!item.name) return NO_NAME;
  if (item.prices.length === 0) return NO_PRICE;
  if (item.prices.length > MENU_LIMITS.sizes) return TOO_MANY;
  if (item.prices.length > 1 && item.prices.some((price) => !price.label)) return NAME_SIZES;
  if (item.name.length > MENU_LIMITS.name) return LONG_NAME;
  const high = item.prices.find((price) => price.paise >= HIGH_PAISE);
  return high ? `₹${formatPaise(high.paise)} looks high. Check the price.` : null;
}

/** Rows of cells from a spreadsheet, CSV or paste. A header row, if there is one, says which column is which. */
export function readMenuRows(typed: readonly Cells[]): ImportedItem[] {
  const rows = typed.map((cells) => cells.map((cell) => cell.replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966))));
  const header = findHeader(rows);
  return joinSizes(header ? readTable(rows, header) : readLines(rows)).map((item) => ({ ...item, flag: flagFor(item) }));
}

/** Splits CSV or tab-separated text into rows of cells. Quotes work as spreadsheets write them. */
export function parseDelimited(text: string, delimiter: ',' | '\t'): string[][] {
  const source = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let at = 0; at < source.length; at += 1) {
    const char = source[at];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else quoted = false;
    } else if (char === '"' && cell === '') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[at + 1] === '\n') at += 1;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** What the owner pasted, or a CSV or text file: cells when it has tabs or a header row, else lines. */
export function parseMenuText(text: string): ImportedItem[] {
  const tabbed = text.includes('\t');
  const cells = parseDelimited(text, tabbed ? '\t' : ',');
  return readMenuRows(tabbed || findHeader(cells) ? cells : text.replace(/^﻿/, '').split(/\r?\n/).map((line) => [line]));
}

/** A dish as the menu stores it, or the first thing to fix, in the editor's words. */
export function toItemInput(dish: Pick<ImportedItem, 'name' | 'nameHi' | 'prices' | 'diet'>): { readonly input: ItemInput } | { readonly error: string } {
  const parsed = itemInputSchema.safeParse({ name: dish.name, nameHi: dish.nameHi, description: '', prices: dish.prices, diet: dish.diet, badges: [], kcal: null, serving: '', allergens: [] });
  return parsed.success ? { input: parsed.data } : { error: parsed.error.issues[0]?.message ?? 'Check this dish.' };
}
