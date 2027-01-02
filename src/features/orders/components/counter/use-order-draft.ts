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
  /** Lines to take off the order it changes. */
  readonly removed: readonly string[];
  /** Each different change that got no answer, with this secret: only the first one that arrived was made. */
  readonly lost: readonly string[];
  /** Kept until the order goes through, so sending it again after a lost reply never makes a second one. */
  readonly secret: string;
  /** It went out and we never said that we don't have it, so nothing in it changes until we answer. */
  readonly maybeSent: boolean;
}

const fresh = (): TypedOrder => ({ cart: [], destination: TAKEAWAY, removed: [], lost: [], secret: newOrderSecret(), maybeSent: false });

export const draftOf = ({ cart, destination, secret, removed, lost }: TypedOrder): OrderDraft => ({ cart, service: destination.service, tableId: destination.tableId, pickupName: destination.name, secret, removed, lost });

const hasDishes = ({ cart, removed = [] }: Pick<OrderDraft, 'cart' | 'removed'>): boolean => cart.length + removed.length > 0;
/** Something that a reload would lose, or bring back as less. */
export const isTyped = (typed: TypedOrder): boolean => hasDishes(typed) || typed.destination.tableId !== '' || typed.destination.name !== '';

/**
 * The order being taken, or with an `orderId` the change to that one. It is noted down in this tab with every change, so
 * it is still there after a reload (MT-115). A new order also comes along to the page for a cut and back; a change shows
 * on its own order only, or it would come back as a new one.
 */
export function useOrderDraft(orderId: string | null): {
  readonly typed: TypedOrder;
  readonly change: (next: Partial<Pick<TypedOrder, 'cart' | 'destination' | 'removed'>>) => void;
  /** After it went out. `lost`: what was asked, when no answer came. */
  readonly setMaybeSent: (maybeSent: boolean, lost?: string) => void;
  /** Ready for the next guest. A new secret too: with the old one, their order could be taken for this one. */
  readonly startAgain: () => void;
} {
  const [typed, setTyped] = useState(fresh);
  useEffect(() => {
    const soon = setTimeout(() => {
      const draft = readDraft(orderId);
      if (!draft || !hasDishes(draft)) return;
      const { cart, service, tableId, pickupName, secret, maybeSent, removed = [], lost = [] } = draft;
      setTyped((now) => (hasDishes(now) ? now : { cart, destination: { service, tableId, name: pickupName }, removed, lost, secret, maybeSent }));
    }, 0);
    return () => clearTimeout(soon);
  }, [orderId]);
  return {
    typed,
    change: (next) => {
      if (typed.maybeSent) return;
      const changed = { ...typed, ...next };
      setTyped(changed);
      if (hasDishes(changed)) saveDraft(draftOf(changed), orderId);
      else clearDraft(orderId);
    },
    setMaybeSent: (maybeSent, lost) => setTyped((now) => ({ ...now, maybeSent, lost: lost === undefined ? now.lost : [...now.lost, lost] })),
    startAgain: () => {
      clearDraft(orderId);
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
