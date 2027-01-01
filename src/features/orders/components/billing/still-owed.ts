'use client';

import { useEffect, useEffectEvent } from 'react';
import { tellCut } from '../../offline/sending';
import { readSnapshot, refreshSnapshot } from '../../offline/snapshot';
import { rupees } from '../guest/cart';
import { orderName, orderNames } from '../order-name';

/** Whether a UPI code on the screen still asks for what is due (MT-93): a guest may be holding up their phone to it. */

/** With the time an answer takes, a change is seen well within 10 seconds. */
const CHECK_MS = 5_000;

interface Owed {
  readonly orderId: string;
  readonly number: number;
  readonly ref?: string;
  readonly table: { readonly id: string; readonly name: string } | null;
  readonly totalPaise: number;
}

/** What the code was drawn for. */
export interface Asked {
  readonly orders: readonly { readonly orderId: string; readonly number: number | null; readonly ref?: string | null; readonly table: string | null; readonly totalPaise: number }[];
  /** Every order the sheet knows of, also those left out or paid on this device. */
  readonly knownIds: readonly string[];
  readonly tableId: string | null;
}

export interface Change {
  /** Said in the code's place. */
  readonly message: string;
  /** Said with the new total once that is on the page. Empty when the new total says it all. */
  readonly news: string;
}

/** What is different from what the code asks for, or null. `dueOf`: what a total comes to with the discount on the sheet. */
export function changeSince({ orders, knownIds, tableId }: Asked, unpaid: readonly Owed[], dueOf: (subtotalPaise: number) => number): Change | null {
  const now = new Map(unpaid.map((order) => [order.orderId, order]));
  const gone = orders.filter(({ orderId }) => !now.has(orderId));
  if (gone.length > 0) return both(`${orderNames(gone)} ${gone.length === 1 ? 'isn’t' : 'aren’t'} to pay any more.`);
  const moved = orders.find(({ orderId, table }) => (now.get(orderId)?.table?.name ?? null) !== table);
  if (moved) return both(movedText(moved, now.get(moved.orderId)?.table?.name ?? null));
  const added = tableId === null ? undefined : unpaid.find((order) => order.table?.id === tableId && !knownIds.includes(order.orderId));
  // As we say it when the payment is refused for it.
  if (added) return both(`${added.table?.name} has another order, ${added.number}.`);
  const total = (of: readonly { readonly totalPaise: number }[]): number => of.reduce((sum, { totalPaise }) => sum + totalPaise, 0);
  const totalPaise = total(orders.map((order) => now.get(order.orderId) ?? order));
  return totalPaise === total(orders) ? null : { message: `The total changed. It’s now ${rupees(dueOf(totalPaise))}.`, news: '' };
}

const both = (text: string): Change => ({ message: text, news: text });

export const movedText = (order: { readonly number: number | null; readonly ref?: string | null }, table: string | null): string => `${orderName(order)} moved${table ? ` to ${table}` : ''}.`;

/**
 * Looks every few seconds while `watched` says what is on the screen, and tells what is unpaid now. Nothing is told when
 * we can't be reached: what the code asks for is the last we know.
 * shortcut: a device with no room to keep the answer isn't told either; read it from the response if that turns up.
 */
export function useStillOwed(watched: string | null, tell: (unpaid: readonly Owed[]) => void): void {
  const told = useEffectEvent(tell);
  useEffect(() => {
    if (watched === null) return;
    let isOn = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async (): Promise<void> => {
      clearTimeout(timer);
      if (document.hidden) return;
      try {
        // This may be the first we ask after a cut, and a locked counter that asks puts out whoever was in.
        await tellCut();
        const isCurrent = (await refreshSnapshot()) === 'current';
        const unpaid = isCurrent && isOn ? readSnapshot()?.unpaid : undefined;
        if (unpaid) told(unpaid);
      } finally {
        clearTimeout(timer);
        if (isOn) timer = setTimeout(look, CHECK_MS);
      }
    };
    const now = (): void => void look();
    now();
    document.addEventListener('visibilitychange', now);
    return () => {
      isOn = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', now);
    };
  }, [watched]);
}
