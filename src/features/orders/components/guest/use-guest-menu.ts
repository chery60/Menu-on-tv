'use client';

import { useCallback, useEffect, useState } from 'react';
import type { GuestMenu } from '../../contract';
import { loadMenu } from './order-api';

const POLL_MS = 30_000;
/** Sooner while there is nothing to show yet. */
const FIRST_RETRY_MS = 5_000;

export type MenuState = { readonly kind: 'loading' } | { readonly kind: 'gone' } | { readonly kind: 'failed' } | { readonly kind: 'ok'; readonly menu: GuestMenu };

/** The live menu: prices, sold out and whether ordering is open, at most 30 seconds old while the page is in front. */
export function useGuestMenu(base: string): { readonly state: MenuState; readonly refresh: () => Promise<void> } {
  const [state, setState] = useState<MenuState>({ kind: 'loading' });

  const refresh = useCallback(async (): Promise<void> => {
    const reply = await loadMenu(base);
    setState((before) => {
      if (reply.kind === 'ok') return { kind: 'ok', menu: reply.data };
      if (reply.kind === 'gone') return { kind: 'gone' };
      // Offline for a moment: the menu already on the page stays.
      return before.kind === 'ok' ? before : { kind: 'failed' };
    });
  }, [base]);

  const waiting = state.kind !== 'ok';
  useEffect(() => {
    const whenVisible = (): void => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const first = setTimeout(() => void refresh(), 0);
    const timer = setInterval(whenVisible, waiting ? FIRST_RETRY_MS : POLL_MS);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', whenVisible);
    };
  }, [refresh, waiting]);

  return { state, refresh };
}
