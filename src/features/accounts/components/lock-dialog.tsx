'use client';

import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { LOCK_AFTER_MS } from '@/features/counter/contract';
import { readDraft } from '@/features/orders/offline';
import { lockCounter } from './locked';

const LOOK_MS = 10_000;

/** An order that has dishes and isn't sent: a new one, or the change to the one on this page. */
export const isOrderKept = (): boolean => [null, new URLSearchParams(window.location.search).get('order')].some((orderId) => {
  const draft = readDraft(orderId);
  return draft !== null && draft.cart.length + (draft.removed?.length ?? 0) > 0;
});

/** An answer about money is on its way, and it shows in a sheet that has to stay. */
const isHeld = (): boolean => document.querySelector('dialog[data-held]') !== null;

/** Locks the counter after 15 minutes without a tap, while someone is in. `tapped` hears every tap. */
export function useLockWhenIdle(isIn: boolean, tapped?: () => void): void {
  const lastTap = useRef(0);
  useEffect(() => {
    if (!isIn) return;
    lastTap.current = Date.now();
    const note = (): void => {
      lastTap.current = Date.now();
      tapped?.();
    };
    const look = (): void => {
      if (Date.now() - lastTap.current >= LOCK_AFTER_MS && !isHeld()) lockCounter();
    };
    const timer = setInterval(look, LOOK_MS);
    // A tablet that slept has no timers: look before anyone can tap.
    document.addEventListener('visibilitychange', look);
    document.addEventListener('pointerdown', note, true);
    document.addEventListener('keydown', note, true);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
      document.removeEventListener('pointerdown', note, true);
      document.removeEventListener('keydown', note, true);
    };
  }, [isIn, tapped]);
}

/** Covers the whole page while it is there, and stays over everything on it. The page under it keeps what it had. */
export function LockDialog({ lock, children }: { readonly lock: RefObject<HTMLDialogElement | null>; readonly children: ReactNode }) {
  useEffect(() => {
    const dialog = lock.current;
    if (!dialog) return;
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
  }, [lock]);
  return (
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
      {children}
    </dialog>
  );
}
