'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSales } from '../../offline';
import { reachable } from '../studio/use-fresh';
import { paidHere, refusedSlips } from './words';

type Slips = ReadonlyMap<string, string>;
const textOf = (slips: Slips): string => JSON.stringify([...slips]);

/**
 * `paidHere`, for a page that lists `orders` as we had them. A payment goes from this device once it is sent, and the
 * page doesn't know the order as paid yet: until it has newer orders it holds on to what it knew, and asks for them once
 * nothing is open on the page (`paused`), as for `useFresh`.
 */
export function usePaidHere(orders: object, paused: boolean): Slips {
  const router = useRouter();
  const { all } = useSales();
  const now = paidHere(all);
  const [held, setHeld] = useState<{ readonly orders: object; readonly slips: Slips }>({ orders, slips: now });
  const refused = refusedSlips(all);
  const before = held.orders === orders ? [...held.slips].filter(([, slip]) => !refused.has(slip)) : [];
  const slips = new Map([...before, ...now]);
  if (held.orders !== orders || textOf(held.slips) !== textOf(slips)) setHeld({ orders, slips });
  const gone = [...slips.keys()].filter((id) => !now.has(id)).join();
  useEffect(() => {
    if (!gone || paused) return;
    let isOn = true;
    void reachable().then((can) => {
      if (can && isOn) router.refresh();
    });
    return () => {
      isOn = false;
    };
  }, [gone, paused, router]);
  return slips;
}
