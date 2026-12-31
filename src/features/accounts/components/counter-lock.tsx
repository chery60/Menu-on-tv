'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { goTo, useCut, useWork } from '@/features/orders/components/offline/carry-on';
import { readDraft } from '@/features/orders/offline';
import { enterCounter, lockCounter, useCounterState } from './locked';
import { SwitchCell } from './switch-cell';
import { WhoHere, type NameTag, type PinAnswer } from './who-here';

export const LOCK_AFTER_MS = 15 * 60_000;
const LOOK_MS = 10_000;

export interface CounterActions {
  /** Nobody is in from now on. The screen is covered whatever this answers. It must not set a cookie in a Server Action: Next would read the page again for nobody, and what is on it under the lock would go. */
  readonly leave: () => Promise<unknown>;
  readonly enter: (userId: string, pin: string) => Promise<PinAnswer>;
  readonly pickOwn: (userId: string, pin: string) => Promise<string | null>;
  /** Without internet nobody can check a PIN: this device keeps that this person was picked. */
  readonly pickByName: (userId: string) => void;
}

interface CounterLockProps {
  readonly restaurant: string;
  readonly people: readonly NameTag[];
  /** Null when nobody is in: the page has nothing on it yet, and starts locked. */
  readonly here: { readonly userId: string; readonly name: string } | null;
  readonly actions: CounterActions;
}

/** An order that has dishes and isn't sent: a new one, or the change to the one on this page. */
const isOrderKept = (): boolean => [null, new URLSearchParams(window.location.search).get('order')].some((orderId) => {
  const draft = readDraft(orderId);
  return draft !== null && draft.cart.length + (draft.removed?.length ?? 0) > 0;
});

/** An answer about money is on its way, and it shows in a sheet that has to stay. */
const isHeld = (): boolean => document.querySelector('dialog[data-held]') !== null;

/**
 * The person who is in on a shared counter, and handing it over (MT-118). The page stays as it was under the lock, so a
 * half-taken order is still there. Someone else sees it only once it has been read again for them.
 */
export function CounterLock({ restaurant, people, here, actions }: CounterLockProps) {
  const router = useRouter();
  const { isCut, canCarryOn } = useCut();
  const place = useWork()?.place ?? null;
  const { isLocked, entered } = useCounterState();
  /** The page was made for someone else than who came in: it stays covered until it was read for them. */
  const isTheirs = entered === null || here?.userId === entered;
  const isShown = isLocked || here === null || !isTheirs;
  const [orderKept, setOrderKept] = useState(false);
  const [isReading, read] = useTransition();
  const lock = useRef<HTMLDialogElement>(null);
  const lastTap = useRef(0);
  const left = useRef<Promise<unknown>>(Promise.resolve());
  /** Who the page was last read again for. */
  const asked = useRef<string | null>(null);
  /** Someone else came in here, so they start at the page's title. */
  const isNew = useRef(false);

  const { leave } = actions;
  // Also once the internet is back, for a lock that was made without it.
  useEffect(() => {
    if (isLocked && !isCut) left.current = leave().catch(() => undefined);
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

  useEffect(() => {
    if (isShown) return;
    lastTap.current = Date.now();
    const tapped = (): void => void (lastTap.current = Date.now());
    const look = (): void => {
      if (Date.now() - lastTap.current >= LOCK_AFTER_MS && !isHeld()) lockCounter();
    };
    const timer = setInterval(look, LOOK_MS);
    // A tablet that slept has no timers: look before anyone can tap.
    document.addEventListener('visibilitychange', look);
    document.addEventListener('pointerdown', tapped, true);
    document.addEventListener('keydown', tapped, true);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
      document.removeEventListener('pointerdown', tapped, true);
      document.removeEventListener('keydown', tapped, true);
    };
  }, [isShown]);

  useEffect(() => {
    const dialog = lock.current;
    if (!dialog || !isShown) return;
    // An order on this page is read from the browser, so only once it is there.
    setOrderKept(isOrderKept());
    dialog.showModal();
    dialog.focus();
    // A sheet that opens now, with an answer that was on its way, would lie over the lock.
    const above = new MutationObserver((changes) => {
      if (!changes.some(({ target }) => target !== dialog && target instanceof HTMLDialogElement && target.open)) return;
      dialog.close();
      dialog.showModal();
    });
    above.observe(document.body, { subtree: true, attributeFilter: ['open'] });
    return () => {
      above.disconnect();
      dialog.close();
    };
  }, [isShown]);

  // The lock went and someone else's page is there: they start at its name.
  useEffect(() => {
    if (isShown || !isNew.current) return;
    isNew.current = false;
    const title = document.querySelector<HTMLElement>('main h1');
    if (!title) return;
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }, [isShown]);

  const goIn = (userId: string): void => {
    if (userId === here?.userId) {
      // Closed by hand, so the browser gives the keyboard back to where it was.
      lock.current?.close();
      enterCounter(userId);
      return;
    }
    // What is open may show what only the first person may see. An order is kept in the browser, so it isn't lost.
    document.querySelectorAll('dialog[open]').forEach((open) => open !== lock.current && (open as HTMLDialogElement).close());
    isNew.current = true;
    readFor(userId);
    enterCounter(userId);
  };

  return (
    <>
      {here ? <SwitchCell name={here.name} onSwitch={lockCounter} /> : null}
      {isShown ? (
        <dialog
          ref={lock}
          tabIndex={-1}
          aria-labelledby="who-title"
          aria-describedby="who-says"
          // Esc and Back don't open it. A browser refuses only the first, so it opens again.
          onCancel={(event) => event.preventDefault()}
          onClose={() => lock.current?.isConnected && !lock.current.open && lock.current.showModal()}
          className="site fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto border-0 bg-night! p-0 outline-none!"
        >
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
            cut={
              isCut
                ? {
                    // Without the page for selling, the only one on this device is the one that was made for the first person.
                    only: canCarryOn ? null : (here?.userId ?? ''),
                    onName: (userId) => {
                      actions.pickByName(userId);
                      // The page can't be read again for someone else, and the one for selling needs nothing from us.
                      if (userId === here?.userId) goIn(userId);
                      else goTo(place);
                    },
                  }
                : null
            }
            onPickOwn={async (userId, pin) => {
              const why = await actions.pickOwn(userId, pin);
              if (why === null) goIn(userId);
              return why;
            }}
          />
        </dialog>
      ) : null}
    </>
  );
}
