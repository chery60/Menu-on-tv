'use client';

import { useSyncExternalStore } from 'react';
import type { Cart } from '../guest/cart';

/** What was typed for an order that we turned out to have with other dishes. */
interface TypedBefore {
  readonly orderId: string;
  readonly number: number;
  /** As we answered it. */
  readonly message: string;
  readonly cart: Cart;
}

let typed: TypedBefore | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** It stays in view on the way to that order's own page, until someone has added what is missing or says nothing is (MT-115). In memory only. */
export function sayTyped(next: TypedBefore | null): void {
  typed = next;
  listeners.forEach((listener) => listener());
}

export const useTyped = (): TypedBefore | null => useSyncExternalStore(subscribe, () => typed, () => null);
