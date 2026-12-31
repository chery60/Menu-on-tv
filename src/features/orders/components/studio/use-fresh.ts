'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** shortcut: the counter asks for the page again every few seconds; give it the kitchen's event stream if that gets slow or costly. */
const REFRESH_MS = 6_000;

const REACH_MS = 8_000;

/** Whether we can be reached now. A refresh that fails makes Next load the whole page again, and what is typed on it would be lost. */
export const reachable = (): Promise<boolean> =>
  fetch('/order-sw.js', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(REACH_MS) }).then(
    () => true,
    () => false,
  );

/**
 * Keeps the page current while someone is looking at it and no sheet is open on it. `paused` for as long as something is
 * typed: `reachable` only makes it unlikely that the refresh after it fails. `inSheet`: for the open sheet itself, at once too.
 */
export function useFresh(paused: boolean, everyMs = REFRESH_MS, inSheet = false): void {
  const router = useRouter();
  useEffect(() => {
    if (paused) return;
    let isOn = true;
    const look = async (): Promise<void> => {
      if (!document.hidden && (await reachable()) && isOn && (inSheet || !document.querySelector('dialog[open]'))) router.refresh();
    };
    if (inSheet) void look();
    const timer = setInterval(look, everyMs);
    document.addEventListener('visibilitychange', look);
    return () => {
      isOn = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [paused, router, everyMs, inSheet]);
}
