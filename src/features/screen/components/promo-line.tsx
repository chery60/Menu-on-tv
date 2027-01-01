'use client';

import { useLayoutEffect, useRef } from 'react';

/** Rounding, in pixels. */
const TOLERANCE = 1;

/** Shows as many of the line's rows as leave the picture its size and the price on the card: first fewer rows, then none. */
export function fitPromoLine(line: HTMLElement): void {
  const card = line.closest('.scr-promo');
  const art = card?.querySelector('.scr-promo-art');
  const copy = line.parentElement;
  // No size: nothing is laid out here yet, so there is nothing to measure.
  if (!card || !art || !copy || card.getBoundingClientRect().height === 0) return;
  const { paddingTop, paddingBottom } = getComputedStyle(card);
  const show = (rows: number): void => {
    line.hidden = rows === 0;
    line.classList.toggle('is-cut', Number.isFinite(rows) && rows > 0);
    line.style.setProperty('--rows', String(rows));
  };
  show(0);
  const { height: picture } = art.getBoundingClientRect();
  const fits = (): boolean => {
    const [box, words, drawing] = [card, copy, art].map((element) => element.getBoundingClientRect());
    return (
      drawing.height >= picture - TOLERANCE &&
      Math.min(words.top, drawing.top) >= box.top + parseFloat(paddingTop) - TOLERANCE &&
      words.bottom <= box.bottom - parseFloat(paddingBottom) + TOLERANCE
    );
  };
  show(Infinity);
  const all = Math.round(line.offsetHeight / parseFloat(getComputedStyle(line).lineHeight));
  for (let rows = all; !fits() && rows > 0; rows -= 1) show(rows - 1);
}

/** What goes with a dish or a deal, and the one part of a card that gives way: names and price are always whole. */
export function PromoLine({ text }: { readonly text: string }) {
  const line = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const element = line.current;
    const card = element?.closest('.scr-promo');
    if (!element || !card) return;
    const fit = (): void => fitPromoLine(element);
    fit();
    // Measured again only when the card says something else (the time left comes by itself), never at each tick of the TV's clock.
    const changed = new MutationObserver(fit);
    changed.observe(card, { childList: true, characterData: true, subtree: true });
    // The TV's fonts can come after the first drawing, and ready numbers can take some of the card's height later.
    void document.fonts?.ready.then(fit);
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    resized?.observe(card);
    return () => {
      changed.disconnect();
      resized?.disconnect();
    };
  }, []);

  return (
    <p ref={line} className="scr-promo-line">
      {text}
    </p>
  );
}
