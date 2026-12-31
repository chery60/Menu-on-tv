'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { rupees } from '../guest/cart';
import type { Placed } from '../guest/use-ordering';
import { useIdle } from './use-idle';

/** Long enough to take out a phone and scan; any touch starts it again. */
const SHOW_MS = 45_000;

interface KioskDoneProps {
  readonly placed: Placed;
  /** The kitchen starts once it is paid. */
  readonly payFirst: boolean;
  readonly onDone: () => void;
}

/** The order's number, and its page to take along on a phone. Drawn here: the page's address is never sent anywhere. */
export function KioskDone({ placed, payFirst, onDone }: KioskDoneProps) {
  const pay = placed.totalPaise > 0 ? rupees(placed.totalPaise) : null;
  const [qr, setQr] = useState<string | null>(null);
  const [touches, setTouches] = useState(0);
  useIdle(SHOW_MS, onDone);

  useEffect(() => {
    let left = false;
    void import('qrcode').then(async ({ default: code }) => {
      const svg = await code.toString(`${window.location.origin}/o/${placed.secret}`, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#1d1c19', light: '#0000' } });
      if (!left) setQr(svg);
    });
    return () => {
      left = true;
    };
  }, [placed.secret]);

  return (
    <main className="ok-done" onPointerDown={() => setTouches((before) => before + 1)}>
      <div className="ok-done-number">
        <p className="od-status-order">Order</p>
        <p className="od-number" style={{ '--digits': String(placed.number).length } as CSSProperties}>
          {placed.number}
        </p>
        <div role="status">
          <h1 className="od-h1">{payFirst ? `Pay ${rupees(placed.totalPaise)} at the counter.` : 'Your order is in.'}</h1>
          <p>{payFirst ? 'Tell them your number. The kitchen starts once it’s paid.' : pay ? `Remember your number. Pay ${pay} at the counter when you collect it.` : 'Remember your number, and collect it at the counter.'}</p>
          {placed.earlier ? <p>Your first try went through, so changes you made after it aren’t in this order.</p> : null}
        </div>
      </div>
      <div className="ok-done-side">
        <div className="od-slip-paper ok-done-qr">
          {qr ? <span role="img" aria-label="QR code for your order" dangerouslySetInnerHTML={{ __html: qr }} /> : <span />}
          <p>Scan to see when it’s ready.</p>
        </div>
        <button type="button" className="od-primary" onClick={onDone}>
          Done
        </button>
        <span key={touches} className="ok-timer" style={{ '--ms': `${SHOW_MS}ms` } as CSSProperties} aria-hidden="true" />
      </div>
    </main>
  );
}
