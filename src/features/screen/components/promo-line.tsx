'use client';

import { useLayoutEffect, useRef } from 'react';
import { fitWords } from './word-fit';

/** Rounding, in pixels. */
const TOLERANCE = 1;
/** A picture smaller than this part of its card's height is a speck: nobody reads it from a queue. */
const SPECK = 0.1;

/** What a card gives up after its description, in this order (screen.css): its edges' and its dishes' room, then its picture. */
const STEPS = ['is-tight', 'is-bare'];

/**
 * Keeps the price on the card, whatever is written on it. The line gives way first: fewer rows while that leaves the
 * picture its size, then none. Then come the steps above. A QR code always stays: it is what the promo is for.
 */
export function fitPromoCard(line: HTMLElement): void {
  const card = line.closest('.scr-promo');
  const art = card?.querySelector('.scr-promo-art');
  const copy = line.parentElement;
  // No size: nothing is laid out here yet, so there is nothing to measure.
  if (!card || !art || !copy || card.getBoundingClientRect().height === 0) return;
  const style = getComputedStyle(card);
  const show = (rows: number): void => {
    line.hidden = rows === 0;
    line.classList.toggle('is-cut', Number.isFinite(rows) && rows > 0);
    line.style.setProperty('--rows', String(rows));
  };
  const holdsAll = (): boolean => {
    const [box, words, drawing] = [card, copy, art].map((element) => element.getBoundingClientRect());
    const top = drawing.height === 0 ? words.top : Math.min(words.top, drawing.top);
    return top >= box.top + parseFloat(style.paddingTop) - TOLERANCE && words.bottom <= box.bottom - parseFloat(style.paddingBottom) + TOLERANCE;
  };

  card.classList.remove(...STEPS);
  show(0);
  fitWords(card);
  const steps = art.querySelector('.scr-qr') ? STEPS.slice(0, 1) : STEPS;
  for (const step of steps) {
    const { height: drawn } = art.getBoundingClientRect();
    if (holdsAll() && (drawn === 0 || drawn >= card.getBoundingClientRect().height * SPECK)) break;
    card.classList.add(step);
    // Without its picture a card has more room across.
    fitWords(card);
  }
  if (!line.textContent) return;
  const { height: picture } = art.getBoundingClientRect();
  show(Infinity);
  const all = Math.round(line.offsetHeight / parseFloat(getComputedStyle(line).lineHeight));
  for (let rows = all; !(holdsAll() && art.getBoundingClientRect().height >= picture - TOLERANCE) && rows > 0; rows -= 1) show(rows - 1);
}

/** What goes with a dish or a deal, and where its card measures itself: also with nothing to say, as a card can be full without it. */
export function PromoLine({ text }: { readonly text: string }) {
  const line = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const element = line.current;
    const card = element?.closest('.scr-promo');
    if (!element || !card) return;
    const fit = (): void => fitPromoCard(element);
    fit();
    // Measured again only when the card says something else (the time left comes by itself), never at each tick of the TV's clock.
    const changed = new MutationObserver(fit);
    changed.observe(card, { childList: true, characterData: true, subtree: true });
    // The TV's fonts can come after the first drawing, its Hindi font only with the first Hindi words, and ready numbers can take some of the card's height later.
    document.fonts?.addEventListener('loadingdone', fit);
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    resized?.observe(card);
    return () => {
      changed.disconnect();
      document.fonts?.removeEventListener('loadingdone', fit);
      resized?.disconnect();
    };
  }, []);

  return (
    <p ref={line} className="scr-promo-line" hidden={text === ''}>
      {text}
    </p>
  );
}
