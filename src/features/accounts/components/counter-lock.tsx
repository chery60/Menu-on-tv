'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { goTo, useCut, useWork } from '@/features/orders/components/offline/carry-on';
import { readDraft } from '@/features/orders/offline';
import { setLocked, useLocked } from './locked';
import { SwitchCell } from './switch-cell';
import { WhoHere, type NameTag, type PinAnswer } from './who-here';

export const LOCK_AFTER_MS = 15 * 60_000;
const LOOK_MS = 10_000;

export interface CounterActions {
  /** Nobody is in from now on. The screen is covered whatever this answers. */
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
  const isLocked = useLocked() || here === null;
  const [isReading, read] = useTransition();
  const lock = useRef<HTMLDialogElement>(null);
  const lastTap = useRef(0);
  /** Who the page was made for, and whether the lock may go once it has been read again. */
  const [entered, setEntered] = useState<string | null>(null);
  const isShown = isLocked || isReading;

  const { leave } = actions;
  const cover = useCallback((): void => {
    setLocked(true);
    void leave().catch(() => undefined);
  }, [leave]);

  useEffect(() => {
    if (isShown) return;
    lastTap.current = Date.now();
    const tapped = (): void => void (lastTap.current = Date.now());
    const look = (): void => {
      if (Date.now() - lastTap.current >= LOCK_AFTER_MS && !isHeld()) cover();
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
  }, [isShown, cover]);

  useEffect(() => {
    const dialog = lock.current;
    if (!dialog || !isShown) return;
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
    if (isShown || entered === null) return;
    const title = document.querySelector<HTMLElement>('main h1');
    if (!title) return;
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }, [isShown, entered]);

  const goIn = (userId: string): void => {
    setLocked(false);
    if (userId === here?.userId) {
      // Closed by hand, so the browser gives the keyboard back to where it was.
      lock.current?.close();
      return setEntered(null);
    }
    // What is open may show what only the first person may see. An order is kept in the browser, so it isn't lost.
    document.querySelectorAll('dialog[open]').forEach((open) => open !== lock.current && (open as HTMLDialogElement).close());
    setEntered(userId);
    read(() => router.refresh());
  };

  return (
    <>
      {here ? <SwitchCell name={here.name} onSwitch={cover} /> : null}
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
            orderKept={isOrderKept()}
            onPin={async (userId, pin) => {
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
