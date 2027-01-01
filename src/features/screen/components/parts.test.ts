import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { MenuCategory, MenuItem, Promo } from '../types';
import { MenuColumns, PromoCard } from './parts';

const dish = (name: string, extra: Partial<MenuItem> = {}): MenuItem => ({ id: name, name, price: 60, diet: 'veg', emoji: '🍽️', ...extra });
const halfFull = { sizes: [{ label: 'Half', price: 60 }, { label: 'Full', price: 110 }] } as const;

function labelOf(item: MenuItem, bilingual = false): string {
  const categories: MenuCategory[] = [{ id: 'c', name: 'Snacks', items: [item] }];
  const html = renderToStaticMarkup(createElement(MenuColumns, { categories, frame: { columns: 2, rows: 12 }, bilingual }));
  return /<span class="(scr-row-label[^"]*)"/.exec(html)?.[1] ?? '';
}

describe('a dish that sells out', () => {
  it('keeps its prices in place under "Sold out", so its row keeps its height', () => {
    const draw = (item: MenuItem): string => renderToStaticMarkup(createElement(MenuColumns, { categories: [{ id: 'c', name: 'Snacks', items: [item] }], frame: { columns: 2, rows: 12 }, bilingual: false }));
    expect(draw(dish('Samosa', { soldOut: true }))).toMatch(/<span class="scr-slot"><span class="scr-price ">.*<span class="scr-sold-out">Sold out<\/span><\/span>/);
    expect(draw(dish('Chole', { ...halfFull, soldOut: true })).match(/class="scr-size"/g)).toHaveLength(2);
    expect(draw(dish('Samosa', { soldOut: true, badges: ['new'] }))).not.toContain('scr-badge');
    expect(draw(dish('Samosa'))).not.toContain('scr-slot');
  });

  // The row's height comes from these classes alone (screen.css), so the same classes are the same height. Every kind of row, as one missed case came back twice.
  it('keeps the height it was given, whatever is on the row', () => {
    const names = [['Idli', 'इडली'], ['Butter chicken', 'बटर चिकन'], ['Cold coffee with ice cream', 'आइसक्रीम के साथ कोल्ड कॉफ़ी'], ['Paneer tikka kathi roll with mint chutney', 'पुदीने की चटनी के साथ पनीर टिक्का काठी रोल'], ['आइसक्रीम के साथ कोल्ड कॉफ़ी और चॉकलेट', '']] as const;
    const badges = [undefined, 'bestseller', 'new', 'chef', 'spicy', 'jain'] as const;
    const prices: readonly Partial<MenuItem>[] = [{ price: 20 }, { price: 1250 }, { unpriced: true }, halfFull];
    const facts: readonly Partial<MenuItem>[] = [{}, { kcal: 1240, serving: '1 plate, 2 rotis', allergens: ['gluten', 'milk', 'egg', 'fish', 'soy'] }];
    const rows = (items: readonly MenuItem[], room: number, bilingual: boolean) =>
      renderToStaticMarkup(createElement(MenuColumns, { categories: [{ id: 'c', name: 'Snacks', items }], frame: { columns: 1, rows: room }, bilingual, rowWeight: bilingual ? 1.9 : 1 })).split('<li ').slice(1);
    const held = (row: string) => [row.match(/has-(?:facts-\d|two-lines|badge-line|hindi|two-hindi)/g), row.match(/class="scr-size"/g)?.length];
    for (const [name, nameHi] of names) {
      const items = badges.flatMap((badge) => prices.flatMap((price) => facts.map((fact) => dish(name, { nameHi: nameHi || undefined, ...price, ...fact, ...(badge ? { badges: [badge] } : {}) }))));
      for (const bilingual of [false, true]) {
        for (const room of [40, 62, 400]) {
          const before = rows(items, room, bilingual);
          rows(items.map((item) => ({ ...item, soldOut: true })), room, bilingual).forEach((row, i) => {
            expect(held(row), before[i]).toEqual(held(before[i]));
            // A second line only where the row has the height for one.
            if (row.includes('scr-row-label is-long is-wrap') || row.includes('scr-row-label is-wrap')) expect(row).toMatch(/has-two-lines|has-badge-line/);
          });
        }
      }
    }
  });
});

describe('dish names on the TV', () => {
  it('sets a name too wide for its row in the narrow face, as DESIGN.md says', () => {
    expect(labelOf(dish('Cold coffee with vanilla ice cream'))).toContain('is-long');
    expect(labelOf(dish('Masala chai'))).not.toContain('is-long');
  });

  it('lets a dish with half and full prices use two lines, since its stacked prices already take two', () => {
    expect(labelOf(dish('Chicken dum biryani with raita', halfFull))).toContain('is-wrap');
    expect(labelOf(dish('Tandoori chicken', halfFull))).not.toContain('is-wrap');
  });

  it('gives a long name its second line with a badge or a Hindi line too, where the page has room', () => {
    expect(labelOf(dish('Paneer tikka sandwich with chutney', { ...halfFull, badges: ['bestseller'] }))).toContain('is-wrap');
    expect(labelOf(dish('Paneer tikka sandwich with chutney', { nameHi: 'पनीर टिक्का सैंडविच' }), true)).toContain('is-wrap');
  });
});

describe('Hindi on promo slides (MT-28)', () => {
  const special: Promo = { id: 's', kind: 'special', label: 'Today’s special', headline: 'Mango lassi', headlineHi: 'आम लस्सी', line: 'Coolers', price: 90, emoji: '🥭' };
  const render = (bilingual: boolean) => renderToStaticMarkup(createElement(PromoCard, { promo: special, variant: 'side', bilingual }));

  it('shows the Hindi name under the headline when both names are on', () => {
    const html = render(true);
    expect(html).toContain('<p class="scr-promo-hi" lang="hi">आम लस्सी</p>');
    expect(html).toContain('has-hi');
  });

  it('keeps an English-only screen in English', () => {
    expect(render(false)).not.toContain('आम लस्सी');
  });
});

describe('promo slides on the TV (MT-26)', () => {
  const promo = (extra: Partial<Promo>): Promo => ({ id: 'p', kind: 'combo', label: 'Combo', headline: 'Chai + samosa', line: 'The 4 pm classic', price: 59, wasPrice: 70, emoji: '🥟', ...extra });
  const card = (item: Promo, qrSvg?: string) => renderToStaticMarkup(createElement(PromoCard, { promo: item, qrSvg, variant: 'side' }));

  it('says a featured dish’s category once, not as a label and again as its line', () => {
    const html = card(promo({ kind: 'special', label: 'Chai & Coffee', line: 'Chai & Coffee', wasPrice: undefined }));
    expect(html.match(/Chai &amp; Coffee/g)).toHaveLength(1);
    expect(html).not.toContain('scr-promo-label');
  });

  it('keeps a real label, and the struck-through menu price on a deal', () => {
    const html = card(promo({}));
    expect(html).toContain('scr-promo-label');
    expect(html).toContain('was ₹70');
  });

  it('tells guests how to use the QR', () => {
    expect(card(promo({ kind: 'scan', label: 'Scan me', qrUrl: 'https://example.com' }), '<svg></svg>')).toContain('Scan with your phone camera');
  });

  it('keeps the Hindi name under the headline on every look, with its label rule and QR hint', () => {
    const kinds: Promo['kind'][] = ['combo', 'happy-hour', 'new', 'special', 'festival', 'scan'];
    for (const kind of kinds) {
      const html = renderToStaticMarkup(createElement(PromoCard, { promo: promo({ kind, headlineHi: 'चाय समोसा' }), qrSvg: kind === 'scan' ? '<svg></svg>' : undefined, variant: 'side', bilingual: true }));
      expect(html).toContain(`scr-kind-${kind}`);
      expect(html).toContain('<p class="scr-promo-hi" lang="hi">चाय समोसा</p>');
      if (kind === 'scan') expect(html).toContain('Scan with your phone camera');
    }
    const repeated = renderToStaticMarkup(createElement(PromoCard, { promo: promo({ kind: 'special', label: 'Snacks', line: 'Snacks', headlineHi: 'समोसा' }), variant: 'hero', bilingual: true }));
    expect(repeated).toContain('scr-promo-hi');
    expect(repeated).not.toContain('scr-promo-label');
  });

  it('steps a long pair of names down together, so the price stays on the card', () => {
    const card = (headline: string, headlineHi: string, bilingual = true): string => renderToStaticMarkup(createElement(PromoCard, { promo: promo({ kind: 'special', headline, headlineHi }), variant: 'hero', bilingual }));
    expect(card('Masala chai', 'मसाला चाय')).not.toContain('is-long-pair');
    expect(card('Masala dosa with sambar and chutney', 'मसाला डोसा')).toContain('is-long-pair-1"');
    expect(card('Biryani', 'दो लोगों के लिए रायते के साथ हैदराबादी सब्जी दम बिरयानी')).toContain('is-long-pair-2"');
    expect(card('Masala dosa with sambar and chutney', 'मसाला डोसा', false)).not.toContain('is-long-pair');
    for (const bilingual of [true, false]) expect([card('A'.repeat(60), 'चाय', bilingual), card('A'.repeat(61), 'चाय', bilingual)].map((html) => html.includes('is-longest'))).toEqual([false, true]);
  });
});

it('keeps both lines the page counted for a long Hindi name, so it stays as tall when "Sold out" makes it wrap', () => {
  const css = readFileSync('src/features/screen/screen.css', 'utf8');
  const rule = css.slice(css.indexOf('.scr-row .scr-hi.is-wrap,\n.scr[lang'));
  const em = (property: string) => Number(new RegExp(`${property}: ([\\d.]+)`).exec(rule)?.[1]);
  const [above, below] = /margin-block: -([\d.]+)em -([\d.]+)em/.exec(rule)!.slice(1).map(Number);
  const held = Number(/has-two-hindi \{\s*--hindi: ([\d.]+)em/.exec(css)?.[1]);
  // The row holds both lines open. The 0.2em above the letters comes from the rule for every Hindi name.
  expect(held).toBeCloseTo(2 * em('line-height') + 0.2 + em('padding-bottom') - above - below);
});

it('gives an English name no Hindi lines on the Hindi pass: two of them are taller than what its row holds, so the dishes below moved when it sold out', () => {
  const css = readFileSync('src/features/screen/screen.css', 'utf8');
  const forHindi = css.match(/^\.scr\[lang='hi'\] \.scr-row-label.*$/gm)!;
  expect(forHindi.length).toBeGreaterThan(0);
  for (const selector of forHindi) expect(selector).toContain(':not(.is-long)');
});
