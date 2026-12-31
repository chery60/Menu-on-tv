'use client';

import { useEffect, useSyncExternalStore } from 'react';

/** An order that was just changed at the counter. */
interface SavedOrder {
  readonly number: number;
  readonly totalPaise: number;
}

const SHOWN_MS = 20_000;
let saved: SavedOrder | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** For the Orders page the counter goes back to. Kept in memory only, so a reload never says it again. */
export function saySaved(order: SavedOrder | null): void {
  saved = order;
  listeners.forEach((listener) => listener());
}

/** What to say, for a while: Next keeps a page someone leaves, and an old one must not wait there for them. */
export function useSaved(): SavedOrder | null {
  const order = useSyncExternalStore(subscribe, () => saved, () => null);
  useEffect(() => {
    if (!order) return;
    const timer = setTimeout(() => saySaved(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [order]);
  return order;
}
