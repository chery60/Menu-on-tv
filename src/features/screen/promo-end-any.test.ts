import { describe, expect, it } from 'vitest';
import { MIN_SHOWN_MS, mainSlides, sideLoop, slideAt, slideLabel, TIMING_CHOICES, type Slide } from './loop';
import { LAYOUT_IDS, type MenuCategory, type Promo } from './types';

/**
 * A promo leaves at its end, whatever else is on and whenever that is (MT-26): each end of one, two or
 * three promos, on every layout and timing. Nothing flashes by when one of them ends. (Two promos that end in the
 * same minute on Full board can: in about 2 minutes of every 100, one of them shows for its last 1 to 2 seconds.)
 */
const MENU: readonly MenuCategory[] = [{ id: 'a', name: 'Mains', items: Array.from({ length: 40 }, (_, i) => ({ id: `d${i}`, name: `Dish ${i}`, price: 100, diet: 'veg', emoji: 'x' })) }];
const MINUTE = 60_000;
const BASE = Date.parse('2027-01-01T15:00:00+05:30');
const promo = (id: string, endsAt?: number): Promo => ({ id, kind: 'combo', label: 'Combo', headline: id, line: '', price: 45, emoji: 'x', ...(endsAt === undefined ? {} : { endsAt }) });

const SIDE_ZONE: ReadonlySet<string> = new Set(['split', 'lbar', 'portrait']);
let seed = 7;
const random = (): number => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
const pick = <T,>(from: readonly T[]): T => from[Math.floor(random() * from.length)];

const endOf = (slide: Slide): number => (slide.kind === 'promo' ? (slide.promo.endsAt ?? Infinity) : Infinity);

function loopsFor(layout: (typeof LAYOUT_IDS)[number], promos: readonly Promo[]): readonly (readonly Slide[])[] {
  const timing = { menuSeconds: pick(TIMING_CHOICES.menuSeconds), promoSeconds: pick(TIMING_CHOICES.promoSeconds) };
  const restaurant = { name: 'Chai Point', tagline: '', categories: MENU, promos, ads: [], ticker: [] };
  return [mainSlides(layout, restaurant, 1, timing), ...(SIDE_ZONE.has(layout) ? [sideLoop(restaurant, timing)] : [])].filter((loop) => loop.length > 0);
}

describe('a promo that ends (MT-26, checks 6 and 7)', () => {
  it.each(LAYOUT_IDS)('on %s is never up past its end, and no slide flashes by', (layout) => {
    const late: string[] = [];
    const flashes: string[] = [];
    for (let run = 0; run < 400; run += 1) {
      // Owners pick ends to the minute, on any minute of the day.
      const start = BASE + Math.floor(random() * 600) * MINUTE;
      const ends = Array.from({ length: 1 + Math.floor(random() * 3) }, () => start + Math.floor(random() * 3) * MINUTE);
      const promos = [...ends.map((end, i) => promo(`ends${i}`, end)), ...(random() < 0.5 ? [promo('stays')] : [])];
      for (const slides of loopsFor(layout, promos)) {
        let up = '';
        let since = 0;
        for (let now = start - MINUTE; now < start + 4 * MINUTE; now += 250) {
          const { slide } = slideAt(slides, now);
          if (endOf(slide) <= now) late.push(`run ${run}: ${slideLabel(slide)} up ${now - endOf(slide)} ms past its end`);
          const label = slideLabel(slide);
          if (label === up) continue;
          if (ends.length === 1 && since > start - MINUTE && now - since < MIN_SHOWN_MS) flashes.push(`run ${run}: ${up} for ${now - since} ms`);
          [up, since] = [label, now];
        }
      }
    }
    expect({ late: late.slice(0, 5), flashes: flashes.slice(0, 5) }).toEqual({ late: [], flashes: [] });
  }, 60_000);
});
