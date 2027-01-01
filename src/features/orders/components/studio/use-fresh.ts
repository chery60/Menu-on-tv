'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { checkInternet, hasInternet } from '../../offline/internet';

/** shortcut: the counter asks for the page again every few seconds; give it the kitchen's event stream if that gets slow or costly. */
const REFRESH_MS = 6_000;

/**
 * Whether we can be reached now, and our server works where this device sells. A refresh that fails makes Next load the
 * whole page again: what is typed on it would be lost, and an error of ours would take its place.
 */
export const reachable = checkInternet;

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
      // In a cut `CounterKeeper` looks whether it is over.
      if (document.hidden || hasInternet() === false) return;
      if ((await reachable()) && isOn && (inSheet || !document.querySelector('dialog[open]'))) router.refresh();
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
