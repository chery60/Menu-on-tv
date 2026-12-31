'use client';

import { useFresh } from '../studio/use-fresh';

/** Keeps what is on a page we made as it is now: a code to scan must never ask for an old total (MT-93). */
export function Follow() {
  useFresh(false);
  return null;
}
