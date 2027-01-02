'use client';

import { useCallback, useEffect, useState } from 'react';
import { rupees } from '../guest/cart';
import { QrCode } from './qr-code';

/** The sheet's title and its foot cover this much of what scrolls between them. */
const COVERED = '-70px 0px -150px';
const SETTLED_MS = 50;

export interface CodeInView {
  readonly ref: (element: HTMLElement | null) => void;
  /** Under the fold, so staff may not know that it is there. */
  readonly isHidden: boolean;
  readonly bring: () => void;
}

/** Where the code is in the sheet: typing never scrolls to it, so a way to it is offered when it is out of sight. */
export function useCodeInView(): CodeInView {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [isHidden, setIsHidden] = useState(false);
  useEffect(() => {
    if (!element) return;
    const watcher = new IntersectionObserver(([entry]) => setIsHidden(!entry.isIntersecting), { root: element.closest('dialog'), rootMargin: COVERED, threshold: 0.95 });
    watcher.observe(element);
    return () => {
      watcher.disconnect();
      setIsHidden(false);
    };
  }, [element]);
  // The way to it makes the foot taller, over the field that staff are typing in.
  useEffect(() => {
    const typing = document.activeElement;
    if (isHidden && typing instanceof HTMLInputElement && typing.type === 'text') typing.scrollIntoView({ block: 'nearest' });
  }, [isHidden]);
  return { ref: setElement, isHidden, bring: useCallback(() => element?.scrollIntoView({ block: 'nearest' }), [element]) };
}

/** As large as the sheet allows on a phone, over its side margins too, but never so tall that its words or Record go under the fold. */
const SQUARE = 'block aspect-square shrink-0 sm:w-64';
const ALONE = 'w-[max(11rem,min(100%+2rem,22rem,92dvh-18rem))]';
const WITH_AMOUNT = 'w-[max(11rem,min(100%+2rem,22rem,92dvh-19.5rem))]';

/** Where the code was, as high, while what it asked for isn't due any more. */
export const CODE_PLACE = 'grid min-h-[max(11rem,min(20rem,92dvh-18rem))] scroll-mt-[4.5rem] scroll-mb-40 content-center border border-dashed border-night/30 px-5 py-6 *:mb-0 sm:min-h-64';

interface UpiToScanProps {
  /** What the code opens. Null while the amount isn't what Record would record. */
  readonly link: string | null;
  readonly paise: number;
  /** Only part of what is due, so the amount on Record isn't this one. */
  readonly isPart: boolean;
  /** What was due before it changed under a code that someone may have scanned. */
  readonly wasPaise: number | null;
  readonly view: CodeInView;
}

/** The code a guest scans to pay by UPI, across the counter (MT-93). We can't see whether they did, so it says where to look. */
export function UpiToScan({ link, paise, isPart, wasPaise, view: { ref, bring } }: UpiToScanProps) {
  // Staff just picked UPI. A mix is still being typed.
  useEffect(() => {
    if (isPart) return;
    bring();
    // With reduced motion on, globals.css lets new spacing in a frame or two late.
    const again = setTimeout(bring, SETTLED_MS);
    return () => clearTimeout(again);
  }, [isPart, bring]);
  const square = `${SQUARE} ${isPart || wasPaise !== null ? WITH_AMOUNT : ALONE}`;
  return (
    <div ref={ref} className="flex scroll-mt-[4.5rem] scroll-mb-40 flex-col items-center gap-3 sm:flex-row sm:gap-5">
      <div className={square}>
        {link ? (
          <QrCode text={link} label={`QR code to pay ${rupees(paise)} by UPI`} className="block w-full" />
        ) : (
          <p className="mx-auto grid h-full max-w-[calc(100%-2rem)] place-items-center border border-dashed border-night/30 p-6 text-center text-night-soft sm:max-w-none">The QR code shows when the amount is right.</p>
        )}
      </div>
      <div className="self-stretch sm:self-center">
        {link && wasPaise !== null && !isPart ? (
          <p className="font-semibold">
            Now {rupees(paise)}. It was {rupees(wasPaise)}.
          </p>
        ) : link ? (
          <p className={`font-semibold ${isPart ? '' : 'max-sm:hidden'}`}>Scan to pay {rupees(paise)} by UPI</p>
        ) : null}
        <p className="text-sm text-pretty text-night-soft">Check your own UPI app or sound box, not the guest’s screen, then record it.</p>
      </div>
    </div>
  );
}
