import { describe, expect, it } from 'vitest';
import { DEMO_RESTAURANT } from '@/content/demo-restaurant';
import {
  DEFAULT_TIMING,
  BILINGUAL_ROW_WEIGHT,
  busiestColumn,
  formatRupees,
  FSSAI_FOOTER_ROWS,
  FSSAI_LINE_ROWS,
  HEADING_ROWS,
  itemRows,
  liveSlides,
  loopLength,
  mainSlides,
  MAX_ROW_SPACING,
  MENU_FRAMES,
  menuFrame,
  MENU_SLIDE_MS,
  MIN_SHOWN_MS,
  menuRowSpacing,
  type MenuFrame,
  paginateMenu,
  planColumns,
  PROMO_SLIDE_MS,
  sideLoop,
  sideLoopStart,
  specialShowing,
  sideSlides,
  slideAt,
  slideLabel,
  SPECIAL_LEAD_MS,
  spotlightSlides,
  TIMING_CHOICES,
  type Slide,
} from './loop';
import { LAYOUT_IDS, type MenuCategory, type Restaurant } from './types';

const category = (id: string, count: number): MenuCategory => ({
  id,
  name: id,
  items: Array.from({ length: count }, (_, index) => ({ id: `${id}-${index}`, name: `${id} ${index}`, price: 10, diet: 'veg' as const, emoji: '☕' })),
});

const frame = (columns: number, rows: number): MenuFrame => ({ columns, rows });
const rowsOf = (page: readonly MenuCategory[], weight = 1): number => page.reduce((sum, c) => sum + c.items.length * weight + HEADING_ROWS, 0);

describe('busiestColumn', () => {
  it('finds the even split CSS columns make, keeping categories whole', () => {
    // Sizes 4.7, 5.7 and 4.7 rows: the best two-column split is 4.7 | 10.4.
    expect(busiestColumn([category('a', 3), category('b', 4), category('c', 3)], 2)).toBeCloseTo(10.4);
    // Three columns hold one category each.
    expect(busiestColumn([category('a', 3), category('b', 4), category('c', 3)], 3)).toBeCloseTo(5.7);
  });

  it('fits a column its own height exactly, whatever the decimals add up to', () => {
    // Six dishes in two languages under a two-line heading: 6 × 1.9 + 2.2 is 13.600000000000001.
    const page = [{ ...category('a', 6), headingRows: 2.2 }, category('b', 3)];
    expect(busiestColumn(page, 2, 1.9)).toBe(13.6);
  });

  it('is zero for an empty page', () => {
    expect(busiestColumn([], 2)).toBe(0);
  });
});

describe('paginateMenu', () => {
  it('keeps whole categories together and starts a new page when a column would overflow', () => {
    const pages = paginateMenu([category('a', 5), category('b', 5), category('c', 1)], frame(1, 10));
    expect(pages.map((page) => page.map((c) => c.id))).toEqual([['a'], ['b', 'c']]);
  });

  it('fits the whole demo menu on one page of the full board', () => {
    expect(paginateMenu(DEMO_RESTAURANT.categories, MENU_FRAMES.board)).toHaveLength(1);
  });

  it('never lets a column on any page hold more rows than its layout allows', () => {
    for (const layout of LAYOUT_IDS) {
      for (const weight of [1, BILINGUAL_ROW_WEIGHT]) {
        for (const page of paginateMenu(DEMO_RESTAURANT.categories, MENU_FRAMES[layout], weight)) {
          expect(busiestColumn(page, MENU_FRAMES[layout].columns, weight) <= MENU_FRAMES[layout].rows || page.length === 1, `${layout} ×${weight}`).toBe(true);
        }
      }
    }
  });

  it('evens out pages so the last one isn’t nearly empty', () => {
    const pages = paginateMenu([category('a', 4), category('b', 4), category('c', 4), category('d', 2)], frame(1, 12));
    // Two even pages rather than one packed page and a lone small category.
    expect(pages.map((page) => page.map((c) => c.id))).toEqual([['a', 'b'], ['c', 'd']]);
    expect(Math.min(...pages.map((page) => rowsOf(page)))).toBeGreaterThan(8);
  });

  it('gives two-line bilingual items more room', () => {
    const mono = paginateMenu(DEMO_RESTAURANT.categories, MENU_FRAMES.split);
    const bilingual = paginateMenu(DEMO_RESTAURANT.categories, MENU_FRAMES.split, BILINGUAL_ROW_WEIGHT);
    expect(bilingual.length).toBeGreaterThan(mono.length);
  });

  it('never returns zero pages, even for an empty menu', () => {
    expect(paginateMenu([], frame(2, 12))).toEqual([[]]);
  });

  it('runs a category longer than a page over several, even, under the same heading', () => {
    const pages = paginateMenu([category('big', 30)], frame(1, 10));
    expect(pages.map((page) => page.map(({ name, items }) => [name, items.length]))).toEqual([8, 7, 8, 7].map((count) => [[category('big', 1).name, count]]));
    // One that fits by running on into the next column stays on one page.
    expect(paginateMenu([category('wide', 15)], frame(2, 10))).toHaveLength(1);
  });
});

describe('planColumns', () => {
  it('starts a column at a category, as evenly as whole categories allow', () => {
    expect(planColumns([category('a', 3), category('b', 4), category('c', 3)], frame(3, 12))).toMatchObject({ isRunning: false, starts: [1, 2] });
    expect(planColumns([category('a', 3), category('b', 3), category('c', 3)], frame(2, 12)).starts).toHaveLength(1);
    expect(planColumns([category('a', 3)], frame(3, 12)).starts).toEqual([]);
  });

  it('never leaves a heading over fewer dishes than the next column has, while they fit', () => {
    // Ticker with both names: 5 dishes used to come out as 1, 2 and 2.
    expect(planColumns([category('a', 5)], frame(3, 10), BILINGUAL_ROW_WEIGHT)).toMatchObject({ isRunning: true, starts: [2, 4] });
    const tight = planColumns([category('a', 18)], frame(2, 10.8));
    expect(tight.rows).toBeLessThanOrEqual(10.8);
  });

  it('starts a column at a dish when one category is taller than a column, in no more columns than there are', () => {
    for (let count = 11; count <= 22; count += 1) {
      const plan = planColumns([category('a', count)], frame(2, 12));
      expect(plan.isRunning, String(count)).toBe(true);
      expect(plan.starts, String(count)).toHaveLength(1);
      expect(plan.rows).toBeLessThanOrEqual(12);
      expect(Math.abs(count - 2 * plan.starts[0])).toBeLessThanOrEqual(3);
    }
  });
});

describe('menuRowSpacing', () => {
  it('spreads rows out on roomy pages, up to a limit', () => {
    expect(menuRowSpacing([category('a', 3)], frame(1, 14))).toBe(MAX_ROW_SPACING);
    expect(menuRowSpacing([category('a', 6), category('b', 6)], frame(2, 12))).toBeGreaterThan(1);
  });

  it('sizes spacing for the busiest column, since whole categories can’t split', () => {
    // Busiest column 10.4 rows in a 12-row frame.
    expect(menuRowSpacing([category('a', 3), category('b', 4), category('c', 3)], frame(2, 12))).toBe(1.15);
  });

  it('never packs rows tighter than the standard height', () => {
    expect(menuRowSpacing([category('a', 30)], frame(1, 12))).toBe(1);
    expect(menuRowSpacing([], frame(2, 12))).toBe(1);
  });
});

describe('sideSlides', () => {
  it('shows the owner’s promos first and gives local ads at most one slot in three', () => {
    const slides = sideSlides(DEMO_RESTAURANT.promos, DEMO_RESTAURANT.ads);
    const kinds = slides.map((slide) => slide.kind);
    expect(kinds[0]).toBe('promo');
    expect(kinds.filter((kind) => kind === 'ad').length).toBeLessThanOrEqual(Math.floor(kinds.length / 3));
    expect(kinds).toEqual(['promo', 'promo', 'ad', 'promo', 'promo', 'ad', 'promo', 'promo']);
  });

  it('plays promos alone when no ads are approved', () => {
    expect(sideSlides(DEMO_RESTAURANT.promos, []).every((slide) => slide.kind === 'promo')).toBe(true);
  });
});

describe('promos with an end', () => {
  const END = 1_000_000;
  const [first, second] = DEMO_RESTAURANT.promos;
  const ending = { ...first, id: 'ending', endsAt: END };
  const ids = (slides: readonly Slide[]) => slides.map((slide) => (slide.kind === 'promo' ? slide.promo.id : slide.kind));

  it('leave the loop at their end by the wall clock, with no new bundle', () => {
    const slides = sideSlides([ending, second], []);
    expect(ids(liveSlides(slides, END - 1))).toEqual(['ending', second.id]);
    expect(ids(liveSlides(slides, END))).toEqual([second.id]);
    const later = slideAt(slides, END + 123);
    expect(later.slide.kind === 'promo' && later.slide.promo.id).toBe(second.id);
  });

  it('leave a full board pass as menu pages only', () => {
    const board = mainSlides('board', { ...DEMO_RESTAURANT, promos: [ending], ads: [] });
    expect(board.some((slide) => slide.kind === 'promo')).toBe(true);
    expect(liveSlides(board, END).every((slide) => slide.kind === 'menu')).toBe(true);
  });

  it('leave the featured dishes on when the last promo ends, on the same turns as a TV that has heard of the end', () => {
    const [ending, ...dishes] = DEMO_RESTAURANT.promos;
    const end = 600_000;
    const offline = sideLoop({ ...DEMO_RESTAURANT, ads: [], promos: [{ ...ending, endsAt: end }], featured: dishes });
    const online = sideLoop({ ...DEMO_RESTAURANT, ads: [], promos: dishes });
    const up = (slides: readonly Slide[], now: number): string => slideLabel(slideAt(slides, now).slide);
    expect(up(offline, end - 1)).toBe(`promo:${ending.id}`);
    const seen = new Set<string>();
    // From the first slide change after the end, as the slide up at the end can be cut short.
    for (let now = Math.ceil(end / 7_000) * 7_000 + 7_000; now < end + 120_000; now += 500) {
      expect(up(offline, now)).toBe(up(online, now));
      seen.add(up(offline, now));
    }
    expect(seen.size).toBe(dishes.length);
  });

  it('leave the welcome card behind when every side promo has ended, so the zone is never empty', () => {
    const side = sideLoop({ ...DEMO_RESTAURANT, promos: [ending], ads: [] });
    expect(ids(side)).toEqual(['ending', 'welcome']);
    expect(ids(liveSlides(side, END - 1))).toEqual(['ending']);
    const after = slideAt(side, END);
    expect(after.slide.kind === 'promo' && after.slide.promo).toMatchObject({ id: 'welcome', headline: DEMO_RESTAURANT.name });
    expect(sideLoop({ ...DEMO_RESTAURANT, promos: [ending, second], ads: [] }).some((slide) => slide.kind === 'promo' && slide.fallback)).toBe(false);
  });

  describe('whenever in the loop the end falls', () => {
    const combo = { ...second, id: 'combo' };
    const another = { ...second, id: 'another' };
    const LOOPS = { alone: [ending], 'with one more': [ending, combo], 'with two more': [combo, ending, another] };
    const cases = Object.entries(LOOPS).flatMap(([name, promos]) =>
      TIMING_CHOICES.promoSeconds.flatMap((promoSeconds) =>
        (['side', 'board'] as const).map((zone) => {
          const timing = { menuSeconds: 18, promoSeconds };
          const restaurant = { ...DEMO_RESTAURANT, promos, ads: [] };
          return [name, promoSeconds, zone, zone === 'side' ? sideLoop(restaurant, timing) : mainSlides('board', restaurant, 1, timing)] as const;
        }),
      ),
    );

    it.each(cases)('the promo %s, at %d s, %s: leaves at its end, and no other slide flashes by', (_name, _seconds, _zone, slides) => {
      const STEP = 250;
      for (let offset = 0; offset < loopLength(slides); offset += STEP) {
        // The same loop, started at another moment, so the end falls everywhere in it.
        const at = (now: number) => slideAt(slides, now, offset);
        const shown: { label: string; from: number; until: number }[] = [];
        const wrong: number[] = [];
        for (let now = END - 60_000; now < END + 60_000; now += STEP) {
          const { slide, endsAt, elapsedMs } = at(now);
          const label = slideLabel(slide);
          // The time bar is full when the slide leaves. One `expect` for each of these moments would take seconds.
          if (endsAt <= now || endsAt - now !== slide.durationMs - elapsedMs) wrong.push(now);
          if (shown.at(-1)?.label === label) shown[shown.length - 1] = { ...shown[shown.length - 1], until: now + STEP };
          else shown.push({ label, from: now, until: now + STEP });
        }
        expect(wrong).toEqual([]);
        expect(shown.every(({ label, until }) => label !== 'promo:ending' || until <= END)).toBe(true);
        const whole = shown.slice(1, -1);
        expect(whole.filter(({ from, until }) => until - from < MIN_SHOWN_MS)).toEqual([]);
      }
    });

    it('lets the slide that is up play out when another one ends', () => {
      const slides = sideSlides([ending, combo, another], []);
      const beat = PROMO_SLIDE_MS;
      // The ending promo's turn is over 2 s before its end, so the combo is up.
      const start = END - 2_000 - beat;
      expect(slideAt(slides, END - 1, start)).toMatchObject({ slide: { promo: { id: 'combo' } }, endsAt: END + beat - 2_000 });
      expect(slideAt(slides, END + 1_000, start)).toMatchObject({ slide: { promo: { id: 'combo' } }, elapsedMs: 3_000, endsAt: END + beat - 2_000 });
    });

    it('never plays either of two promos that end moments apart past its own end', () => {
      const soon = { ...second, id: 'soon', endsAt: END + 4_000 };
      const slides = sideLoop({ ...DEMO_RESTAURANT, promos: [ending, soon, another], ads: [] });
      for (let offset = 0; offset < loopLength(slides); offset += 250) {
        for (let now = END - 20_000; now < END + 30_000; now += 250) {
          const { slide } = slideAt(slides, now, offset);
          expect(slide.kind === 'promo' && (slide.promo.endsAt ?? Infinity) > now).toBe(true);
        }
      }
    });

    it('is up to its very end when it is the only one, however late its last turn begins', () => {
      const slides = sideLoop({ ...DEMO_RESTAURANT, promos: [ending], ads: [] });
      expect(slideAt(slides, END - 1, END - 500)).toMatchObject({ slide: { promo: { id: 'ending' } }, endsAt: END });
    });
  });

  it('keep a loop with nothing left playing as it was rather than go blank', () => {
    const slides = sideSlides([ending], []);
    expect(ids(liveSlides(slides, END))).toEqual(['ending']);
    expect(() => slideAt(slides, END)).not.toThrow();
  });
});

describe('mainSlides', () => {
  it('builds a playable loop for every layout', () => {
    for (const layout of LAYOUT_IDS) {
      expect(mainSlides(layout, DEMO_RESTAURANT).length, layout).toBeGreaterThan(0);
    }
  });

  it('follows each full board pass with one promo or ad takeover', () => {
    const slides = mainSlides('board', DEMO_RESTAURANT);
    expect(slides[0]).toMatchObject({ kind: 'menu', durationMs: MENU_SLIDE_MS });
    expect(slides[1].kind).toBe('promo');
    expect(slides.filter((slide) => slide.kind === 'menu')).toHaveLength(slides.length / 2);
  });

  it('plays the playbook’s timing unless the screen sets its own', () => {
    expect(DEFAULT_TIMING).toEqual({ menuSeconds: 18, promoSeconds: 7 });
    const calm = { menuSeconds: 30, promoSeconds: 10 };
    const pages = mainSlides('ticker', DEMO_RESTAURANT, BILINGUAL_ROW_WEIGHT, calm);
    expect(pages.map((slide) => slide.durationMs)).toEqual([30_000, ...Array(pages.length - 1).fill(20_000)]);
    expect(sideLoop(DEMO_RESTAURANT, calm).every((slide) => slide.durationMs === 10_000)).toBe(true);
    expect(mainSlides('spotlight', DEMO_RESTAURANT, 1, calm)[0].durationMs).toBe(15_000);
    expect(mainSlides('ticker', DEMO_RESTAURANT, BILINGUAL_ROW_WEIGHT)[1].durationMs).toBe(12_000);
  });

  it('keeps the ticker layout calm: menu pages only', () => {
    expect(mainSlides('ticker', DEMO_RESTAURANT).every((slide) => slide.kind === 'menu')).toBe(true);
  });

  it('spotlights featured items that are in stock, never the sold-out ones', () => {
    const slides = spotlightSlides(DEMO_RESTAURANT.categories);
    const items = slides.map((slide) => (slide.kind === 'spotlight' ? slide.item : null));
    expect(items.every((item) => item && !item.soldOut && item.badges?.length)).toBe(true);
    expect(slides.every((slide) => slide.kind === 'spotlight' && slide.pairs.length === 3)).toBe(true);
  });

  it('falls back to the first items when nothing is featured', () => {
    expect(spotlightSlides([category('plain', 5)])).toHaveLength(3);
  });

  it('leads with today’s special, then the featured dishes as before, never twice', () => {
    const heroes = (slides: readonly Slide[]) => slides.map((slide) => (slide.kind === 'spotlight' ? slide.item.id : null));
    const usual = heroes(spotlightSlides(DEMO_RESTAURANT.categories));
    expect(heroes(spotlightSlides(DEMO_RESTAURANT.categories, DEFAULT_TIMING, 'adrak-chai'))).toEqual(['adrak-chai', ...usual]);
    expect(heroes(spotlightSlides(DEMO_RESTAURANT.categories, DEFAULT_TIMING, 'masala-chai'))).toEqual(['masala-chai', ...usual.filter((id) => id !== 'masala-chai')]);
    expect(heroes(mainSlides('spotlight', { ...DEMO_RESTAURANT, specialId: 'adrak-chai' }))[0]).toBe('adrak-chai');
  });

  it('leads with the special when nothing is featured, and keeps the usual three after it', () => {
    const ids = spotlightSlides([category('plain', 5)], DEFAULT_TIMING, 'plain-4').map((slide) => (slide.kind === 'spotlight' ? slide.item.id : null));
    expect(ids).toEqual(['plain-4', 'plain-0', 'plain-1', 'plain-2']);
  });

  it('skips a special that is sold out', () => {
    const [chai] = DEMO_RESTAURANT.categories;
    const soldOut = [{ ...chai, items: chai.items.map((item) => (item.id === 'adrak-chai' ? { ...item, soldOut: true } : item)) }];
    const first = spotlightSlides(soldOut, DEFAULT_TIMING, 'adrak-chai')[0];
    expect(first.kind === 'spotlight' && first.item.id).not.toBe('adrak-chai');
  });
});

describe('slideAt', () => {
  const slides: readonly Slide[] = [
    { kind: 'menu', page: 0, pages: 1, durationMs: 1000 },
    { kind: 'promo', promo: DEMO_RESTAURANT.promos[0], durationMs: 500 },
  ];

  it('finds the slide for a wall-clock time and when it ends', () => {
    expect(slideAt(slides, 0)).toMatchObject({ index: 0, elapsedMs: 0, endsAt: 1000 });
    expect(slideAt(slides, 1200)).toMatchObject({ index: 1, elapsedMs: 200, endsAt: 1500 });
    expect(slideAt(slides, 1500)).toMatchObject({ index: 0, elapsedMs: 0, endsAt: 2500 });
  });

  it('gives two screens the same slide at the same moment', () => {
    const now = 1_760_000_000_123;
    expect(slideAt(slides, now)).toEqual(slideAt(slides, now));
  });

  it('handles times before 1970 without a negative position', () => {
    expect(slideAt(slides, -100).index).toBe(1);
  });

  it('refuses an empty loop', () => {
    expect(() => slideAt([], 0)).toThrow(/at least one slide/);
  });

  it('counts a loop from its start, and still gives when a slide ends by the wall clock', () => {
    expect(slideAt(slides, 1000, 1000)).toMatchObject({ index: 0, elapsedMs: 0, endsAt: 2000 });
    expect(slideAt(slides, 2200, 1000)).toMatchObject({ index: 1, elapsedMs: 200, endsAt: 2500 });
    expect(slideAt(slides, 900, 1000)).toMatchObject({ index: 1, elapsedMs: 400, endsAt: 1000 });
  });

  it('adds up the loop length', () => {
    expect(loopLength(slides)).toBe(1500);
    expect(loopLength(sideSlides(DEMO_RESTAURANT.promos, DEMO_RESTAURANT.ads))).toBe(8 * PROMO_SLIDE_MS);
  });
});

describe('the side zone’s clock with today’s special (MT-25)', () => {
  /** A moment in the evening, 2026-11-15, as the server's clock gives it. */
  const SET_AT = 1_763_215_000_000;
  const special = { ...DEMO_RESTAURANT.promos[0], id: 'special-adrak-chai', label: 'Today’s special' };
  const withSpecial = (setAt: number, base: Restaurant = DEMO_RESTAURANT): Restaurant => ({ ...base, promos: [special, ...base.promos], specialId: 'adrak-chai', specialSetAt: setAt });
  const side = (restaurant: Restaurant, nowMs: number, timing = DEFAULT_TIMING) => slideAt(sideLoop(restaurant, timing), nowMs, sideLoopStart(restaurant, timing));
  const shows = (restaurant: Restaurant, nowMs: number, timing = DEFAULT_TIMING) => slideLabel(side(restaurant, nowMs, timing).slide);
  /** Moments across one whole slide, a quarter second apart. */
  const across = (beat: number) => Array.from({ length: beat / 250 }, (_, index) => index * 250);

  it('counts from the clock’s zero with no special set, as before', () => {
    expect(sideLoopStart(DEMO_RESTAURANT)).toBe(0);
    expect(sideLoopStart({ ...DEMO_RESTAURANT, specialId: 'adrak-chai' })).toBe(0);
  });

  it('brings the special up from the start of a side slide, after the lead and within one more slide, for every slide length', () => {
    for (const promoSeconds of TIMING_CHOICES.promoSeconds) {
      const timing = { ...DEFAULT_TIMING, promoSeconds };
      const beat = promoSeconds * 1000;
      for (const offset of across(beat)) {
        const restaurant = withSpecial(SET_AT + offset);
        const start = sideLoopStart(restaurant, timing);
        expect(start - (SET_AT + offset)).toBeGreaterThanOrEqual(SPECIAL_LEAD_MS);
        expect(start - (SET_AT + offset)).toBeLessThan(SPECIAL_LEAD_MS + beat);
        expect(side(restaurant, start, timing)).toMatchObject({ index: 0, elapsedMs: 0, endsAt: start + beat });
        expect(shows(restaurant, start, timing)).toBe('promo:special-adrak-chai');
      }
    }
  });

  it('plays the special within 10 seconds of being set with the usual 7-second slides (QA measured 26.7 s on the clock’s zero)', () => {
    for (const offset of across(PROMO_SLIDE_MS)) {
      const restaurant = withSpecial(SET_AT + offset);
      expect(sideLoopStart(restaurant) - (SET_AT + offset)).toBeLessThan(10_000);
    }
  });

  it('plays the special first again after each full pass of the side zone', () => {
    const restaurant = withSpecial(SET_AT);
    const start = sideLoopStart(restaurant);
    expect(shows(restaurant, start + loopLength(sideLoop(restaurant)))).toBe('promo:special-adrak-chai');
    expect(shows(restaurant, start + PROMO_SLIDE_MS)).toBe(slideLabel(sideLoop(DEMO_RESTAURANT)[0]));
  });

  it('keeps the side zone on the same beat, so setting a special never cuts a slide short', () => {
    for (const offset of across(PROMO_SLIDE_MS)) {
      for (const now of [SET_AT, SET_AT + 4_321, SET_AT + 61_000]) {
        expect(side(withSpecial(SET_AT + offset), now).endsAt % PROMO_SLIDE_MS).toBe(0);
        expect(side(DEMO_RESTAURANT, now).endsAt % PROMO_SLIDE_MS).toBe(0);
      }
    }
  });

  it('gives every TV on the link the same side slide at the same moment', () => {
    const restaurant = withSpecial(SET_AT + 1_234);
    expect(side(restaurant, SET_AT + 9_876)).toEqual(side(structuredClone(restaurant), SET_AT + 9_876));
  });

  it('stays put when anything but the special changes', () => {
    const restaurant = withSpecial(SET_AT);
    const repriced = { ...restaurant, promos: restaurant.promos.map((promo) => ({ ...promo, price: 99 })), categories: restaurant.categories.slice(1) };
    expect(sideLoopStart(repriced)).toBe(sideLoopStart(restaurant));
  });

  describe('the first showing on a TV that has just heard of it', () => {
    const cases = TIMING_CHOICES.promoSeconds.flatMap((promoSeconds) => across(promoSeconds * 1000).map((offset) => ({ timing: { ...DEFAULT_TIMING, promoSeconds }, beat: promoSeconds * 1000, restaurant: withSpecial(SET_AT + offset), setAt: SET_AT + offset })));

    it('starts at once, lasts a promo’s length at least, and ends as a slide of the loop that isn’t the special starts', () => {
      for (const { timing, beat, restaurant, setAt } of cases) {
        for (const heardMs of [0, 400, 2_100, 5_000, 10_000, 39_600, 62_000]) {
          const { from, until } = specialShowing(restaurant, setAt + heardMs, timing);
          expect(from).toBe(setAt + heardMs);
          expect(until - from).toBeGreaterThanOrEqual(beat);
          expect(until - from).toBeLessThan(3 * beat);
          expect(side(restaurant, until, timing).elapsedMs).toBe(0);
          expect(shows(restaurant, until, timing)).not.toBe('promo:special-adrak-chai');
        }
      }
    });

    it('ends at the same moment on every TV that hears within the lead', () => {
      for (const { timing, restaurant, setAt } of cases) {
        const ends = [0, 400, 1_300, 2_100, SPECIAL_LEAD_MS].map((heardMs) => specialShowing(restaurant, setAt + heardMs, timing).until);
        expect(new Set(ends).size).toBe(1);
      }
    });

    it('ends when the loop has nothing but the special', () => {
      const alone = withSpecial(SET_AT, { ...DEMO_RESTAURANT, promos: [], ads: [] });
      const { from, until } = specialShowing(alone, SET_AT);
      expect(until - from).toBeLessThan(3 * PROMO_SLIDE_MS);
    });
  });

  it('leaves Full board, Ticker and Spotlight on the clock’s zero', () => {
    for (const layout of ['board', 'ticker', 'spotlight'] as const) {
      expect(mainSlides(layout, withSpecial(SET_AT))).toEqual(mainSlides(layout, { ...withSpecial(SET_AT), specialSetAt: undefined }));
    }
  });
});

describe('slideLabel', () => {
  it('names each kind of slide for the heartbeat', () => {
    const [menu, promo] = mainSlides('board', DEMO_RESTAURANT);
    expect(slideLabel(menu)).toBe('menu:0');
    expect(slideLabel(promo)).toBe('promo:combo');
    expect(slideLabel(spotlightSlides(DEMO_RESTAURANT.categories)[0])).toBe('spotlight:masala-chai');
    expect(slideLabel(sideSlides(DEMO_RESTAURANT.promos, DEMO_RESTAURANT.ads)[2])).toBe('ad:gym');
  });
});

describe('formatRupees', () => {
  it('uses Indian grouping and drops decimals for whole rupees', () => {
    expect(formatRupees(120)).toBe('120');
    expect(formatRupees(125000)).toBe('1,25,000');
    expect(formatRupees(49.5)).toBe('49.5');
  });
});

describe('a restaurant with nothing to promote yet', () => {
  const bare = { name: 'Chai Point', tagline: 'Fresh chai all day', categories: [category('chai', 3)], promos: [], ads: [], ticker: [] };

  it('plays the menu alone on the full board', () => {
    expect(mainSlides('board', bare).every((slide) => slide.kind === 'menu')).toBe(true);
  });

  it('shows a welcome card in the side zone instead of nothing', () => {
    const [welcome] = sideLoop(bare);
    expect(welcome).toMatchObject({ kind: 'promo', promo: { headline: 'Chai Point', line: 'Fresh chai all day' } });
    expect(sideLoop(DEMO_RESTAURANT)).toEqual(sideSlides(DEMO_RESTAURANT.promos, DEMO_RESTAURANT.ads));
  });

  it('falls back to the menu on Spotlight when every dish is sold out', () => {
    const soldOut = { ...bare, categories: [{ ...bare.categories[0], items: bare.categories[0].items.map((item) => ({ ...item, soldOut: true })) }] };
    expect(mainSlides('spotlight', soldOut)[0].kind).toBe('menu');
  });

  it('still finds spotlight pairs when every dish shares a plate', () => {
    const [first] = spotlightSlides(bare.categories);
    expect(first.kind === 'spotlight' ? first.pairs.length : 0).toBe(2);
  });
});

describe('items with sizes', () => {
  it('take more room on a page, so stacked half and full prices never overflow', () => {
    const plain = { id: 'a', name: 'Chai', price: 20, diet: 'veg' as const, emoji: '☕' };
    const sized = { ...plain, id: 'b', sizes: [{ label: 'Half', price: 70 }, { label: 'Full', price: 120 }] };
    expect(itemRows(plain)).toBe(1);
    expect(itemRows(sized)).toBeCloseTo(1.88);
    expect(itemRows(sized, BILINGUAL_ROW_WEIGHT)).toBeCloseTo(BILINGUAL_ROW_WEIGHT);
    expect(itemRows(plain, BILINGUAL_ROW_WEIGHT)).toBe(BILINGUAL_ROW_WEIGHT);
    const page = [{ id: 'c', name: 'Rolls', items: [sized, sized] }];
    expect(busiestColumn(page, 1)).toBeCloseTo(2 * 1.88 + HEADING_ROWS);
  });
});

describe('calories and allergens on the TV (MT-29)', () => {
  const plain = { id: 'a', name: 'Chai', price: 20, diet: 'veg' as const, emoji: '☕' };

  it('give a dish with calories or allergens its line under the name, on top of a Hindi line', () => {
    expect(itemRows({ ...plain, kcal: 120 })).toBe(1 + FSSAI_LINE_ROWS);
    expect(itemRows({ ...plain, allergens: ['milk'] })).toBe(1 + FSSAI_LINE_ROWS);
    expect(itemRows({ ...plain, kcal: 120 }, BILINGUAL_ROW_WEIGHT)).toBeCloseTo(BILINGUAL_ROW_WEIGHT + FSSAI_LINE_ROWS);
    expect(itemRows(plain)).toBe(1);
  });

  it('go under stacked sizes too, so a long name keeps its second line beside the prices', () => {
    const sized = { ...plain, kcal: 300, sizes: [{ label: 'Half', price: 70 }, { label: 'Full', price: 120 }, { label: 'Family', price: 200 }] };
    expect(itemRows(sized)).toBeCloseTo(itemRows({ ...plain, sizes: sized.sizes }) + FSSAI_LINE_ROWS);
  });

  it('take the footer band out of the menu zone, more on Portrait where the reference line wraps', () => {
    expect(menuFrame('split')).toBe(MENU_FRAMES.split);
    expect(menuFrame('split', true)).toEqual({ ...MENU_FRAMES.split, rows: MENU_FRAMES.split.rows - FSSAI_FOOTER_ROWS.landscape });
    expect(menuFrame('portrait', true).rows).toBe(MENU_FRAMES.portrait.rows - FSSAI_FOOTER_ROWS.portrait);
  });

  it('count pages with the line and the band, so turning them on may add a page but never drops a dish', () => {
    const labelled = { ...DEMO_RESTAURANT, fssai: true, categories: DEMO_RESTAURANT.categories.map((category) => ({ ...category, items: category.items.map((item) => ({ ...item, kcal: 250, allergens: ['milk' as const] })) })) };
    const before = mainSlides('board', { ...DEMO_RESTAURANT, promos: [], ads: [] }).length;
    const after = mainSlides('board', { ...labelled, promos: [], ads: [] }).length;
    expect(after).toBeGreaterThanOrEqual(before);
    const pages = paginateMenu(labelled.categories, menuFrame('board', true), 1);
    expect(pages.flatMap((page) => page.flatMap((category) => category.items)).length).toBe(DEMO_RESTAURANT.categories.flatMap((category) => category.items).length);
    expect(pages.every((page) => busiestColumn(page, menuFrame('board', true).columns) <= menuFrame('board', true).rows || page.length === 1)).toBe(true);
  });
});

describe('ready numbers take rows from the menu, never a dish (MT-40)', () => {
  const dishes = Array.from({ length: 60 }, (_, index) => ({ id: `dish-${index}`, name: `Dish ${index}`, price: 40 + index, diet: 'veg' as const, emoji: '' }));
  const categories = Array.from({ length: 6 }, (_, index) => ({ id: `cat-${index}`, name: `Category ${index}`, items: dishes.slice(index * 10, index * 10 + 10) }));

  it.each(LAYOUT_IDS)('%s: every one of 60 dishes keeps a page, in one language or two, with calories on', (layout) => {
    for (const fssai of [false, true]) {
      const frame = menuFrame(layout, fssai, true);
      expect(frame.rows).toBeLessThan(menuFrame(layout, fssai).rows);
      for (const rowWeight of [1, BILINGUAL_ROW_WEIGHT]) {
        const pages = paginateMenu(categories, frame, rowWeight);
        expect(pages.flat().flatMap((category) => category.items.map(({ id }) => id))).toEqual(dishes.map(({ id }) => id));
      }
    }
  });
});
