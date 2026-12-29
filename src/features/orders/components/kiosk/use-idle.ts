'use client';

import { useEffect, useEffectEvent } from 'react';

const TOUCHES = ['pointerdown', 'keydown', 'input', 'wheel', 'touchmove'] as const;

/** Runs `onIdle` once nobody has touched the screen for `ms`. Null stops watching. */
export function useIdle(ms: number | null, onIdle: () => void): void {
  const idle = useEffectEvent(onIdle);
  useEffect(() => {
    if (ms === null) return;
    let timer = setTimeout(() => idle(), ms);
    const touched = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => idle(), ms);
    };
    TOUCHES.forEach((type) => window.addEventListener(type, touched, { capture: true, passive: true }));
    return () => {
      clearTimeout(timer);
      TOUCHES.forEach((type) => window.removeEventListener(type, touched, { capture: true }));
    };
  }, [ms]);
}
