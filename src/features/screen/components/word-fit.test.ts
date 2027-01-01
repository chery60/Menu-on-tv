// @vitest-environment jsdom
/** A headline's longest word stays on its card (MT-26): "Independence" on a Portrait TV lost its last letters. The widths here stand in for a browser's. */
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Promo } from '../types';
import { AdCard, PromoCard } from './parts';

const SIZE = 90;
const ROOM = 470;
/** A TV 1,080 pixels on its short side: the smallest a headline gets is 3.6% of that. */
const TV = 1080;
const SMALLEST = 38.88;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const size = (element: HTMLElement): number => parseFloat(element.style.fontSize) || SIZE;
const isHindi = (element: Element): boolean => element.getAttribute('lang') === 'hi';

/** Letters 0.6 of the text's size wide, three quarters of that when narrow; Hindi has no narrow width. */
function layOut(room = ROOM): void {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    const word = Math.max(...(this.textContent ?? '').split(' ').map((part) => part.length));
    return Math.ceil(word * 0.6 * size(this) * (this.classList.contains('is-narrow') && !isHindi(this) ? 0.75 : 1));
  });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return this.classList.contains('scr') ? TV : room;
  });
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(TV * 2);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 600, height: 600 } as DOMRect);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => ({ fontSize: `${size(element as HTMLElement)}px`, lineHeight: '30px', paddingTop: '0px', paddingBottom: '0px' }) as CSSStyleDeclaration);
}

const promo: Promo = { id: 'p', kind: 'festival', label: 'Festival', headline: 'Free chai', line: 'All day', emoji: '🎉' };
function names(over: Partial<Promo>, bilingual = false): readonly HTMLElement[] {
  const { container } = render(createElement('div', { className: 'scr' }, createElement(PromoCard, { promo: { ...promo, ...over }, variant: 'hero', bilingual })));
  return [...container.querySelectorAll<HTMLElement>('.scr-promo-headline, .scr-promo-hi')];
}

it('leaves a headline alone when its words fit', () => {
  layOut();
  const [headline] = names({ headline: 'Free chai' });
  expect(headline.style.fontSize).toBe('');
  expect(headline.classList.contains('is-narrow')).toBe(false);
});

it('goes narrow for a word that is a little too long, and keeps its size', () => {
  layOut();
  const [headline] = names({ headline: 'Breakfast time' });
  expect(headline.classList.contains('is-narrow')).toBe(true);
  expect(headline.style.fontSize).toBe('');
});

it('gets smaller until the longest word fits whole', () => {
  layOut();
  const [headline] = names({ headline: 'Independence Day' });
  expect(size(headline)).toBeLessThan(SIZE);
  expect(headline.offsetWidth).toBeLessThanOrEqual(ROOM);
  // No smaller than it has to be.
  expect(headline.offsetWidth).toBeGreaterThan(ROOM * 0.96);
});

it('keeps both names one size when either has a long word', () => {
  layOut();
  const [english, hindi] = names({ headline: 'Free chai', headlineHi: 'स्वतंत्रतादिवस' }, true);
  expect(hindi.offsetWidth).toBeLessThanOrEqual(ROOM);
  expect(english.style.fontSize).toBe(hindi.style.fontSize);
  expect(size(hindi)).toBeLessThan(SIZE);
});

it('stops getting smaller while it can still be read from the queue, and leaves the rest to a break', () => {
  layOut();
  const [headline] = names({ headline: 'Chocolatecheesecakemilkshakes' });
  expect(size(headline)).toBeCloseTo(SMALLEST);
});

it('is measured again for the next promo on the same card', async () => {
  layOut();
  const card = (headline: string) => createElement('div', { className: 'scr' }, createElement(PromoCard, { promo: { ...promo, headline }, variant: 'hero' }));
  const { container, rerender } = render(card('Independence Day'));
  rerender(card('Free chai'));
  await Promise.resolve();
  const headline = container.querySelector<HTMLElement>('.scr-promo-headline')!;
  expect(headline.style.fontSize).toBe('');
  expect(headline.classList.contains('is-narrow')).toBe(false);
});

it.each(['special', 'combo', 'happy-hour', 'new', 'festival', 'scan'] as const)('keeps the word whole on a %s promo, full screen, beside the menu and over it', (kind) => {
  layOut();
  for (const variant of ['takeover', 'side', 'hero'] as const) {
    const extra = kind === 'scan' ? { qrUrl: 'https://example.test' } : kind === 'festival' ? {} : { price: 180 };
    const { container } = render(createElement('div', { className: 'scr' }, createElement(PromoCard, { promo: { ...promo, kind, headline: 'Independence Day', ...extra }, variant, qrSvg: kind === 'scan' ? '<svg></svg>' : undefined })));
    expect(container.querySelector<HTMLElement>('.scr-promo-headline')!.offsetWidth, variant).toBeLessThanOrEqual(ROOM);
    cleanup();
  }
});

it('keeps the word whole on a local ad', () => {
  layOut();
  const ad = { id: 'a', advertiser: 'Sharma Sweets', headline: 'Independence Day', line: 'Open late', emoji: '🎉' };
  const { container } = render(createElement('div', { className: 'scr' }, createElement(AdCard, { ad, variant: 'hero' })));
  expect(container.querySelector<HTMLElement>('.scr-promo-headline')!.offsetWidth).toBeLessThanOrEqual(ROOM);
});
