import { useSyncExternalStore } from 'react';
import { markLocked } from '@/features/counter/cookie';

/**
 * Whether this tab is waiting for a PIN, and who came in last (MT-118). Beside the pages, not in one: Back shows an earlier
 * page without asking the server, and that one has to be covered too, whoever it was made for.
 */
interface Counter {
  readonly isLocked: boolean;
  /** Null until someone came in with a PIN here: the page is then for whoever the server says. */
  readonly entered: string | null;
}
const START: Counter = { isLocked: false, entered: null };
/** A lock made in a cut hasn't reached the server, so a reload asks the tab too. */
const KEY = 'menuontv.counter.locked';
const wasLocked = (): boolean => {
  try {
    return window.sessionStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
};

let now: Counter | null = null;
const read = (): Counter => (now ??= { ...START, isLocked: wasLocked() });
const listeners = new Set<() => void>();
const follow = (changed: () => void): (() => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};
function set(next: Counter | null): void {
  now = next;
  try {
    if (next?.isLocked) window.sessionStorage.setItem(KEY, '1');
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Blocked storage: the server still knows that nobody is in.
  }
  listeners.forEach((changed) => changed());
}

/** Whoever is let in by name in a cut stays nobody to the server. Only a right PIN takes the mark away. */
export function lockCounter(): void {
  markLocked(true);
  set({ ...read(), isLocked: true });
}
export const enterCounter = (userId: string): void => set({ isLocked: false, entered: userId });
/** Someone was let in, on a page that loads afresh. This one stays covered until it has gone. */
export function openNextPage(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Blocked storage: then it wasn't noted either.
  }
}
export const forgetCounter = (): void => set(null);
export const useCounterState = (): Counter => useSyncExternalStore(follow, read, () => START);
