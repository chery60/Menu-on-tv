// @vitest-environment jsdom
/** MT-28: on a full card the description gives way before the picture, and the price never does. The boxes here stand in for a browser's layout. */
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Promo } from '../types';
import { PromoCard } from './parts';

const ROW = 30;
const CARD = 600;
const PICTURE = 200;

/** A card whose picture takes what the words leave, as on Split and L-bar: `words` is the height of all but the line, `rows` the line's own. */
function layOut(words: number, rows: number): void {
  const shown = (card: Element): number => {
    const line = card.querySelector<HTMLElement>('.scr-promo-line');
    if (!line || line.hidden) return 0;
    return line.classList.contains('is-cut') ? Number(line.style.getPropertyValue('--rows')) : rows;
  };
  const box = (top: number, height: number): DOMRect => ({ top, height, bottom: top + height }) as DOMRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const card = this.closest('.scr-promo');
    if (!card || card === this) return box(0, CARD);
    const copy = words + shown(card) * ROW;
    const art = card.classList.contains('is-bare') ? 0 : Math.max(0, Math.min(PICTURE, CARD - copy));
    const top = (CARD - art - copy) / 2;
    return this.classList.contains('scr-promo-art') ? box(top, art) : box(top + art, copy);
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return shown(this.closest('.scr-promo') ?? this) * ROW;
  });
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({ lineHeight: `${ROW}px`, paddingTop: '0px', paddingBottom: '0px' } as CSSStyleDeclaration);
}

const promo: Promo = { id: 'special-dal', kind: 'special', label: 'Today’s special', headline: 'Dal makhani', line: 'Slow cooked overnight', price: 220, emoji: '🍛' };
const lineOn = (words: number, rows: number): string => {
  layOut(words, rows);
  const line = render(createElement(PromoCard, { promo, variant: 'side' })).container.querySelector<HTMLElement>('.scr-promo-line');
  if (!line || line.hidden) return 'none';
  return line.classList.contains('is-cut') ? line.style.getPropertyValue('--rows') : 'all';
};

describe('the description on a promo’s card', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('is whole where there is room', () => {
    expect(lineOn(250, 5)).toBe('all');
  });

  it('shows fewer rows before the picture gets smaller', () => {
    expect(lineOn(330, 5)).toBe('2');
  });

  it('is measured again when the time left comes by itself, and not when the same card is drawn again', async () => {
    layOut(330, 5);
    const card = () => createElement(PromoCard, { promo: { ...promo }, variant: 'side' });
    const { container, rerender } = render(card());
    vi.mocked(Element.prototype.getBoundingClientRect).mockClear();
    rerender(card());
    await Promise.resolve();
    expect(Element.prototype.getBoundingClientRect).not.toHaveBeenCalled();
    layOut(390, 5);
    container.querySelector('.scr-promo-copy')?.append('Ends in 40 min');
    await Promise.resolve();
    expect(container.querySelector<HTMLElement>('.scr-promo-line')?.hidden).toBe(true);
  });

  it('goes before the picture gets smaller, and when the words alone fill the card', () => {
    expect(lineOn(390, 5)).toBe('none');
    expect(lineOn(590, 1)).toBe('none');
  });

  it('is followed by the dishes’ room and then the picture, but never by a QR code', () => {
    const card = (words: number, shown: Promo, qrSvg?: string): string => {
      layOut(words, 1);
      return render(createElement(PromoCard, { promo: shown, variant: 'side', qrSvg })).container.querySelector('.scr-promo')?.className ?? '';
    };
    expect(card(500, { ...promo, line: '' })).not.toMatch(/is-tight|is-bare/);
    expect(card(590, { ...promo, line: '' })).toMatch(/is-tight is-bare/);
    expect(card(590, promo, '<svg></svg>')).toMatch(/is-tight$/);
  });
});
