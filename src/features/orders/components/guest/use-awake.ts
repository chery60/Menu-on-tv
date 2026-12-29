'use client';

import { useEffect, useState } from 'react';

/** Keeps the screen awake while `on` and the page is in front: a sleeping phone can't ring, and a kiosk must not go dark. True while it holds. */
export function useAwake(on: boolean): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const hold = async (): Promise<void> => {
      if (document.visibilityState !== 'visible') return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (stopped) return void lock.release();
        setHeld(true);
      } catch {
        // Low battery, or not allowed: the page then says only what it can still do.
        setHeld(false);
      }
    };
    void hold();
    // The browser lets go whenever the page is hidden.
    document.addEventListener('visibilitychange', hold);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', hold);
      void lock?.release();
    };
  }, [on]);
  return held;
}
