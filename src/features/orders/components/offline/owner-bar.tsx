'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Feedback, quiet, textLink } from '@/components/owner/ui';
import { OFFLINE_PAGE, seenUntold, useInternet, useSales, useSending, useSnapshot, type Sending } from '../../offline';
import { useRun } from '../studio/use-run';
import { CarryOn, useCut, useWork } from './carry-on';
import { useCutWords } from './cut-words';
import { onDevice } from './on-device';
import { focusOn, isLost } from './use-goes-on';
import { bannerOf, isCounterHere, signInStep, untoldOf, type Banner } from './words';

const SHOWN_MS = 20_000;
type Arrived = Sending['arrived'];
let timed: Arrived | null = null;
let seen: Arrived | null = null;
const listeners = new Set<() => void>();
const follow = (changed: () => void): (() => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};

/** "3 sales sent" is news for a while, wherever staff go in the meantime. */
export function useArrivedSeen(arrived: Arrived): boolean {
  const last = useSyncExternalStore(follow, () => seen, () => null);
  useEffect(() => {
    if (arrived.length === 0 || timed === arrived) return;
    timed = arrived;
    setTimeout(() => {
      seen = arrived;
      listeners.forEach((changed) => changed());
    }, SHOWN_MS);
  }, [arrived]);
  return last === arrived;
}

/** Says what the words beside it say, for someone who looks from further away. Never alone. */
export const Mark = ({ tone }: { readonly tone: 'chilli' | 'masala' | 'chutney' | 'night' }) => <span aria-hidden="true" className={`size-2.5 shrink-0 ${{ chilli: 'bg-chilli', masala: 'bg-masala', chutney: 'bg-chutney', night: 'bg-night-dim' }[tone]}`} />;

const TONES = { 'sign-in': 'chilli', look: 'masala', untold: 'masala', sending: 'night', waiting: 'night', sent: 'chutney', elsewhere: 'night' } as const;
const action = `${textLink} inline-flex min-h-11 items-center`;

function Row({ banner, untold, isCounter, onChecked }: { readonly isCounter: boolean; readonly banner: Exclude<Banner, { readonly kind: 'cut' }>; readonly untold: ReturnType<typeof untoldOf>; readonly onChecked: () => void }) {
  const { pending, state, run } = useRun();
  const { kind, text } = banner;
  return (
    <div className="border-t border-hairline bg-page">
      <div className="mx-auto flex min-h-12 max-w-[1100px] flex-wrap items-center gap-x-4 border-x border-hairline px-4 text-[0.95rem] sm:px-6">
        <p className="flex items-center gap-2.5 py-1.5 font-semibold">
          <Mark tone={TONES[kind]} />
          {text}
        </p>
        {kind === 'sign-in' ? (
          <Link href="/sign-in?next=%2Fstudio%2Forders" className={action}>
            {signInStep(isCounter)}
          </Link>
        ) : kind === 'look' || kind === 'waiting' ? (
          <a href={OFFLINE_PAGE} className={action}>
            {kind === 'look' ? 'See what to do' : 'See them'}
          </a>
        ) : kind === 'untold' ? (
          <button type="button" className={action} disabled={pending} onClick={() => run(() => onDevice(() => Promise.all(untold.map(({ id }) => seenUntold(id))).then(() => true), ''), onChecked)}>
            They did
          </button>
        ) : null}
        <Feedback state={state.status === 'error' ? state : { status: 'idle' }} />
      </div>
    </div>
  );
}

/**
 * The owner app's top bar and what it says about sales without internet (MT-115). In a cut its own row says so, with the
 * way on, in place of links that lead nowhere: the page below never moves. Anything else gets a row under it, but not
 * while someone is taking an order.
 */
export function OwnerBar({ corner, children }: { /** Sign out, or who is in on a shared counter. It holds the lock, so it stays where it is when the internet goes. */ readonly corner: ReactNode; readonly children: ReactNode }) {
  const online = useInternet();
  const sales = useSales();
  const sending = useSending();
  const arrivedSeen = useArrivedSeen(sending.arrived);
  const { canCarryOn } = useCut();
  const words = useCutWords();
  const work = useWork();
  const snapshot = useSnapshot();
  const isCounter = isCounterHere(snapshot);
  const banner = bannerOf({ online, sending, sales, hasMenu: snapshot !== null, arrivedSeen, isCounter });
  const isCut = banner?.kind === 'cut';
  const [isChecked, setIsChecked] = useState(false);
  const checked = (): void => {
    setIsChecked(true);
    // The row went with its button. On to the page below it.
    requestAnimationFrame(() => {
      if (isLost()) focusOn(document.querySelector<HTMLElement>('main h1'));
    });
  };
  return (
    <>
      <div className="mx-auto flex h-14 max-w-[1100px] items-stretch border-x border-hairline sm:h-16">
        <div className={isCut ? 'hidden' : 'flex min-w-0 flex-1 items-stretch'}>{children}</div>
        <div role="status" className={isCut ? 'min-w-0 flex-1' : undefined}>
          {isCut ? (
            <div className={`flex h-14 items-center justify-between gap-2 pl-4 sm:h-16 sm:px-6 ${words.fine ? 'pr-2' : 'pr-4'}`}>
              {words.fine ? (
                // Two lines beside Carry on and Switch, so on a phone it is small and those two are as narrow as they can be.
                <p className="flex shrink-0 items-center gap-2 text-[0.78rem] leading-tight sm:text-base">
                  <span className="max-[389px]:hidden">
                    <Mark tone="chilli" />
                  </span>
                  <span>
                    <strong className="block font-bold">{words.what}.</strong>
                    <span className="block sm:text-sm">{words.fine}</span>
                  </span>
                </p>
              ) : (
                <strong className="flex items-center gap-2 text-[0.95rem] font-bold whitespace-nowrap sm:text-base">
                  <Mark tone="chilli" />
                  {words.what}.
                </strong>
              )}
              {canCarryOn ? <CarryOn place={work?.place ?? null} className={`${quiet} ${words.fine ? 'w-min shrink-0 px-2! sm:w-auto' : 'px-3!'} text-center leading-tight sm:px-4!`} /> : canCarryOn === false ? <span className="text-right text-sm leading-tight text-night-soft">{words.fine ? '' : `This device can’t sell ${words.alone}. `}Keep this page open.</span> : null}
            </div>
          ) : null}
        </div>
        <div className={`flex shrink-0 ${isCut && words.fine ? 'max-w-32 sm:max-w-none' : ''}`}>{corner}</div>
      </div>
      <div role="status">{banner && banner.kind !== 'cut' && !work ? <Row banner={banner} untold={untoldOf(sales.all)} isCounter={isCounter} onChecked={checked} /> : isChecked ? <span className="sr-only">Checked.</span> : null}</div>
    </>
  );
}
