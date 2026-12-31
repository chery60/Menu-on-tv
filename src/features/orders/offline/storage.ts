import type { z } from 'zod';

/** How this device keeps things for selling without internet (MT-115): written, read back, and one change at a time across tabs. */

const CHANGED = 'menuontv-counter';

/** Something a page shows has changed: here, or only in this tab's memory. */
export const announce = (): boolean => window.dispatchEvent(new Event(CHANGED));

export class StorageError extends Error {}

export function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function parsed<T>(schema: z.ZodType<T>, text: string | null): T | null {
  try {
    return text === null ? null : (schema.safeParse(JSON.parse(text)).data ?? null);
  } catch {
    return null;
  }
}

/** Reads the last text only once: every card on a page asks for the same one. */
export function remembering<K, T>(from: (text: K) => T): (text: K) => T {
  let last: { readonly text: K; readonly result: T } | null = null;
  return (text) => {
    if (last?.text !== text) last = { text, result: from(text) };
    return last.result;
  };
}

/** Throws unless the device really has it: a full or blocked storage never passes for saved. */
export function write(key: string, text: string): void {
  try {
    window.localStorage.setItem(key, text);
  } catch {
    // The check below says what happened.
  }
  if (read(key) !== text) throw new StorageError('This browser couldn’t keep it. Its storage is full or blocked.');
  announce();
}

export function remove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Blocked storage holds nothing to remove.
  }
  announce();
}

export function keysFrom(prefix: string): readonly string[] {
  try {
    return Object.keys(window.localStorage).filter((key) => key.startsWith(prefix));
  } catch {
    return [];
  }
}

/** Hears every change, from this tab and the others. */
export function follow(changed: () => void): () => void {
  window.addEventListener('storage', changed);
  window.addEventListener(CHANGED, changed);
  return () => {
    window.removeEventListener('storage', changed);
    window.removeEventListener(CHANGED, changed);
  };
}

/** One change to what is kept at a time, whichever tab it comes from. Never held while waiting for the network, and never asked for inside itself. */
export const alone = async <T,>(change: () => T): Promise<T> => navigator.locks.request('menuontv.counter', change) as Promise<T>;
