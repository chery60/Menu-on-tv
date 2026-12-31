import { useSyncExternalStore } from 'react';

/**
 * Whether this tab is waiting for a PIN (MT-118). Beside the pages, not in one: Back shows an earlier page without asking
 * the server, and that one has to be locked too. A reload forgets it, and then the server says that nobody is in.
 */
let isLocked = false;
const listeners = new Set<() => void>();
const follow = (changed: () => void): (() => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};

export function setLocked(next: boolean): void {
  isLocked = next;
  listeners.forEach((changed) => changed());
}
export const useLocked = (): boolean => useSyncExternalStore(follow, () => isLocked, () => false);
