import { factsLines } from './fssai';
import { fitHeadings } from './heading-fit';
import { fitWideRows } from './name-fit';
import type { LayoutId, LocalAd, MenuCategory, MenuItem, Promo, Restaurant } from './types';

/**
 * The screen loop. Pure functions only: the player passes in the wall-clock time, so every TV
 * in a shop shows the same slide at the same moment without talking to each other. The side zone
 * counts from today's special when one is set (sideLoopStart); everything else counts from the clock's zero.
 * One slide doesn't wait for the clock: a special just picked (specialShowing).
 * Timings follow docs/screen-design.md.
 */

export const MENU_SLIDE_MS = 18_000;
export const EXTRA_MENU_PAGE_MS = 12_000;
export const PROMO_SLIDE_MS = 7_000;
export const SPOTLIGHT_SLIDE_MS = 9_000;
/**
 * How long slides stay up on one screen (tracker MT-24): the owner picks two numbers and the rest follow,
 * so extra menu pages run two thirds as long as the first and a spotlight dish half as long.
 */
export interface LoopTiming {
  readonly menuSeconds: number;
  readonly promoSeconds: number;
}

export const DEFAULT_TIMING: LoopTiming = { menuSeconds: MENU_SLIDE_MS / 1000, promoSeconds: PROMO_SLIDE_MS / 1000 };
/** The choices an owner gets: shorter and guests can't read a page, longer and they stop looking. */
export const TIMING_CHOICES = { menuSeconds: [12, 15, 18, 24, 30, 45, 60], promoSeconds: [5, 7, 10, 12, 15] } as const;

const durations = ({ menuSeconds, promoSeconds }: LoopTiming) => ({
  firstPage: menuSeconds * 1000,
  extraPage: Math.round((menuSeconds * 2) / 3) * 1000,
  spotlight: Math.round(menuSeconds / 2) * 1000,
  promo: promoSeconds * 1000,
});

/** Local ads take at most one slot in this many. */
export const AD_SLOT_EVERY = 3;

export type Slide =
  | { readonly kind: 'menu'; readonly page: number; readonly pages: number; readonly durationMs: number }
  /** A fallback promo shows only when every other slide in its loop has ended. */
  | { readonly kind: 'promo'; readonly promo: Promo; readonly durationMs: number; readonly fallback?: boolean }
  | { readonly kind: 'ad'; readonly ad: LocalAd; readonly durationMs: number }
  | { readonly kind: 'spotlight'; readonly item: MenuItem; readonly pairs: readonly MenuItem[]; readonly durationMs: number };

export interface SlideAt {
  readonly index: number;
  readonly slide: Slide;
  readonly elapsedMs: number;
  /** When this slide ends, in wall-clock milliseconds. */
  readonly endsAt: number;
}

/** How many standard rows a two-line (English and Hindi) item takes. */
export const BILINGUAL_ROW_WEIGHT = 1.9;
/** The calorie and allergen line under a dish (MT-29): 2.1cqmin type on a 5.2cqmin row, about half a row. */
export const FSSAI_LINE_ROWS = 0.5;
/** The FSSAI footer band, with its gap under the time bar: the allergen key over the reference line, which takes two lines on Portrait. */
export const FSSAI_FOOTER_ROWS = { landscape: 1.5, portrait: 2 } as const;
/** What the ready numbers' strip takes from the menu zone (MT-40), as measured on the TV: 12cqmin and its gap, less the ticker it stands in for. */
export const READY_STRIP_ROWS: Readonly<Record<LayoutId, number>> = { board: 2.9, split: 2.9, spotlight: 2.9, lbar: 1.6, ticker: 1.6, portrait: 2.6 };
/** A category heading is taller than an item row: the title plus its gap. One that takes more lines counts them (heading-fit.ts). */
export const HEADING_ROWS = 1.7;
/** The most a row may grow when a page has room to spare. */
export const MAX_ROW_SPACING = 1.6;

/**
 * A layout's menu zone: how many columns, and how many standard rows (5.2% of the screen's short side)
 * fit in one column, measured from the real zone height with about a row to spare.
 */
export interface MenuFrame {
  readonly columns: number;
  readonly rows: number;
  /** How wide a column is, in cqmin, where it's wider than COLUMN_WIDTH. */
  readonly width?: number;
}

/** The narrowest menu column on a landscape TV, in cqmin: Split's. */
export const COLUMN_WIDTH = 48.8;

export const MENU_FRAMES: Readonly<Record<LayoutId, MenuFrame>> = {
  board: { columns: 3, rows: 14 },
  split: { columns: 2, rows: 14 },
  spotlight: { columns: 1, rows: 14 },
  lbar: { columns: 2, rows: 12 },
  ticker: { columns: 3, rows: 12 },
  portrait: { columns: 1, rows: 14.7, width: 91 },
};

/** Each extra size (half and full) adds most of a row, as measured on the TV: sizes stack in the price slot so the name keeps its width. */
export const SIZE_ROW_WEIGHT = 0.88;

/** Standard rows one item takes: a two-line bilingual name, or stacked sizes, whichever is taller. A wide column sets either side by side where they fit. */
export function itemRows(item: MenuItem, rowWeight = 1): number {
  const sizes = item.wide?.sizesBeside ? 1 : (item.sizes?.length ?? 1);
  const name = item.wide && item.wide.hindi !== 'below' ? 1 : rowWeight;
  // The calorie and allergen line runs under the name and the prices, so it adds to whichever is taller.
  const label = FSSAI_LINE_ROWS * factsLines(item);
  return Math.max(name + (item.fit?.rows ?? 0), 1 + SIZE_ROW_WEIGHT * (sizes - 1)) + label;
}

/**
 * The menu zone with calories and allergens on (MT-29): the footer band with the allergen key and FSSAI's
 * reference line takes its rows from the bottom, so pages are counted for what is left and no dish falls off.
 */
export function menuFrame(layout: LayoutId, fssai = false, readyNumbers = false): MenuFrame {
  const full = MENU_FRAMES[layout];
  const frame = readyNumbers ? { ...full, rows: full.rows - READY_STRIP_ROWS[layout] } : full;
  if (!fssai) return frame;
  return { ...frame, rows: frame.rows - (layout === 'portrait' ? FSSAI_FOOTER_ROWS.portrait : FSSAI_FOOTER_ROWS.landscape) };
}

const headingRows = (category: MenuCategory): number => category.headingRows ?? HEADING_ROWS;

/** Standard rows a category takes with its heading. */
export const categorySize = (category: MenuCategory, rowWeight = 1): number => category.items.reduce((rows, item) => rows + itemRows(item, rowWeight), 0) + headingRows(category);

/** Columns needed if no column may hold more than `limit` rows, keeping categories whole and in order. */
function columnsNeeded(sizes: readonly number[], limit: number): number {
  let columns = 1;
  let used = 0;
  for (const size of sizes) {
    if (used > 0 && used + size > limit + 0.01) {
      columns += 1;
      used = 0;
    }
    used += size;
  }
  return columns;
}

/**
 * Rows in the busiest column when whole categories flow, in order, into `columns` columns as evenly
 * as possible.
 */
export function busiestColumn(page: readonly MenuCategory[], columns: number, rowWeight = 1): number {
  return evenLimit(page.map((category) => categorySize(category, rowWeight)), columns);
}

/** The lowest column that holds these sizes, in order, in this many columns; everything in one when nothing lower does. */
function evenLimit(heights: readonly number[], columns: number): number {
  if (heights.length === 0) return 0;
  // To a hundredth, like the limits: 13.600000000000001 rows must fit a limit of 13.6.
  const sizes = heights.map((height) => Math.round(height * 100) / 100);
  const candidates = new Set<number>();
  for (let from = 0; from < sizes.length; from += 1) {
    let sum = 0;
    for (let to = from; to < sizes.length; to += 1) {
      sum += sizes[to];
      candidates.add(Math.round(sum * 100) / 100);
    }
  }
  const sorted = [...candidates].sort((a, b) => a - b);
  return sorted.find((limit) => limit >= Math.max(...sizes) && columnsNeeded(sizes, limit) <= Math.max(1, columns)) ?? sorted[sorted.length - 1];
}

export interface MenuColumnsPlan {
  /** Rows in the fullest column. */
  readonly rows: number;
  /** A lone category taller than a column, which runs from one into the next. */
  readonly isRunning: boolean;
  /** Where the second column and any after it start: at a category, or at a dish when one category runs over them. */
  readonly starts: readonly number[];
}

/**
 * Where a page's columns break. The TV is told, rather than left to even the columns out itself: a browser's own guess
 * can come out too short for dishes that mustn't be split, and put the last one in a column off the page.
 */
export function planColumns(page: readonly MenuCategory[], frame: MenuFrame, rowWeight = 1): MenuColumnsPlan {
  const isRunning = page.length === 1 && busiestColumn(page, 1, rowWeight) > frame.rows;
  if (!isRunning) return { ...breakColumns(page.map((category) => categorySize(category, rowWeight)), frame.columns), isRunning };
  // Dishes are shared out as if the heading weren't there, so it never stands over fewer than the next column has, unless that is too tall.
  const dishes = page[0].items.map((item) => itemRows(item, rowWeight));
  const even = breakColumns(dishes, frame.columns, headingRows(page[0]));
  if (even.rows <= frame.rows) return { ...even, isRunning };
  return { ...breakColumns(dishes.map((rows, index) => rows + (index === 0 ? headingRows(page[0]) : 0)), frame.columns), isRunning };
}

/** Even columns of these sizes, in order; `heading` stands over the first and isn't shared out. */
function breakColumns(sizes: readonly number[], columns: number, heading = 0): Pick<MenuColumnsPlan, 'rows' | 'starts'> {
  const limit = evenLimit(sizes, columns);
  const starts: number[] = [];
  let used = 0;
  let first = 0;
  sizes.forEach((size, index) => {
    if (used > 0 && used + size > limit + 0.01) {
      starts.push(index);
      used = 0;
    }
    used += size;
    if (starts.length === 0) first = used;
  });
  return { rows: Math.max(limit, Math.round((first + heading) * 100) / 100), starts };
}

function fillPages(categories: readonly MenuCategory[], frame: MenuFrame, rowWeight: number, rowLimit: number): MenuCategory[][] {
  const pages: MenuCategory[][] = [];
  let current: MenuCategory[] = [];
  for (const category of categories) {
    const next = [...current, category];
    if (current.length > 0 && busiestColumn(next, frame.columns, rowWeight) > rowLimit) {
      pages.push(current);
      current = [category];
    } else {
      current = next;
    }
  }
  if (current.length > 0) pages.push(current);
  return pages;
}

/** Whether one category's dishes fit a page under its heading, running from one column into the next as the TV lays them out. */
function fitsPage(category: MenuCategory, frame: MenuFrame, rowWeight: number): boolean {
  let columns = 1;
  let used = headingRows(category);
  for (const item of category.items) {
    const rows = itemRows(item, rowWeight);
    if (used + rows > frame.rows) {
      columns += 1;
      used = 0;
    }
    used += rows;
  }
  return columns <= frame.columns;
}

/** A category too long for a page of its own, in as few even parts as fit, each under the same heading. Any other stays whole. */
function splitCategory(category: MenuCategory, frame: MenuFrame, rowWeight: number): readonly MenuCategory[] {
  const { items } = category;
  for (let parts = 1; ; parts += 1) {
    const from = (part: number): number => Math.ceil((part * items.length) / parts);
    const split = Array.from({ length: parts }, (_, part) => items.slice(from(part), from(part + 1)));
    if (parts < items.length && !split.every((part) => fitsPage({ ...category, items: part }, frame, rowWeight))) continue;
    return split.map((part, index) => ({ ...category, id: index === 0 ? category.id : `${category.id}-${index + 1}`, items: part }));
  }
}

/** Whether a page's dishes all stay on it: whole categories in each column, or one long category running over them. */
export function fitsColumns(page: readonly MenuCategory[], frame: MenuFrame, rowWeight = 1): boolean {
  return busiestColumn(page, frame.columns, rowWeight) <= frame.rows || (page.length === 1 && fitsPage(page[0], frame, rowWeight));
}

const LIMIT_STEP = 0.5;

/**
 * Splits categories into pages of whole categories so that no column on any page holds more rows
 * than the frame allows; a category longer than a page runs over several. Uses as few pages as possible, then evens them out so no page is nearly empty.
 */
export function paginateMenu(menu: readonly MenuCategory[], frame: MenuFrame, rowWeight = 1): readonly (readonly MenuCategory[])[] {
  const categories = fitHeadings(fitWideRows(menu, frame, rowWeight > 1), frame, rowWeight > 1).flatMap((category) => splitCategory(category, frame, rowWeight));
  let best = fillPages(categories, frame, rowWeight, frame.rows);
  if (best.length <= 1) return best.length > 0 ? best : [[]];
  for (let limit = frame.rows - LIMIT_STEP; limit >= LIMIT_STEP; limit -= LIMIT_STEP) {
    const tighter = fillPages(categories, frame, rowWeight, limit);
    if (tighter.length > best.length) break;
    best = tighter;
  }
  return best;
}

/**
 * How much taller each menu row should be on a page with room to spare. Text size never changes
 * (columns run out of width before height); rows spread out to fill the busiest column instead.
 */
export function menuRowSpacing(page: readonly MenuCategory[], frame: MenuFrame, rowWeight = 1): number {
  const busiest = planColumns(page, frame, rowWeight).rows;
  if (busiest <= 0) return 1;
  return Math.round(Math.min(MAX_ROW_SPACING, Math.max(1, frame.rows / busiest)) * 100) / 100;
}

/** Interleaves the owner's promos with approved local ads: promos first, ads at most one slot in three. */
export function sideSlides(promos: readonly Promo[], ads: readonly LocalAd[], timing: LoopTiming = DEFAULT_TIMING): readonly Slide[] {
  const slides: Slide[] = [];
  const { promo: durationMs } = durations(timing);
  let adIndex = 0;
  promos.forEach((promo, index) => {
    slides.push({ kind: 'promo', promo, durationMs });
    const isAdSlot = (index + 1) % (AD_SLOT_EVERY - 1) === 0;
    if (isAdSlot && adIndex < ads.length) {
      slides.push({ kind: 'ad', ad: ads[adIndex], durationMs });
      adIndex += 1;
    }
  });
  return slides;
}

function menuSlides(pages: number, timing: LoopTiming): readonly Slide[] {
  const { firstPage, extraPage } = durations(timing);
  return Array.from({ length: pages }, (_, page) => ({
    kind: 'menu' as const,
    page,
    pages,
    durationMs: page === 0 ? firstPage : extraPage,
  }));
}

/**
 * Featured items for Spotlight: today's special first, then bestsellers and new items, or with none of those
 * the first few dishes. Never a sold-out one.
 */
export function spotlightSlides(categories: readonly MenuCategory[], timing: LoopTiming = DEFAULT_TIMING, specialId?: string): readonly Slide[] {
  const all = categories.flatMap((category) => category.items).filter((item) => !item.soldOut);
  const special = all.filter((item) => item.id === specialId);
  const rest = all.filter((item) => item.id !== specialId);
  const featured = rest.filter((item) => item.badges?.some((badge) => badge === 'bestseller' || badge === 'new' || badge === 'chef'));
  const heroes = [...special, ...(featured.length > 0 ? featured : rest.slice(0, 3))];
  return heroes.map((item) => {
    // Pairs that look different come first; dishes sharing a plate fill in when there aren't enough.
    const others = all.filter((other) => other.id !== item.id);
    const looksDifferent = (other: MenuItem) => Boolean(other.photo) || other.emoji !== item.emoji;
    const pairs = [...others.filter(looksDifferent), ...others.filter((other) => !looksDifferent(other))].slice(0, 3);
    return { kind: 'spotlight' as const, item, pairs, durationMs: durations(timing).spotlight };
  });
}

/**
 * The main zone's slides. Board and Ticker alternate menu pages with takeovers;
 * Spotlight cycles heroes; Split, L-bar and Portrait keep the menu still and rotate the side zone instead.
 */
export function mainSlides(layout: LayoutId, restaurant: Restaurant, rowWeight = 1, timing: LoopTiming = DEFAULT_TIMING, readyNumbers = false): readonly Slide[] {
  if (layout === 'spotlight') {
    const heroes = spotlightSlides(restaurant.categories, timing, restaurant.specialId);
    if (heroes.length > 0) return heroes;
  }
  const pages = paginateMenu(restaurant.categories, menuFrame(layout, restaurant.fssai, readyNumbers), rowWeight).length;
  const menu = menuSlides(pages, timing);
  if (layout === 'board') {
    const takeovers = sideSlides(restaurant.promos, restaurant.ads, timing);
    // One takeover after each full pass of the menu; with none, the menu alone.
    if (takeovers.length > 0) return takeovers.flatMap((takeover) => [...menu, takeover]);
  }
  return menu;
}

/** The layouts that draw the side zone. Its loop runs on every layout, seen or not. */
export const SIDE_ZONE_LAYOUTS: readonly LayoutId[] = ['split', 'lbar', 'portrait'];

/** The card a side zone with nothing to promote shows. */
export const WELCOME_ID = 'welcome';

/**
 * The side zone's slides (Split, L-bar, Portrait). A restaurant with no promos and no featured dishes
 * still gets a welcome card with its name, so the zone is never empty.
 */
export function sideLoop(restaurant: Restaurant, timing: LoopTiming = DEFAULT_TIMING): readonly Slide[] {
  const slides = sideSlides(restaurant.promos, restaurant.ads, timing);
  const welcome: Promo = { id: WELCOME_ID, kind: 'special', label: 'Welcome', headline: restaurant.name, line: restaurant.tagline, emoji: '🍽️' };
  const alone = sideSlides(restaurant.featured ?? [welcome], [], timing);
  if (slides.length === 0) return alone;
  // When every slide can end, the featured dishes wait behind them for a TV that has no network by then.
  const canAllEnd = slides.every((slide) => slide.kind === 'promo' && slide.promo.endsAt !== undefined);
  return canAllEnd ? [...slides, ...alone.map((slide) => ({ ...slide, fallback: true }))] : slides;
}

/** Time for a changed bundle to reach most TVs: the live stream checks for a new version every 2 s, then the TV fetches it. */
export const SPECIAL_LEAD_MS = 3_000;

/**
 * When the side zone's loop starts, in wall-clock milliseconds. Every side slide lasts one promo beat, so the side zone
 * changes on the same beat on every TV whatever plays. With today's special set, the loop counts from the first beat at
 * least SPECIAL_LEAD_MS after it was set, so its own turn for the special joins on to the showing each TV started when
 * it heard (specialShowing), and the TVs that heard by then are back in step when it ends (MT-25).
 */
export function sideLoopStart(restaurant: Restaurant, timing: LoopTiming = DEFAULT_TIMING): number {
  if (restaurant.specialSetAt === undefined) return 0;
  const beat = durations(timing).promo;
  return Math.ceil((restaurant.specialSetAt + SPECIAL_LEAD_MS) / beat) * beat;
}

/** A new special's first showing in the side zone, by the loop's clock. `setAt` says which pick it is for. */
export interface SpecialShowing {
  readonly setAt?: number;
  readonly from: number;
  readonly until: number;
}

/**
 * A special just picked goes up the moment a TV hears of it, `nowMs`, and stays until the first beat that gives it a
 * promo's length; then the loop goes on by the clock. When the loop would show the special again right then, it stays up
 * for that turn too, as one showing, so it never comes in twice.
 */
export function specialShowing(restaurant: Restaurant, nowMs: number, timing: LoopTiming = DEFAULT_TIMING): SpecialShowing {
  const beat = durations(timing).promo;
  const until = Math.ceil((nowMs + beat) / beat) * beat;
  const isItsTurn = slideAt(sideLoop(restaurant, timing), until, sideLoopStart(restaurant, timing)).index === 0;
  return { setAt: restaurant.specialSetAt, from: nowMs, until: isItsTurn ? until + beat : until };
}

export function loopLength(slides: readonly Slide[]): number {
  return slides.reduce((total, slide) => total + slide.durationMs, 0);
}

/** A promo's end changes the loop at any moment: a slide that would come up for less than this stays down, as it would flash by. */
export const MIN_SHOWN_MS = 3_000;

const isFallback = (slide: Slide): boolean => slide.kind === 'promo' && slide.fallback === true;

/**
 * The slides on at `nowMs`: a promo leaves at its end by the wall clock, even with no network, and a fallback
 * shows only when nothing else is left. A loop with nothing left keeps playing as it was rather than go blank.
 */
export function liveSlides(slides: readonly Slide[], nowMs: number): readonly Slide[] {
  const ended = (slide: Slide): boolean => slide.kind === 'promo' && slide.promo.endsAt !== undefined && slide.promo.endsAt <= nowMs;
  const live = slides.filter((slide) => !ended(slide) && !isFallback(slide));
  if (live.length > 0) return live;
  const fallback = slides.filter(isFallback);
  return fallback.length > 0 ? fallback : slides;
}

/** The slide whose turn it is at `nowMs`, by the length of each turn alone. */
function turnAt(slides: readonly Slide[], nowMs: number, startMs: number): SlideAt {
  const playing = liveSlides(slides, nowMs);
  const total = loopLength(playing);
  const position = (((nowMs - startMs) % total) + total) % total;
  let start = 0;
  for (let index = 0; index < playing.length; index += 1) {
    const slide = playing[index];
    if (position < start + slide.durationMs) {
      const elapsedMs = position - start;
      return { index, slide, elapsedMs, endsAt: nowMs - elapsedMs + slide.durationMs };
    }
    start += slide.durationMs;
  }
  // Unreachable: position is always inside the loop.
  const last = playing.length - 1;
  return { index: last, slide: playing[last], elapsedMs: 0, endsAt: nowMs + playing[last].durationMs };
}

const promoEnd = (slide: Slide): number => (slide.kind === 'promo' ? (slide.promo.endsAt ?? Infinity) : Infinity);

/** The same slide, up from `from` until `endsAt`. */
const upFor = (at: SlideAt, from: number, endsAt: number, nowMs: number): SlideAt => ({ ...at, slide: { ...at.slide, durationMs: endsAt - from }, elapsedMs: nowMs - from, endsAt });

/**
 * Which slide is on screen at wall-clock time `nowMs` in a loop counted from `startMs`. Deterministic, so screens stay in sync.
 * A promo leaves at its end, in the middle of its turn too. When a promo's end changes the loop, the slide that is up plays
 * out, and none comes up for less than MIN_SHOWN_MS.
 */
export function slideAt(slides: readonly Slide[], nowMs: number, startMs = 0): SlideAt {
  if (slides.length === 0) throw new Error('A screen loop needs at least one slide.');
  const now = Math.floor(nowMs);
  const lastEnd = Math.max(...slides.map(promoEnd).filter((end) => end <= now));
  if (lastEnd > -Infinity) {
    const before = slideAt(slides, lastEnd - 1, startMs);
    if (now < before.endsAt) return { ...before, elapsedMs: before.elapsedMs + now - (lastEnd - 1) };
    const first = turnAt(slides, before.endsAt, startMs);
    if (first.endsAt - before.endsAt < MIN_SHOWN_MS) {
      // Too little of this turn is left: the next slide comes up now.
      const next = turnAt(slides, first.endsAt, startMs);
      const until = Math.min(next.endsAt, promoEnd(next.slide));
      if (now < until) return upFor(next, before.endsAt, until, now);
    }
  }
  const turn = turnAt(slides, now, startMs);
  const from = now - turn.elapsedMs;
  const end = promoEnd(turn.slide);
  if (end <= now || end >= turn.endsAt) return turn;
  const isAlone = liveSlides(slides, now).length === 1;
  // Its last turn would be over in a moment, so it left with the slide before.
  if (!isAlone && end - from < MIN_SHOWN_MS) return slideAt(slides.map((slide) => (slide === turn.slide && slide.kind === 'promo' ? { ...slide, promo: { ...slide.promo, endsAt: from } } : slide)), now, startMs);
  return upFor(turn, from, end, now);
}

/** A short name for what a slide shows, for heartbeats and the owner's screen status. */
export function slideLabel(slide: Slide): string {
  switch (slide.kind) {
    case 'menu':
      return `menu:${slide.page}`;
    case 'promo':
      return `promo:${slide.promo.id}`;
    case 'ad':
      return `ad:${slide.ad.id}`;
    case 'spotlight':
      return `spotlight:${slide.item.id}`;
  }
}

/** Formats rupees for a TV: no decimals for whole amounts, Indian digit grouping. */
export function formatRupees(amount: number): string {
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount);
}
