import { read, remove, StorageError, write } from './storage';

/** What an owner's browser no longer keeps once it is signed out (MT-115). Small on purpose: the pairing screen uses it, on TVs too. */

export const SNAPSHOT_KEY = 'menuontv.counter.snapshot';
const DRAFT_KEY = 'menuontv.counter.draft';
const FORGOTTEN_KEY = 'menuontv.counter.forgotten';
/** Longer than signing out takes, so a refresh in the middle of it doesn't bring the menu back. */
const FORGOTTEN_MS = 10_000;

/** The order being typed, which only this tab has. */
export const draftStore = {
  read: (): string | null => {
    try {
      return window.sessionStorage.getItem(DRAFT_KEY);
    } catch {
      return null;
    }
  },
  write: (text: string): void => {
    try {
      window.sessionStorage.setItem(DRAFT_KEY, text);
    } catch {
      // The order is still on the page. Only a reload would lose it, as before.
    }
  },
};

/** Once it is sent, saved or cleared. */
export function clearDraft(): void {
  try {
    window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Blocked storage holds nothing to clear.
  }
}

/** Another value each time this browser was signed out: what a tab asked for or typed under an earlier one doesn't count any more. */
export const forgottenMark = (): string | null => read(FORGOTTEN_KEY);

/** This browser is being signed out right now, in this tab or another. */
export const isForgetting = (): boolean => Math.abs(Date.now() - Number(forgottenMark())) < FORGOTTEN_MS;

/** For signing out, and for handing the browser to a kitchen or to guests: the menu, the unpaid orders and the half-taken order go. Unsent sales stay. */
export function forgetSnapshot(): void {
  clearDraft();
  // Before the mark: it makes room for it.
  remove(SNAPSHOT_KEY);
  try {
    write(FORGOTTEN_KEY, String(Date.now()));
  } catch (error) {
    // Blocked storage keeps nothing in the other tabs either.
    if (!(error instanceof StorageError)) throw error;
  }
  // Another tab may have kept it again just before it could see the mark.
  remove(SNAPSHOT_KEY);
}
