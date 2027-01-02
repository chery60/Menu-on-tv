import { useSyncExternalStore } from 'react';
import { markLocked } from '@/features/counter/cookie';
import { LOCKED_KEY } from '@/features/orders/offline/forget';
import { read as readKept, remove, StorageError, write } from '@/features/orders/offline/storage';

/**
 * Whether the screen is waiting for a PIN, and who came in last (MT-118). Beside the pages, not in one: Back shows an earlier
 * page without asking the server, and that one has to be covered too, whoever it was made for.
 */
interface Counter {
  readonly isLocked: boolean;
  /** Null until someone came in with a PIN in this tab: the page is then for whoever the server says. */
  readonly entered: string | null;
}
const START: Counter = { isLocked: false, entered: null };

/** A lock made in a cut hasn't reached the server, so a page that loads asks this browser too: in a new tab, or in the app opened again. */
const isNoted = (): boolean => readKept(LOCKED_KEY) !== null;
/** False with a full or blocked storage: then only this tab knows. */
let couldNote = true;
/** Another tab locked, so that one tells the server. */
let wasHeard = false;

let now: Counter | null = null;
const read = (): Counter => (now ??= { ...START, isLocked: isNoted() });
const listeners = new Set<() => void>();
const follow = (changed: () => void): (() => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};
function set(next: Counter | null): void {
  now = next;
  wasHeard = false;
  couldNote = true;
  if (next?.isLocked) {
    try {
      write(LOCKED_KEY, '1');
    } catch (error) {
      if (!(error instanceof StorageError)) throw error;
      couldNote = false;
    }
  } else remove(LOCKED_KEY);
  listeners.forEach((changed) => changed());
}

/** Only ever locks, and only this tab's memory: with the note written again, whoever came in properly in the other tab would be locked out by a reload. */
function hear(isLockedThere: boolean): void {
  if (!isLockedThere || read().isLocked) return;
  now = { ...read(), isLocked: true };
  wasHeard = true;
  listeners.forEach((changed) => changed());
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', ({ key, newValue }) => hear(key === LOCKED_KEY && newValue !== null));
  // Back can bring a whole page from before the lock, which heard nothing meanwhile.
  window.addEventListener('pageshow', () => hear(isNoted()));
}

/** Whether this tab has to tell the server that nobody is in. Not once someone came in with a PIN in another tab: it would put them out. */
export const mustTell = (): boolean => !wasHeard && (isNoted() || !couldNote);
/** Whoever is let in by name in a cut stays nobody to the server. Only a right PIN takes the mark away. */
export function lockCounter(): void {
  markLocked();
  set({ ...read(), isLocked: true });
}
export const enterCounter = (userId: string): void => set({ isLocked: false, entered: userId });
/** Someone was let in, on a page that loads afresh. This one stays covered until it has gone. */
export const openNextPage = (): void => remove(LOCKED_KEY);
export const forgetCounter = (): void => set(null);
export const useCounterState = (): Counter => useSyncExternalStore(follow, read, () => START);
