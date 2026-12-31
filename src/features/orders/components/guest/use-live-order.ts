'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { openLiveStream } from '@/features/screen/live-stream';
import type { GuestOrder } from '../../contract';
import { loadOrder } from './order-api';
import { shouldRing, wasBroughtBack } from './order-copy';

const RETRY_MS = 4_000;
/** A stream ends by itself about once a minute and is back within seconds; only a longer gap is worth a word. */
const QUIET_GAP_MS = 12_000;

export interface LiveOrder {
  readonly order: GuestOrder | null;
  /** The kitchen took it back from Ready to finish something. */
  readonly broughtBack: boolean;
  readonly gone: boolean;
  readonly reconnecting: boolean;
  /** How far this phone's clock is behind ours, in ms: some are minutes off, and the wait is counted from our time. */
  readonly behindMs: number;
  /** Shows an order the page got another way, like the reply to Cancel. */
  readonly show: (order: GuestOrder) => void;
}

/** One order, kept up to date from the kitchen. `onReady` runs on the change to Ready. */
export function useLiveOrder(secret: string, onReady: (order: GuestOrder) => void): LiveOrder {
  const [view, setView] = useState<{ readonly order: GuestOrder | null; readonly broughtBack: boolean; readonly gone: boolean }>({ order: null, broughtBack: false, gone: false });
  const [reconnecting, setReconnecting] = useState(false);
  const [behindMs, setBehindMs] = useState(0);
  const shown = useRef<GuestOrder | null>(null);
  const broughtBack = useRef(false);
  const asked = useRef(0);
  const answered = useRef(0);

  const show = useCallback(
    (order: GuestOrder): void => {
      const before = shown.current;
      shown.current = order;
      broughtBack.current = wasBroughtBack(before, order) || (broughtBack.current && (order.state === 'preparing' || order.state === 'placed'));
      setView({ order, broughtBack: broughtBack.current, gone: false });
      if (shouldRing(before, order)) onReady(order);
    },
    [onReady],
  );

  useEffect(() => {
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let gap: ReturnType<typeof setTimeout> | undefined;

    const load = async (): Promise<void> => {
      clearTimeout(retry);
      asked.current += 1;
      const ask = asked.current;
      const reply = await loadOrder(secret);
      // Two loads can answer out of order; an older one must not take the page back.
      if (stopped || ask < answered.current) return;
      answered.current = ask;
      if (reply.kind === 'ok') {
        setBehindMs((reply.at || Date.now()) - Date.now());
        show(reply.data);
      }
      else if (reply.kind === 'gone') setView((before) => ({ ...before, gone: true }));
      else retry = setTimeout(() => void load(), RETRY_MS);
    };

    const up = (): void => {
      clearTimeout(gap);
      gap = undefined;
      setReconnecting(false);
    };
    const down = (): void => {
      gap ??= setTimeout(() => setReconnecting(true), QUIET_GAP_MS);
    };

    const close = openLiveStream({
      url: `/api/o/${secret}/events`,
      onVersion: (version) => {
        if (version !== shown.current?.version) void load();
      },
      onGone: () => setView((before) => ({ ...before, gone: true })),
      open: (url) => {
        const source = new EventSource(url);
        source.addEventListener('open', up);
        source.addEventListener('error', down);
        return source;
      },
    });
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    void load();
    return () => {
      stopped = true;
      close();
      clearTimeout(retry);
      clearTimeout(gap);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [secret, show]);

  return { ...view, reconnecting, behindMs, show };
}
