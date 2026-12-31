'use client';

import { useEffect, useRef, useState } from 'react';
import type { GuestUpi } from '../../contract';
import { rupees } from './cart';

const COPIED_MS = 2_500;

/** Pays straight to the owner's UPI ID (MT-93). Many iPhones don't open the link, so what to type is as easy to use. Only staff can say it is paid. */
export function PayByUpi({ upi, totalPaise }: { readonly upi: GuestUpi; readonly totalPaise: number }) {
  const [said, setSaid] = useState<{ readonly what: string; readonly isCopied: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async (what: string, text: string): Promise<void> => {
    clearTimeout(timer.current);
    try {
      // Missing on a page without https, and refused inside some apps.
      await navigator.clipboard.writeText(text);
      setSaid({ what, isCopied: true });
      timer.current = setTimeout(() => setSaid(null), COPIED_MS);
    } catch {
      setSaid({ what, isCopied: false });
    }
  };
  const row = (what: string, text: string, sign = '') => (
    <div className="od-upi-row">
      <dt>{what}</dt>
      <dd>
        {sign ? <span className="od-upi-sign">{sign}</span> : null}
        <span className="od-upi-text">{text}</span>
      </dd>
      <button type="button" className="od-quiet" aria-label={`Copy the ${what === 'Amount' ? 'amount' : what}`} onClick={() => void copy(what, text)}>
        {said?.what === what && said.isCopied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );

  return (
    <section className="od-upi" aria-label="Pay by UPI">
      <a href={upi.link} className="od-primary">
        Pay {rupees(totalPaise)} by UPI
      </a>
      <p>Or copy these into your UPI app.</p>
      <dl>
        {row('UPI ID', upi.id)}
        {row('Amount', upi.amount, '₹')}
      </dl>
      <p role="status" className={said && !said.isCopied ? undefined : 'sr-only'}>
        {said ? (said.isCopied ? `${said.what} copied.` : 'Your phone didn’t let us copy it. Press and hold it instead.') : ''}
      </p>
      <p className="od-upi-paid">Paid? Show the staff. They’ll mark it here.</p>
    </section>
  );
}
