'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { CounterMenu } from '../counter-contract';
import { PICKED_KEY, SNAPSHOT_KEY } from './forget';
import { checkInternet, followInternet, hasInternet, isOurFault } from './internet';
import { keepOfflinePage } from './page-cache';
import { SEND_SOON, salesFrom, salesText, type Sales } from './sales';
import { menuAt } from './selling';
import { catchUp, followSending, nextIn, NOTHING_SENT, readSending, type Sending } from './sending';
import { CLOCK_KEY, counterNow, snapshotFrom, type SnapshotHere } from './snapshot';
import { follow, read } from './storage';

const REFRESH_MS = 20_000;
/** While there is no internet: how often we look whether it is back. */
const LOOK_MS = 5_000;
/** While our server fails: it has enough to do. */
const LOOK_AFTER_FAULT_MS = 15_000;
const PAGE_MS = 10 * 60_000;
const MINUTE = 60_000;
const NO_SALES = '[]';

const onServer = (): null => null;

/** True, false, or null for the first moments, until we know. False as well while our server fails: nothing live works then. */
export const useInternet = (): boolean | null => useSyncExternalStore(followInternet, hasInternet, onServer);

/** `useInternet` is false because our server fails: nobody has to look at the router. */
export const useIsOurFault = (): boolean => useSyncExternalStore(followInternet, isOurFault, () => false);

/** The menu, tables, unpaid orders and bill details on this device, with the time they are from in `savedAt`. Null when it has none. */
export function useSnapshot(): SnapshotHere | null {
  const text = useSyncExternalStore(follow, () => read(SNAPSHOT_KEY), onServer);
  const clock = useSyncExternalStore(follow, () => read(CLOCK_KEY), onServer);
  const picked = useSyncExternalStore(follow, () => read(PICKED_KEY), onServer);
  return useMemo(() => snapshotFrom(text, clock, picked), [text, clock, picked]);
}

/** The sales on this device, in step across tabs. */
export function useSales(): Sales {
  const text = useSyncExternalStore(follow, salesText, () => NO_SALES);
  const restaurantId = useSnapshot()?.restaurantId ?? null;
  return useMemo(() => salesFrom(text, restaurantId), [text, restaurantId]);
}

export const useSending = (): Sending => useSyncExternalStore(followSending, readSending, () => NOTHING_SENT);

/** Runs it now and then again while someone is looking at the page. */
function whileVisible(run: () => void, everyMs: number): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const look = (): void => {
    clearInterval(timer);
    if (document.hidden) return;
    run();
    timer = setInterval(run, everyMs);
  };
  look();
  document.addEventListener('visibilitychange', look);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', look);
  };
}

const everyFewSeconds = (changed: () => void): (() => void) => whileVisible(changed, LOOK_MS);
const minuteNow = (): number => Math.floor(counterNow().getTime() / MINUTE);

/** What the counter sells right now by our clock, so a happy hour starts and ends on time in a cut. Null without a snapshot. */
export function useCounterMenu(): CounterMenu | null {
  const snapshot = useSnapshot();
  const minute = useSyncExternalStore(everyFewSeconds, minuteNow, () => 0);
  return useMemo(() => (snapshot ? menuAt(snapshot, new Date(minute * MINUTE)) : null), [snapshot, minute]);
}

let pageKeptAt = -Infinity;

async function keepPage(): Promise<void> {
  if (performance.now() - pageKeptAt < PAGE_MS) return;
  pageKeptAt = performance.now();
  try {
    // In development a file changes without changing its name, so the worker would serve old ones.
    if (process.env.NODE_ENV !== 'production') return;
    await navigator.serviceWorker.register('/counter-sw.js', { scope: '/studio' });
    await keepOfflinePage();
  } catch {
    // The copy from before still works. Asked again with the next refresh.
    pageKeptAt = -Infinity;
  }
}

/** Keeps this device ready for a cut and sends what it sold in one. Put it once on every owner page; it draws nothing. */
export function CounterKeeper(): null {
  useEffect(() => {
    let isOn = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async (): Promise<void> => {
      clearTimeout(timer);
      if (!isOn || document.hidden) return;
      try {
        await catchUp();
        // Never waited for: on a line that hung, the browser may not finish with the worker, and sales would wait for it.
        if (hasInternet()) void keepPage();
      } finally {
        clearTimeout(timer);
        if (isOn && !document.hidden) timer = setTimeout(look, isOurFault() ? LOOK_AFTER_FAULT_MS : hasInternet() === false ? LOOK_MS : nextIn(REFRESH_MS));
      }
    };
    const now = (): void => void look();
    const gone = (): void => void checkInternet().then(now);
    const first = setTimeout(now, 0);
    document.addEventListener('visibilitychange', now);
    window.addEventListener('online', now);
    window.addEventListener('offline', gone);
    window.addEventListener(SEND_SOON, now);
    return () => {
      isOn = false;
      clearTimeout(first);
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', now);
      window.removeEventListener('online', now);
      window.removeEventListener('offline', gone);
      window.removeEventListener(SEND_SOON, now);
    };
  }, []);
  return null;
}
