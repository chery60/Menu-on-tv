'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useSyncExternalStore, useTransition } from 'react';
import type { CounterPage, PinAnswer } from '@/features/counter/contract';
import { goTo, useCut, useWork } from '@/features/orders/components/offline/carry-on';
import { useIsOurFault, useSending, useSnapshot } from '@/features/orders/offline';
import { isOrderKept, LockDialog, useLockWhenIdle } from './lock-dialog';
import { enterCounter, lockCounter, mustTell, openNextPage, useCounterState } from './locked';
import { SwitchCell } from './switch-cell';
import { WhoHere } from './who-here';

/** How long someone who just came in waits for their page's title. */
const TITLE_MS = 5_000;
const never = (): (() => void) => () => undefined;
export const NOT_NOTED = 'This browser’s storage is full or blocked, so it can’t note who’s here. Use another device.';

export interface CounterActions {
  /** Nobody is in from now on. The screen is covered whatever this answers. It must not set a cookie in a Server Action: Next would read the page again for nobody, and what is on it under the lock would go. */
  readonly leave: () => Promise<unknown>;
  readonly enter: (userId: string, pin: string) => Promise<PinAnswer>;
  readonly pickOwn: (userId: string, pin: string) => Promise<string | null>;
  /** Without internet nobody can check a PIN: this device keeps that this person was picked. Throws when there is no room for it. */
  readonly pickByName: (userId: string) => void;
  /** Someone who is in tapped: the server keeps to the 15 minutes as well. */
  readonly tapped: () => void;
}

/** Someone else came in, so they start at the page's title. Kept outside: at the names nobody had a page, and theirs is another one. */
let startsAtTitle = false;
function startAtTitle(): () => void {
  const title = (): HTMLElement | null => document.querySelector('main h1');
  const start = (at: HTMLElement): void => {
    startsAtTitle = false;
    at.tabIndex = -1;
    at.focus({ preventScroll: true });
  };
  const now = title();
  if (now) {
    start(now);
    return () => undefined;
  }
  const wait = new MutationObserver(() => {
    const at = title();
    if (!at) return;
    wait.disconnect();
    // They may have gone on by themselves while it loaded.
    if (document.activeElement?.closest('main')) startsAtTitle = false;
    else start(at);
  });
  wait.observe(document.body, { childList: true, subtree: true });
  const timer = setTimeout(() => wait.disconnect(), TITLE_MS);
  return () => {
    clearTimeout(timer);
    wait.disconnect();
  };
}

/**
 * The person who is in on a shared counter, and handing it over (MT-118). The page stays as it was under the lock, so a
 * half-taken order is still there. Someone else sees it only once it has been read again for them. `here` is null when
 * nobody is in: the page has nothing on it yet, and starts locked.
 */
export function CounterLock({ restaurant, people, here, actions }: CounterPage & { readonly actions: CounterActions }) {
  const router = useRouter();
  const { isCut, canCarryOn } = useCut();
  const isOurFault = useIsOurFault();
  const place = useWork()?.place ?? null;
  const wasPicked = useSnapshot()?.pickedAfter !== undefined;
  /** The server said so. Who was picked may be gone from this device before the page is there. */
  const isNobodyIn = useSending().isSignedOut;
  const { isLocked, entered } = useCounterState();
  /** The page was made for someone else than who came in: it stays covered until it was read for them. */
  const isTheirs = entered === null || here?.userId === entered;
  const isShown = isLocked || here === null || !isTheirs;
  // In the browser only, so not while the page is made on the server.
  const orderKept = useSyncExternalStore(never, isOrderKept, () => false);
  const [isReading, read] = useTransition();
  const lock = useRef<HTMLDialogElement>(null);
  const left = useRef<Promise<unknown>>(Promise.resolve());
  /** Who the page was last read again for. */
  const asked = useRef<string | null>(null);

  const { leave, tapped } = actions;
  // Picked by name while there was no internet: that is over, and a PIN can be checked again. Or whoever was in went out elsewhere.
  useEffect(() => {
    if (!isCut && (wasPicked || isNobodyIn)) lockCounter();
  }, [isCut, wasPicked, isNobodyIn]);
  // After that one, which may lock a page that was covered already. Also once the internet is back, for a lock that was made without it.
  useEffect(() => {
    if (isLocked && !isCut && mustTell()) left.current = leave().catch(() => undefined);
  }, [isLocked, isCut, leave]);

  const readFor = useCallback(
    (userId: string): void => {
      asked.current = userId;
      read(() => router.refresh());
    },
    [router],
  );
  // Back brought a page that was made for someone before them.
  useEffect(() => {
    if (!isLocked && entered !== null && !isTheirs && asked.current !== entered) readFor(entered);
  }, [isLocked, entered, isTheirs, readFor]);

  useLockWhenIdle(!isShown, tapped);

  // The lock went and someone else's page is there: they start at its name.
  useEffect(() => (isShown || !startsAtTitle ? undefined : startAtTitle()), [isShown]);

  const goIn = (userId: string): void => {
    if (userId === here?.userId) {
      // Closed by hand, so the browser gives the keyboard back to where it was.
      lock.current?.close();
      enterCounter(userId);
      return;
    }
    // What is open may show what only the first person may see. An order is kept in the browser, so it isn't lost.
    document.querySelectorAll('dialog[open]').forEach((open) => open !== lock.current && (open as HTMLDialogElement).close());
    startsAtTitle = true;
    readFor(userId);
    enterCounter(userId);
  };

  const pickName = (userId: string): string | null => {
    try {
      actions.pickByName(userId);
    } catch {
      return NOT_NOTED;
    }
    // The page can't be read again for someone else, and the one for selling needs nothing from us.
    // While our server fails it may still send pages, and the next one would ask for the name again: to our server nobody is in.
    if (userId === here?.userId && !(isOurFault && canCarryOn)) goIn(userId);
    else {
      openNextPage();
      goTo(place);
    }
    return null;
  };

  return (
    <>
      {here ? <SwitchCell name={here.name} onSwitch={lockCounter} /> : null}
      {isShown ? (
        <LockDialog lock={lock}>
          <WhoHere
            restaurant={restaurant}
            people={people}
            orderKept={orderKept}
            isOpening={isReading}
            onPin={async (userId, pin) => {
              // In turn, or a slow goodbye would put out whoever came in after it.
              await left.current;
              const answer = await actions.enter(userId, pin);
              if (answer.status === 'in') goIn(userId);
              return answer;
            }}
            // Without the page for selling, the only one on this device is the one that was made for the first person.
            cut={isCut ? { only: canCarryOn ? null : (here?.userId ?? ''), onName: pickName } : null}
            onPickOwn={async (userId, pin) => {
              const why = await actions.pickOwn(userId, pin);
              if (why === null) goIn(userId);
              return why;
            }}
          />
        </LockDialog>
      ) : null}
    </>
  );
}
