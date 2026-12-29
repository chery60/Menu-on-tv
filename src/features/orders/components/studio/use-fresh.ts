'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** shortcut: the counter asks for the page again every few seconds; give it the kitchen's event stream if that gets slow or costly. */
const REFRESH_MS = 6_000;

/** Keeps the page current while someone is looking at it and nothing is open on top of it. */
export function useFresh(paused: boolean, everyMs = REFRESH_MS): void {
  const router = useRouter();
  useEffect(() => {
    if (paused) return;
    const look = (): void => {
      if (!document.hidden) router.refresh();
    };
    const timer = setInterval(look, everyMs);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [paused, router, everyMs]);
}
