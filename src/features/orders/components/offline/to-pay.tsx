'use client';

import { useState } from 'react';
import type { KeptSale, TabHere, UnpaidHere } from '../../offline';
import { TabsToPay } from '../billing/tabs-to-pay';
import { orderName, orderNames } from '../order-name';
import { enter } from './use-place';
import { BEING_PAID, whereOf } from './words';

/**
 * The tab someone is taking a payment for. Its orders keep the id they had when it was opened: ours comes when the
 * internet does, in the middle of it, and what staff left out or typed must stay as it was.
 */
export function useTabToPay(id: string | null, tabs: readonly TabHere[], all: readonly KeptSale[]): TabHere | null {
  /** Our id and the reference of an order kept here, to its secret: the sale itself goes from the device once it is sent. */
  const [secrets, setSecrets] = useState<ReadonlyMap<string, string>>(new Map());
  const news = all.flatMap(({ id: secret, sale, serverId }) => (sale.kind === 'order' ? [sale.ref, serverId].flatMap((name): [string, string][] => (name && !secrets.has(name) ? [[name, secret]] : [])) : []));
  if (news.length > 0) setSecrets(new Map([...secrets, ...news]));
  if (!id) return null;
  const steady = (name: string): string => secrets.get(name) ?? name;
  const steadyId = (order: UnpaidHere): string => order.secret ?? steady(order.orderId);
  const tab = tabs.find((entry) => entry.id === id || entry.orders.some((order) => steadyId(order) === steady(id)));
  return tab ? { ...tab, orders: tab.orders.map((order) => ({ ...order, orderId: steadyId(order) })) } : null;
}

/** What is still to pay on this device, one tap from the payment. `beingPaid`: on a live page of this browser. */
export function ToPay({ tabs, beingPaid, all, isNarrow }: { readonly tabs: readonly TabHere[]; readonly beingPaid: readonly TabHere[]; readonly all: readonly KeptSale[]; readonly isNarrow: boolean }) {
  const entry = (tab: TabHere) => {
    const [first] = tab.orders;
    const { id } = tab;
    if (first.table) return { id, title: first.table, detail: orderNames(tab.orders), totalPaise: tab.totalPaise };
    const own = all.find((kept) => kept.id === first.secret);
    return { id, title: orderName(first), detail: [own ? whereOf(own.sale) : 'Takeaway', ...first.dishes.map(({ text }) => text)].join(', '), totalPaise: tab.totalPaise };
  };
  if (tabs.length + beingPaid.length === 0) return <p className="text-night-soft">Nothing is left to pay.</p>;
  return <TabsToPay tabs={[...tabs.map(entry), ...beingPaid.map((tab) => ({ ...entry(tab), id: `${BEING_PAID} ${tab.id}`, paidSlip: BEING_PAID }))]} isNarrow={isNarrow} onPay={(id) => enter({ at: 'pay', id })} />;
}
