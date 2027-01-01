'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import { IDLE } from '@/app/studio/action-state';
import { pairDemoTvAction } from '@/app/studio/demos/actions';
import { Busy, card, Feedback, heading, hint, label, primary, textLink } from '@/components/owner/ui';
import { codeField } from '@/features/orders/components/studio/controls';
import type { TvStatus } from '@/features/screens/status';

/** When to look again after connecting: the TV fetches its link on its next check, every 2 seconds or so. */
const LOOK_AGAIN_MS = [3_000, 7_000, 15_000] as const;

interface DemoTvProps {
  /** The rep's stick, as the server knows it. Null until one was paired. */
  readonly tv: TvStatus | null;
  /** What to open on the TV, without "https://". */
  readonly pairAddress: string;
  /** From the TV's QR code. */
  readonly initialCode?: string;
}

/** The rep's own demo stick (MT-35): one code, typed once, standing in someone's shop. After that a line says whether it's on. */
export function DemoTv({ tv, pairAddress, initialCode = '' }: DemoTvProps) {
  const [state, action, pending] = useActionState(pairDemoTvAction, IDLE);
  const [isAdding, setIsAdding] = useState(initialCode !== '');
  // Paired just now: the field goes, and what happened stays to be read.
  const [settled, setSettled] = useState(state);
  if (state !== settled) {
    setSettled(state);
    if (state.status === 'ok') setIsAdding(false);
  }
  const router = useRouter();
  useEffect(() => {
    if (state.status !== 'ok') return;
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
    const timers = LOOK_AGAIN_MS.map((ms) => window.setTimeout(() => router.refresh(), ms));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [state, router]);

  const isOpen = tv === null || isAdding;
  return (
    <section aria-labelledby="demo-tv" className={card}>
      <h2 id="demo-tv" className={heading}>
        My demo TV
      </h2>
      {tv ? (
        <p className="mt-1 flex items-center gap-2">
          <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${tv.online ? 'bg-chutney' : 'bg-hairline'}`} />
          {tv.text}
        </p>
      ) : null}
      {isOpen ? (
        <form action={action} className="mt-3">
          {initialCode ? (
            // A link someone sent could carry the code of their own TV.
            <p className="font-semibold">Connect only a TV in front of you that shows this same code.</p>
          ) : (
            <p>
              On the TV, open <strong className="font-brand-mono">{pairAddress}</strong>. It shows a code.
            </p>
          )}
          <div className="mt-3 flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor="demo-code" className={label}>
                Code on the TV
              </label>
              <input
                id="demo-code"
                name="code"
                required
                defaultValue={initialCode}
                autoFocus={isAdding}
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                maxLength={8}
                placeholder="ABC234"
                className={codeField}
              />
            </div>
            <button type="submit" className={`${primary} shrink-0`} disabled={pending}>
              <Busy pending={pending}>Connect</Busy>
            </button>
          </div>
          {tv ? <p className={hint}>Your other demo TV then stops.</p> : null}
        </form>
      ) : (
        <button type="button" className={`${textLink} mt-1 inline-flex min-h-11 items-center`} onClick={() => setIsAdding(true)}>
          Connect another TV
        </button>
      )}
      <Feedback state={state} />
    </section>
  );
}
