import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MENU_LIMITS } from '@/features/menu/schema';
import { PromoCard } from './components/parts';
import { ScreenStage } from './components/screen-stage';
import type { MenuItem, Promo } from './types';

/**
 * A dish with half and full prices on Spotlight. Side by side at the single price's size, the second price ran off the
 * TV and "Full ₹320" read as "Full ₹3". These read screen.css, since jsdom can't measure; widths are in cqmin.
 */
const css = readFileSync('src/features/screen/screen.css', 'utf8');

/** One property of a rule, by its exact selector. */
function rule(selector: string, property: string): string {
  const body = css.split(`\n${selector} {`)[1]?.split('}')[0] ?? '';
  return body.match(new RegExp(`(?:^|[\\s;])${property}:\\s*([^;]+);`))?.[1] ?? '';
}
const cqmin = (value: string): number => Number(value.match(/([\d.]+)cqmin$/)?.[1]);

const SIZES = '.scr-spotlight-price.scr-sizes';
/** The copy column: a 16:9 TV less its 5% margins and the gap, 1.05 parts of 2.05. */
const COPY_WIDTH = ((1600 / 9) * 0.9 - 4) * (1.05 / 2.05);
/** Letters of the price face and the size name's face, in em, as measured on a 1080p TV, a little wide. */
const PRICE_LETTER = 0.56;
const LABEL_LETTER = 0.62;

describe('sizes on Spotlight', () => {
  it('wraps to a second row before any price leaves the TV', () => {
    expect(rule(SIZES, 'flex-wrap')).toBe('wrap');
  });

  it('puts each size’s name over its price, so the two are never read apart', () => {
    expect(rule('.scr-spotlight-price .scr-size', 'flex-direction')).toBe('column');
  });

  it('fits half, full and family on one row, and the longest size name and price on a row of their own', () => {
    const price = (text: string) => text.length * PRICE_LETTER * cqmin(rule(SIZES, 'font-size'));
    const label = (letters: number) => letters * LABEL_LETTER * cqmin(rule('.scr-spotlight-price .scr-size-label', 'font-size'));
    const gap = cqmin(rule(SIZES, 'gap'));
    expect(['₹180', '₹320', '₹640'].reduce((sum, text) => sum + price(text), 0) + 2 * gap).toBeLessThan(COPY_WIDTH);
    expect(Math.max(label(MENU_LIMITS.sizeLabel), price('₹1,00,000'))).toBeLessThan(COPY_WIDTH);
  });
});

const chai: MenuItem = { id: 'chai', name: 'Masala chai', price: 180, diet: 'veg', emoji: '☕' };
const bun: MenuItem = { id: 'bun', name: 'Bun maska', price: 40, diet: 'veg', emoji: '🥐' };
const size = (label: string, price: number) => ({ label, price });
const html = (items: readonly MenuItem[], language: 'en' | 'en-hi' = 'en'): string =>
  renderToStaticMarkup(createElement(ScreenStage, { restaurant: { name: 'Chai Point', tagline: '', categories: [{ id: 'c', name: 'Chai', items }], promos: [], ads: [], ticker: [] }, layout: 'spotlight', theme: 'paper', language }));

describe('a full Spotlight slide', () => {
  it('sets three sizes smaller under a long name only when they are too wide for one row', () => {
    const wide = (sizes: MenuItem['sizes']) => html([{ ...chai, sizes }]).includes('is-wide');
    expect(wide([size('Half', 180), size('Full', 320)])).toBe(false);
    expect(wide([size('Half', 180), size('Full', 320), size('Family', 1640)])).toBe(false);
    expect(wide([size('For two to share', 20480), size('For three people', 22640), size('For a big family', 26480)])).toBe(true);
    expect(wide(undefined)).toBe(false);
    expect(cqmin(rule('.is-long ~ .scr-spotlight-price.is-wide', 'font-size'))).toBeLessThan(cqmin(rule(SIZES, 'font-size')));
  });

  it('steps two long names down, never the price, up to the longest name a menu takes', () => {
    const long = (letters: number) => html([{ ...chai, name: 'a'.repeat(letters), nameHi: 'च'.repeat(letters) }], 'en-hi');
    expect(long(24)).not.toContain('is-long');
    expect(long(46)).toContain('scr-spotlight-hi is-long is-longer"');
    expect(long(MENU_LIMITS.name)).toContain('scr-spotlight-name is-long is-longer is-longest"');
    const name = (step: string, slide: string) => cqmin(rule(`${slide}.scr-spotlight-name.${step}:has(+ .scr-spotlight-hi)`, 'font-size'));
    const calories = '.scr-spotlight:has(> .scr-facts-footer) ';
    const full = `.has-ready ${calories}`;
    expect(name('is-longest', calories)).toBeLessThan(8.8);
    expect(name('is-longer', full)).toBeLessThan(8.8);
    expect(name('is-longest', full)).toBeLessThan(name('is-longer', full));
  });

  it('keeps “Goes well with” inside the first dish’s row, so the title never stands over nothing', () => {
    expect(html([chai, bun])).toMatch(/<ul class="scr-pairs"><li><p class="scr-pairs-title">Goes well with<\/p>/);
    expect(html([chai])).not.toContain('Goes well with');
  });
});

describe('one price of a dish with sizes says which size it is (MT-26)', () => {
  const special: Promo = { id: 's', kind: 'special', label: 'Today’s special', headline: 'Masala chai', headlineHi: 'मसाला चाय', line: 'Fresh ginger', price: 180, emoji: '☕' };
  const card = (promo: Promo, variant: 'takeover' | 'side' | 'hero', bilingual = false) => renderToStaticMarkup(createElement(PromoCard, { promo, variant, bilingual }));
  const named = /<span class="scr-size-label">([^<]+)<\/span><span class="scr-price/;

  it.each(['takeover', 'side', 'hero'] as const)('on a %s promo, before the price, once in either language setting', (variant) => {
    for (const bilingual of [false, true]) {
      const html = card({ ...special, size: 'Half' }, variant, bilingual);
      expect(html.match(named)?.[1]).toBe('Half');
      expect(html.match(/>Half</g)).toHaveLength(1);
    }
    expect(card({ ...special, kind: 'happy-hour', price: 250, wasPrice: 320, size: 'Full' }, variant)).toMatch(/Full<\/span>.*₹320.*250/);
  });

  it('leaves a promo with no size exactly as it was', () => {
    expect(card(special, 'side')).toContain('<p class="scr-promo-line">Fresh ginger</p><span class="scr-price scr-promo-price">');
  });

  it('beside a dish that goes well with the big one, and never beside a dish with one price', () => {
    const roll: MenuItem = { id: 'roll', name: 'Paneer roll', price: 120, sizes: [size('Half', 120), size('Full', 200)], diet: 'veg', emoji: '🌯' };
    expect(html([chai, roll]).match(named)?.[1]).toBe('Half');
    expect(html([chai, bun])).not.toContain('scr-size-label');
  });
});
