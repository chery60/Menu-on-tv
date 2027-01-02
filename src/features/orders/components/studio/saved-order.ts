'use client';

import { useSyncExternalStore } from 'react';

/** An order that was just changed at the counter. */
interface SavedOrder {
  readonly number: number;
  readonly totalPaise: number;
}

const SHOWN_MS = 20_000;
let saved: SavedOrder | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * For the Orders page the counter goes back to. Kept in memory only, so a reload never says it again, and only for a
 * while, wherever staff go in the meantime: an old one must not wait there for them.
 */
export function saySaved(order: SavedOrder | null): void {
  clearTimeout(timer);
  if (order) timer = setTimeout(() => saySaved(null), SHOWN_MS);
  saved = order;
  listeners.forEach((listener) => listener());
}

export const useSaved = (): SavedOrder | null => useSyncExternalStore(subscribe, () => saved, () => null);
