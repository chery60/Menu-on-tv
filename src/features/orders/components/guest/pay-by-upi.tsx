'use client';

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import type { GuestUpi } from '../../contract';
import { rupees } from './cart';

const COPIED_MS = 2_500;
/** For the way down to it from the top of the page. */
export const PAY_BY_UPI = 'pay-by-upi';

/** A long ID breaks before its @, not in the bank's name. */
const atFirst = (id: string): ReactNode =>
  id.split('@').map((part, index) => (
    <Fragment key={index}>
      {index > 0 ? (
        <>
          <wbr />@
        </>
      ) : null}
      {part}
    </Fragment>
  ));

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
  const row = (what: string, text: string, shown: ReactNode, sign = '') => (
    <div className="od-upi-row">
      <dt>{what}</dt>
      <dd>
        {sign ? <span className="od-upi-sign">{sign}</span> : null}
        <span className="od-upi-text">{shown}</span>
      </dd>
      <button type="button" className="od-quiet" aria-label={`Copy the ${what === 'Amount' ? 'amount' : what}`} onClick={() => void copy(what, text)}>
        {said?.what === what && said.isCopied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );

  return (
    <section id={PAY_BY_UPI} className="od-upi" aria-label="Pay by UPI">
      <a href={upi.link} className="od-primary">
        Pay {rupees(totalPaise)} by UPI
      </a>
      <p>Or copy these into your UPI app.</p>
      <dl>
        {row('UPI ID', upi.id, atFirst(upi.id))}
        {row('Amount', upi.amount, upi.amount, '₹')}
      </dl>
      <p role="status" className={said && !said.isCopied ? undefined : 'sr-only'}>
        {said ? (said.isCopied ? `${said.what} copied.` : 'Your phone didn’t let us copy it. Press and hold it instead.') : ''}
      </p>
      <p className="od-upi-paid">Paid? Show the staff. They’ll mark it here.</p>
    </section>
  );
}
