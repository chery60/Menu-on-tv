import type { LayoutId, LocalAd, MenuCategory, MenuItem, Promo, Restaurant } from './types';

/**
 * The screen loop. Pure functions only: the player passes in the wall-clock time, so every TV
 * in a shop shows the same slide at the same moment without talking to each other.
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
/** The FSSAI footer band: one line of 1.9cqmin mono, two on Portrait, where the reference line wraps. */
export const FSSAI_FOOTER_ROWS = { landscape: 1, portrait: 1.5 } as const;
/** A category heading is taller than an item row: the title plus its gap. */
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
}

export const MENU_FRAMES: Readonly<Record<LayoutId, MenuFrame>> = {
  board: { columns: 3, rows: 14 },
  split: { columns: 2, rows: 14 },
  spotlight: { columns: 1, rows: 14 },
  lbar: { columns: 2, rows: 12 },
  ticker: { columns: 3, rows: 12 },
  portrait: { columns: 1, rows: 13.5 },
};

/** Each extra size (half and full) adds most of a row: sizes stack in the price slot so the name keeps its width. */
export const SIZE_ROW_WEIGHT = 0.8;

/** Standard rows one item takes: a two-line bilingual name, or stacked sizes, whichever is taller. */
export function itemRows(item: MenuItem, rowWeight = 1): number {
  const sizes = item.sizes?.length ?? 1;
  // The calorie and allergen line sits under the name, so it adds to the name's side, not to stacked prices.
  const label = item.kcal !== undefined || (item.allergens?.length ?? 0) > 0 ? FSSAI_LINE_ROWS : 0;
  return Math.max(rowWeight + label, 1 + SIZE_ROW_WEIGHT * (sizes - 1));
}

/**
 * The menu zone with calories and allergens on (MT-29): the footer band with the allergen key and FSSAI's
 * reference line takes its rows from the bottom, so pages are counted for what is left and no dish falls off.
 */
export function menuFrame(layout: LayoutId, fssai = false): MenuFrame {
  const frame = MENU_FRAMES[layout];
  if (!fssai) return frame;
  return { ...frame, rows: frame.rows - (layout === 'portrait' ? FSSAI_FOOTER_ROWS.portrait : FSSAI_FOOTER_ROWS.landscape) };
}

const categorySize = (category: MenuCategory, rowWeight: number): number => category.items.reduce((rows, item) => rows + itemRows(item, rowWeight), 0) + HEADING_ROWS;

/** Columns needed if no column may hold more than `limit` rows, keeping categories whole and in order. */
function columnsNeeded(sizes: readonly number[], limit: number): number {
  let columns = 1;
  let used = 0;
  for (const size of sizes) {
    if (used > 0 && used + size > limit) {
      columns += 1;
      used = 0;
    }
    used += size;
  }
  return columns;
}

/**
 * Rows in the busiest column when whole categories flow, in order, into `columns` columns as evenly
 * as possible. This is the split CSS column balancing finds.
 */
export function busiestColumn(page: readonly MenuCategory[], columns: number, rowWeight = 1): number {
  const sizes = page.map((category) => categorySize(category, rowWeight));
  if (sizes.length === 0) return 0;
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

/** Half of the row a column has to spare: a category that just fits keeps to one page. */
const SPARE_ROWS = 0.5;

/** Whether dishes under one heading fit a page, running from one column into the next as the TV lays them out. */
function fitsPage(items: readonly MenuItem[], frame: MenuFrame, rowWeight: number): boolean {
  const sizes = items.map((item, index) => itemRows(item, rowWeight) + (index === 0 ? HEADING_ROWS : 0));
  return columnsNeeded(sizes, frame.rows + SPARE_ROWS) <= frame.columns;
}

/** A category too long for a page of its own, in as few even parts as fit, each under the same heading. Any other stays whole. */
function splitCategory(category: MenuCategory, frame: MenuFrame, rowWeight: number): readonly MenuCategory[] {
  const { items } = category;
  for (let parts = 1; ; parts += 1) {
    const from = (part: number): number => Math.ceil((part * items.length) / parts);
    const split = Array.from({ length: parts }, (_, part) => items.slice(from(part), from(part + 1)));
    if (parts < items.length && !split.every((part) => fitsPage(part, frame, rowWeight))) continue;
    return split.map((part, index) => ({ ...category, id: index === 0 ? category.id : `${category.id}-${index + 1}`, items: part }));
  }
}

const LIMIT_STEP = 0.5;

/**
 * Splits categories into pages of whole categories so that no column on any page holds more rows
 * than the frame allows; a category longer than a page runs over several. Uses as few pages as possible, then evens them out so no page is nearly empty.
 */
export function paginateMenu(menu: readonly MenuCategory[], frame: MenuFrame, rowWeight = 1): readonly (readonly MenuCategory[])[] {
  const categories = menu.flatMap((category) => splitCategory(category, frame, rowWeight));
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
  const busiest = busiestColumn(page, frame.columns, rowWeight);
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
export function mainSlides(layout: LayoutId, restaurant: Restaurant, rowWeight = 1, timing: LoopTiming = DEFAULT_TIMING): readonly Slide[] {
  if (layout === 'spotlight') {
    const heroes = spotlightSlides(restaurant.categories, timing, restaurant.specialId);
    if (heroes.length > 0) return heroes;
  }
  const pages = paginateMenu(restaurant.categories, menuFrame(layout, restaurant.fssai), rowWeight).length;
  const menu = menuSlides(pages, timing);
  if (layout === 'board') {
    const takeovers = sideSlides(restaurant.promos, restaurant.ads, timing);
    // One takeover after each full pass of the menu; with none, the menu alone.
    if (takeovers.length > 0) return takeovers.flatMap((takeover) => [...menu, takeover]);
  }
  return menu;
}

/**
 * The side zone's slides (Split, L-bar, Portrait). A restaurant with no promos and no featured dishes
 * still gets a welcome card with its name, so the zone is never empty.
 */
export function sideLoop(restaurant: Restaurant, timing: LoopTiming = DEFAULT_TIMING): readonly Slide[] {
  const slides = sideSlides(restaurant.promos, restaurant.ads, timing);
  const welcome: Promo = { id: 'welcome', kind: 'special', label: 'Welcome', headline: restaurant.name, line: restaurant.tagline, emoji: '🍽️' };
  const alone = sideSlides(restaurant.featured ?? [welcome], [], timing);
  if (slides.length === 0) return alone;
  // When every slide can end, the featured dishes wait behind them for a TV that has no network by then.
  const canAllEnd = slides.every((slide) => slide.kind === 'promo' && slide.promo.endsAt !== undefined);
  return canAllEnd ? [...slides, ...alone.map((slide) => ({ ...slide, fallback: true }))] : slides;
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
