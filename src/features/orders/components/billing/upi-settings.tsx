'use client';

import { useEffect, useRef, useState } from 'react';
import { Busy, card, Feedback, field, heading, hint, label, primary, textLink } from '@/components/owner/ui';
import type { BillingActions } from '../../billing-contract';
import { UPI_LIMITS, UPI_LOCKED, upiCheckLink, type Upi } from '../../upi';
import { AskFirst } from '../studio/controls';
import { useRun } from '../studio/use-run';
import { QrCode } from './qr-code';

interface UpiSettingsProps {
  readonly upi: Upi | null;
  readonly restaurantName: string;
  /** False where anyone could sign in as the owner: then one can only be removed. */
  readonly canSet: boolean;
  readonly save: BillingActions['saveUpiAction'];
}

/** Drawn from what is saved, so an owner never checks an ID that guests don't get. */
function CheckCode({ upi, isNew }: { readonly upi: Upi; /** Just saved: checking it is what comes next. */ readonly isNew: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isNew) root.current?.scrollIntoView({ block: 'nearest' });
  }, [isNew, upi.id, upi.name]);
  return (
    <div ref={root} className="max-w-sm scroll-mt-20 scroll-mb-24 border-t border-hairline pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-8">
      <h3 className="font-semibold">Check it before guests do.</h3>
      <p className="mt-1 text-sm text-pretty text-night-soft">Scan this with your own phone. Your UPI app shows whose account it is. You don’t have to pay.</p>
      <QrCode text={upiCheckLink(upi)} label={`QR code to check ${upi.id}`} className="mt-3 block w-56 border border-hairline" />
      <p className="mt-2 font-brand-mono text-[0.85rem] break-all">{upi.id}</p>
      <p className="mt-2 text-sm text-pretty text-night-soft md:hidden">Is this the phone you’d scan with? Use another one, or take a screenshot and open it in your UPI app’s scanner.</p>
    </div>
  );
}

/** Where guests can pay by UPI (MT-93). Leaving it empty is fine. */
export function UpiSettings({ upi, restaurantName, canSet, save }: UpiSettingsProps) {
  const { pending, state, run } = useRun();
  const [id, setId] = useState(upi?.id ?? '');
  const [name, setName] = useState(upi?.name ?? restaurantName);
  const [removed, setRemoved] = useState<string | null>(null);
  const top = useRef<HTMLHeadingElement>(null);
  const isSet = upi !== null;
  useEffect(() => {
    // The button that was tapped goes with the ID. No scrolling: the answer is by it.
    if (removed && !isSet) top.current?.focus({ preventScroll: true });
  }, [removed, isSet]);
  const remove = async () => {
    const result = await save(null);
    if (result.status === 'ok') {
      setId('');
      setName(restaurantName);
      setRemoved(result.message ?? null);
    }
    return result;
  };
  return (
    <section aria-labelledby="upi-title" className={card}>
      <h2 id="upi-title" ref={top} tabIndex={-1} className={`${heading} outline-none`}>
        Pay by UPI.
      </h2>
      <p className="mt-1 max-w-prose text-pretty text-night-soft">Guests pay straight to your own UPI ID, with the amount filled in. We never hold the money, and we can’t see if it arrived.</p>
      <div className="mt-4 grid gap-6 md:grid-cols-2 md:gap-8">
        <div className="max-w-sm">
          {canSet ? (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                setRemoved(null);
                run(() => save({ id, name }));
              }}
            >
              <div>
                <label htmlFor="upi-id" className={label}>
                  UPI ID
                </label>
                <input id="upi-id" type="text" inputMode="email" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={UPI_LIMITS.id} value={id} onChange={(event) => setId(event.target.value)} placeholder="name@bank" aria-describedby="upi-id-help" className={field} />
                <p id="upi-id-help" className={hint}>
                  Copy it from the UPI QR on your counter or your UPI business app. Guests will see it, so don’t use a personal one.
                </p>
              </div>
              <div>
                <label htmlFor="upi-name" className={label}>
                  Name guests see
                </label>
                <input id="upi-name" type="text" autoComplete="off" required maxLength={UPI_LIMITS.name} value={name} onChange={(event) => setName(event.target.value)} className={field} />
              </div>
              {upi ? null : <p className="text-sm text-night-soft">You can skip this. Guests then pay at the counter, as they do now.</p>}
              {/* Above Save: under it, a phone's tab bar covers it. */}
              <Feedback state={removed ? { status: 'ok', message: removed } : state} />
              <button type="submit" className={primary} disabled={pending}>
                <Busy pending={pending}>Save</Busy>
              </button>
            </form>
          ) : (
            <>
              <p className="font-semibold text-pretty">{UPI_LOCKED}</p>
              <Feedback state={removed ? { status: 'ok', message: removed } : { status: 'idle' }} />
            </>
          )}
          {upi ? (
            <div className="mt-3">
              <AskFirst label="Remove the UPI ID" question={`Remove ${upi.id}? Guests will pay at the counter.`} yes="Remove it" className={`${textLink} min-h-11`} action={remove} />
            </div>
          ) : null}
        </div>
        {upi ? <CheckCode upi={upi} isNew={state.status === 'ok'} /> : null}
      </div>
    </section>
  );
}
