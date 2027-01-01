'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { hasOfflinePage, OFFLINE_PAGE, useInternet, useSnapshot } from '../../offline';
import { useCutWords } from './cut-words';
import { hashOf, type Place } from './place';

/**
 * Whether there is no internet, and whether this device can sell without it: it needs the menu and the page for it.
 * Null until we know, so nothing is offered that wouldn't open.
 */
export function useCut(): { readonly isCut: boolean; readonly canCarryOn: boolean | null } {
  const isCut = useInternet() === false;
  const hasMenu = useSnapshot() !== null;
  const [hasPage, setHasPage] = useState<boolean | null>(null);
  useEffect(() => {
    if (!isCut) return;
    let isOn = true;
    void hasOfflinePage().then((has) => {
      if (isOn) setHasPage(has);
    });
    return () => {
      isOn = false;
    };
  }, [isCut]);
  return { isCut, canCarryOn: hasMenu ? hasPage : false };
}

/** Never the router: that asks the server for the page. */
// eslint-disable-next-line @next/next/no-location-assign-relative-destination
export const goTo = (place: Place | null): void => window.location.assign(`${OFFLINE_PAGE}${place ? hashOf(place) : ''}`);

/** The way on when the internet is gone. A plain link, so the worker opens it from this device. */
export function CarryOn({ place, className }: { readonly place: Place | null; readonly className: string }) {
  const { carryOn } = useCutWords();
  return (
    <a href={`${OFFLINE_PAGE}${place ? hashOf(place) : ''}`} className={className}>
      {carryOn}
    </a>
  );
}

interface AtWork {
  /** Where to carry on what is being done here; null for the page's start. */
  readonly place: Place | null;
}
let atWork: AtWork | null = null;
const listeners = new Set<() => void>();
const follow = (changed: () => void): (() => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};
function setAtWork(next: AtWork | null): void {
  atWork = next;
  listeners.forEach((changed) => changed());
}

/** Someone is taking an order on this page: the bar above takes it along in a cut, and never moves the page under them. */
export function useAtWork(place: Place | null): void {
  const hash = place ? hashOf(place) : null;
  useEffect(() => {
    setAtWork({ place });
    return () => setAtWork(null);
    // The same place is another object each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash]);
}
export const useWork = (): AtWork | null => useSyncExternalStore(follow, () => atWork, () => null);
