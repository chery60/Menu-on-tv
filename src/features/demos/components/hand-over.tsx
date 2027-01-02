'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import { IDLE } from '@/app/studio/action-state';
import { disconnectTvAction, lookAgainAction } from '@/app/studio/actions';
import { handOverAction } from '@/app/studio/demos/actions';
import { Busy, Feedback, field, label, primary } from '@/components/owner/ui';
import { formatIdentifier, parseIdentifier } from '@/features/accounts/identifier';
import { closeSheet, Sheet, sheetFooter } from '@/features/menu/components/sheet';
import { timeOf } from '@/features/orders/components/offline/words';
import { AskFirst } from '@/features/orders/components/studio/controls';
import type { TvStatus } from '@/features/screens/status';
import type { ConnectedTv } from '../connected-tvs';

/** A TV is heard from seconds after it was connected. */
const LOOK_AGAIN_MS = 5_000;
/** Without an answer the sheet keeps what it has. */
const lookAgain = (): void => void lookAgainAction().catch(() => undefined);

export interface HandOverProps {
  readonly draftId: string;
  readonly name: string;
  /** Where the owner signs in, as they'd type it. */
  readonly signIn: string;
  /** When the page was made, and the shop's time zone. */
  readonly now: number;
  readonly timeZone: string;
  readonly tvs: readonly (Omit<ConnectedTv, 'lastSeenAt'> & { readonly status: TvStatus })[];
}

/** The TVs that go with the shop. A demo stick connected here by mistake would stay on its menu for good. */
function StayingTvs({ name, tvs, now, timeZone }: Pick<HandOverProps, 'name' | 'tvs' | 'now' | 'timeZone'>) {
  if (tvs.length === 0) return <p className="mt-6 text-sm text-night-soft">No TV of theirs is connected. They can connect one themselves later.</p>;
  const hasScreens = new Set(tvs.map(({ screenId }) => screenId)).size > 1;
  return (
    <section aria-labelledby="staying-tvs" className="mt-6">
      <h3 id="staying-tvs" className="font-semibold">
        {tvs.length === 1 ? 'This TV stays' : 'These TVs stay'} with {name}
      </h3>
      <ul className="mt-2 border-t border-hairline">
        {tvs.map(({ screenId, linkId, screen, tv, connectedAt, status }) => (
          <li key={linkId} className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline py-3">
            <div className="min-w-0">
              <p className="font-semibold break-words">{hasScreens ? `${tv}, on ${screen}` : tv}</p>
              <p className="flex items-center gap-2 text-sm">
                <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${status.online ? 'bg-chutney' : 'bg-hairline'}`} />
                {status.online ? 'Playing now' : status.text}
              </p>
              <p className="text-sm text-night-soft">Connected at {timeOf(connectedAt, timeZone, new Date(now))}</p>
            </div>
            <AskFirst
              label="Disconnect"
              question={`Disconnect ${tv}? It stops showing the menu.`}
              yes="Disconnect"
              action={() => {
                const form = new FormData();
                form.set('screenId', screenId);
                form.set('linkId', linkId);
                return disconnectTvAction(IDLE, form);
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Its own sheet while it's open, so its answer decides what closing it does: a demo that was handed over isn't the rep's to look at. */
function HandOverSheet({ draftId, name, signIn, now, timeZone, tvs, onClose }: HandOverProps & { readonly onClose: () => void }) {
  const router = useRouter();
  const [typed, setTyped] = useState('');
  const [state, action, pending] = useActionState(handOverAction, IDLE);
  const isDone = state.status === 'ok';
  // The page may be older than a TV that was just connected, and after the handover there is nothing left to look at.
  const isSettled = pending || isDone || tvs.every(({ status }) => status.online);
  useEffect(lookAgain, []);
  useEffect(() => {
    if (isSettled) return;
    const timer = window.setInterval(lookAgain, LOOK_AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [isSettled]);
  const close = (): void => {
    onClose();
    if (isDone) router.push('/studio/demos');
  };
  const owner = parseIdentifier(typed);
  // An Indian number is read back to its owner in two halves, without its country.
  const goesTo = owner ? formatIdentifier(owner).replace(/^\+91 /, '') : null;

  return (
    <Sheet title={isDone ? 'Handed over' : `Hand over ${name}`} held={pending} onClose={close}>
      {isDone ? (
        <div>
          <p role="status" className="text-lg font-semibold">
            {state.message}
          </p>
          <p className="mt-3">
            They go to <strong className="font-brand-mono break-words">{signIn}</strong>
            {goesTo ? (
              <>
                {' '}
                and use <strong className="break-words">{goesTo}</strong>
              </>
            ) : null}
            . {name} is there, with its menu.
          </p>
          <button type="button" className={`${primary} mt-6 w-full sm:w-auto`} onClick={(event) => closeSheet(event.currentTarget)}>
            Back to Demos
          </button>
        </div>
      ) : (
        <>
          <form id="hand-over" action={action}>
            <input type="hidden" name="draftId" value={draftId} />
            <label htmlFor="new-owner" className={label}>
              Owner’s mobile number or email
            </label>
            <input id="new-owner" name="identifier" required value={typed} onChange={(event) => setTyped(event.currentTarget.value)} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} data-autofocus className={field} />
            {/* A wrong digit gives the shop to a stranger, and nobody can take it back. */}
            {goesTo ? (
              <p className="mt-3 border-l-4 border-chilli bg-masala-soft p-4">
                {name} goes to <strong className="block font-brand-mono text-xl leading-snug break-words">{goesTo}.</strong> You won’t see it again.
              </p>
            ) : null}
          </form>
          <StayingTvs name={name} tvs={tvs} now={now} timeZone={timeZone} />
          <div className={sheetFooter}>
            <button type="submit" form="hand-over" className={`${primary} w-full sm:w-auto`} disabled={pending}>
              <Busy pending={pending}>Hand over</Busy>
            </button>
            <Feedback state={state} />
          </div>
        </>
      )}
    </Sheet>
  );
}

/** Gives the demo to its owner, for good (MT-35). */
export function HandOver(props: HandOverProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" className={`${primary} shrink-0`} onClick={() => setIsOpen(true)}>
        Hand over
      </button>
      {isOpen ? <HandOverSheet {...props} onClose={() => setIsOpen(false)} /> : null}
    </>
  );
}
