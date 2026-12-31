'use client';

import { useEffect, useState } from 'react';
import { clearDraft, readDraft, saveDraft, type OrderDraft } from '../../offline';
import type { Cart } from '../guest/cart';
import { newOrderSecret } from '../guest/order-api';
import type { Destination } from './order-panel';

const TAKEAWAY: Destination = { service: 'takeaway', tableId: '', name: '' };

export interface TypedOrder {
  readonly cart: Cart;
  readonly destination: Destination;
  /** Kept until the order goes through, so sending it again after a lost reply never makes a second one. */
  readonly secret: string;
  /** It went out and we never said that we don't have it, so nothing in it changes until we answer. */
  readonly maybeSent: boolean;
}

const fresh = (): TypedOrder => ({ cart: [], destination: TAKEAWAY, secret: newOrderSecret(), maybeSent: false });

export const draftOf = ({ cart, destination, secret }: TypedOrder): OrderDraft => ({ cart, service: destination.service, tableId: destination.tableId, pickupName: destination.name, secret });

/**
 * The order being taken. A new one is noted down in this tab with every change, so it is still there after a reload,
 * and on the page for a cut and back (MT-115). Dishes added to an order we have are not: they would come back as a new one.
 */
export function useOrderDraft(isNew: boolean): {
  readonly typed: TypedOrder;
  readonly change: (next: Partial<Pick<TypedOrder, 'cart' | 'destination'>>) => void;
  readonly setMaybeSent: (maybeSent: boolean) => void;
  /** Ready for the next guest. A new secret too: with the old one, their order could be taken for this one. */
  readonly startAgain: () => void;
} {
  const [typed, setTyped] = useState(fresh);
  useEffect(() => {
    if (!isNew) return;
    const soon = setTimeout(() => {
      const draft = readDraft();
      if (!draft || draft.cart.length === 0) return;
      setTyped((now) => (now.cart.length > 0 ? now : { cart: draft.cart, destination: { service: draft.service, tableId: draft.tableId, name: draft.pickupName }, secret: draft.secret, maybeSent: draft.maybeSent }));
    }, 0);
    return () => clearTimeout(soon);
  }, [isNew]);
  return {
    typed,
    change: (next) => {
      if (typed.maybeSent) return;
      const changed = { ...typed, ...next };
      setTyped(changed);
      if (!isNew) return;
      if (changed.cart.length === 0) clearDraft();
      else saveDraft(draftOf(changed));
    },
    setMaybeSent: (maybeSent) => setTyped((now) => ({ ...now, maybeSent })),
    startAgain: () => {
      if (isNew) clearDraft();
      setTyped(fresh());
    },
  };
}

/** Why a new order can't go yet, or null. */
export function missingFrom({ cart, destination }: TypedOrder, isBlocked: boolean): string | null {
  if (isBlocked) return 'Remove the dishes you can’t sell now.';
  if (cart.length === 0) return 'Add a dish first.';
  return destination.service === 'dine-in' && destination.tableId === '' ? 'Pick the guest’s table.' : null;
}
