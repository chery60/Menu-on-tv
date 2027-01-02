'use client';

import { useEffect, useState } from 'react';
import { createPlayCount, type PlayCount } from './play-count';

/** This TV's play counter, told when the page is hidden and kept when it closes. */
export function usePlayCount(token: string): PlayCount {
  const [plays] = useState(() => createPlayCount(token));

  useEffect(() => {
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') plays.hidden();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', plays.save);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', plays.save);
    };
  }, [plays]);

  return plays;
}
