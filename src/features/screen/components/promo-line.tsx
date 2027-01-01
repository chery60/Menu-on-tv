'use client';

import { useLayoutEffect, useRef } from 'react';
import { fitWords } from './word-fit';

/** What goes with a dish or a deal, and where its card measures its headline: also with nothing to say. */
export function PromoLine({ text }: { readonly text: string }) {
  const line = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const card = line.current?.closest('.scr-promo');
    if (!card) return;
    const fit = (): void => fitWords(card);
    fit();
    // Measured again only when the card says something else, never at each tick of the TV's clock.
    const changed = new MutationObserver(fit);
    changed.observe(card, { childList: true, characterData: true, subtree: true });
    // The TV's fonts can come after the first drawing, and its Hindi font only with the first Hindi words.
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
