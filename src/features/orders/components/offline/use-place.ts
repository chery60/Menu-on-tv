'use client';

import { useSyncExternalStore } from 'react';
import { hashOf, placeFrom, type Place } from './place';

const follow = (changed: () => void): (() => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

/** Where on the page for a cut we are. `isHere` is false until the page runs: what is on this device isn't in the page's own HTML. */
export function usePlace(): { readonly isHere: boolean; readonly place: Place | null } {
  const hash = useSyncExternalStore(follow, () => window.location.hash, () => null);
  return { isHere: hash !== null, place: hash === null ? null : placeFrom(hash) };
}

/** Back comes here again. */
export const enter = (place: Place): void => {
  window.location.hash = hashOf(place);
};

/** What was here is done, so Back doesn't return to it. Null is the page's start. */
export const settle = (place: Place | null): void => window.location.replace(place ? hashOf(place) : '#');
