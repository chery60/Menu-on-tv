'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSales, useSnapshot } from '../../offline';
import { reachable } from '../studio/use-fresh';
import { paidHere, type PaidOrders } from './words';

const textOf = (paid: PaidOrders): string => JSON.stringify([...paid]);

/**
 * The slips of `paidHere`, for a page that lists orders as we had them at `readAt`. A payment goes from this device once
 * it is sent, and the page may not know the order as paid yet: it holds on to what it knew until it has orders read
 * after that, and asks for them once nothing is open on the page (`paused`), as for `useFresh`. `ownKey`: the payment
 * this page is recording itself, which is still its own to record.
 */
export function usePaidHere(readAt: number, paused: boolean, ownKey?: string): ReadonlyMap<string, string> {
  const router = useRouter();
  const { all, paying, recorded } = useSales();
  const isOthers = ({ id }: { readonly id: string }): boolean => id !== ownKey;
  const savedAt = useSnapshot()?.savedAt;
  const [held, setHeld] = useState<PaidOrders>(new Map());
  const paid = paidHere({ all, paying: paying.filter(isOthers), recorded: recorded.filter(isOthers) }, readAt, held, savedAt ? Date.parse(savedAt) : 0);
  if (textOf(held) !== textOf(paid)) setHeld(paid);
  const gone = [...paid].flatMap(([id, { leftAt }]) => (leftAt === null ? [] : [id])).join();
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
  return new Map([...paid].map(([id, { slip }]) => [id, slip]));
}
