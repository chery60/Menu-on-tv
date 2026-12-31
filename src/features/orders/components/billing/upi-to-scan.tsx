'use client';

import { useEffect, useRef } from 'react';
import { rupees } from '../guest/cart';
import { QrCode } from './qr-code';

/** As wide as the sheet on a phone, but never so tall that its words or Record go under the fold. */
const SQUARE = 'block aspect-square w-[max(11rem,min(100%,20rem,92dvh-19rem))] shrink-0 sm:w-64';

interface UpiToScanProps {
  /** What the code opens. Null while the amount isn't what Record would record. */
  readonly link: string | null;
  readonly paise: number;
  /** Staff just asked for the code, so bring it into view. Never while they type. */
  readonly isAskedFor: boolean;
}

/** The code a guest scans to pay by UPI, across the counter (MT-93). We can't see whether they did, so it says where to look. */
export function UpiToScan({ link, paise, isAskedFor }: UpiToScanProps) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isAskedFor) root.current?.scrollIntoView?.({ block: 'nearest' });
  }, [isAskedFor]);
  return (
    <div ref={root} className="flex scroll-mt-20 scroll-mb-40 flex-col items-center gap-3 sm:flex-row sm:gap-5">
      {link ? (
        <QrCode text={link} label={`QR code to pay ${rupees(paise)} by UPI`} className={SQUARE} />
      ) : (
        <p className={`${SQUARE} grid! place-items-center border border-dashed border-night/30 p-6 text-center text-night-soft`}>The QR code shows when the amount is right.</p>
      )}
      <div className="self-stretch sm:self-center">
        {link ? <p className="font-semibold">Scan to pay {rupees(paise)} by UPI</p> : null}
        <p className="text-sm text-pretty text-night-soft">Check your own UPI app or sound box, not the guest’s screen, then record it.</p>
      </div>
    </div>
  );
}
