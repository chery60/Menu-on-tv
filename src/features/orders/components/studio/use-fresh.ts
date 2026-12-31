'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** shortcut: the counter asks for the page again every few seconds; give it the kitchen's event stream if that gets slow or costly. */
const REFRESH_MS = 6_000;

/** Whether we can be reached now. A refresh that fails makes Next load the whole page again, and a half-taken order would be lost with it. */
export const reachable = (): Promise<boolean> =>
  fetch('/order-sw.js', { method: 'HEAD', cache: 'no-store' }).then(
    () => true,
    () => false,
  );

/** Keeps the page current while someone is looking at it and nothing is open on top of it. */
export function useFresh(paused: boolean, everyMs = REFRESH_MS): void {
  const router = useRouter();
  useEffect(() => {
    if (paused) return;
    let isOn = true;
    const look = async (): Promise<void> => {
      if (!document.hidden && (await reachable()) && isOn) router.refresh();
    };
    const timer = setInterval(look, everyMs);
    document.addEventListener('visibilitychange', look);
    return () => {
      isOn = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [paused, router, everyMs]);
}
