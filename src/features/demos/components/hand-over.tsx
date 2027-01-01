'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState } from 'react';
import { IDLE } from '@/app/studio/action-state';
import { disconnectTvAction } from '@/app/studio/actions';
import { handOverAction } from '@/app/studio/demos/actions';
import { Busy, Feedback, field, label, primary } from '@/components/owner/ui';
import { formatIdentifier, parseIdentifier } from '@/features/accounts/identifier';
import { closeSheet, Sheet, sheetFooter } from '@/features/menu/components/sheet';
import { AskFirst } from '@/features/orders/components/studio/controls';
import type { TvStatus } from '@/features/screens/status';
import type { ConnectedTv } from '../connected-tvs';

export interface HandOverProps {
  readonly draftId: string;
  readonly name: string;
  /** Where the owner signs in, as they'd type it. */
  readonly signIn: string;
  readonly tvs: readonly (Omit<ConnectedTv, 'lastSeenAt'> & { readonly status: TvStatus })[];
}

/** The TVs that go with the shop. A demo stick connected here by mistake would stay on its menu for good. */
function StayingTvs({ name, tvs }: Pick<HandOverProps, 'name' | 'tvs'>) {
  if (tvs.length === 0) return <p className="mt-6 text-sm text-night-soft">No TV of theirs is connected. They can connect one themselves later.</p>;
  return (
    <section aria-labelledby="staying-tvs" className="mt-6">
      <h3 id="staying-tvs" className="font-semibold">
        {tvs.length === 1 ? 'This TV stays' : 'These TVs stay'} with {name}
      </h3>
      <ul className="mt-2 border-t border-hairline">
        {tvs.map(({ screenId, linkId, screen, tv, status }) => (
          <li key={linkId} className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline py-3">
            <div className="min-w-0">
              <p className="font-semibold break-words">
                {screen}, {tv}
              </p>
              <p className="text-sm text-night-soft">{status.text}</p>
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
function HandOverSheet({ draftId, name, signIn, tvs, onClose }: HandOverProps & { readonly onClose: () => void }) {
  const router = useRouter();
  const [typed, setTyped] = useState('');
  const [state, action, pending] = useActionState(handOverAction, IDLE);
  const isDone = state.status === 'ok';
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
          <StayingTvs name={name} tvs={tvs} />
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
